# Classes de persistência e principais consultas

Que código da API fala com o banco, o que cada parte lê e grava, e as consultas que mais pesam no sistema. O modelo está em [`modelo-de-dados-e-requisitos.md`](modelo-de-dados-e-requisitos.md), e as convenções das consultas, em [`padroes-banco-de-dados.md`](padroes-banco-de-dados.md), seção 8.

## 1. Como a API chega ao banco

```mermaid
flowchart LR
    C[controller] --> S[service] --> R[repository] --> P[Prisma Client] --> D[driver pg] --> B[(PostgreSQL 18)]
```

- **Só o repository fala com o banco.** O controller lê a requisição já validada e chama o service; o service tem as regras e chama o repository. Nenhum controller ou service importa o Prisma para consultar (a regra das camadas, no [`AGENTS.md`](../AGENTS.md)).
- **Um cliente para a API inteira:** [`src/database/prisma.ts`](../src/database/prisma.ts) cria um único `PrismaClient`, com o adaptador `PrismaPg` (driver `pg`). Todos os repositórios usam essa instância e o mesmo pool de conexões. Sem banco, a conexão desiste em 5 segundos, em vez de deixar a requisição esperando.
- **Conexão:** a `DATABASE_URL`, validada em [`src/config/env.ts`](../src/config/env.ts) ao iniciar. Sem ela, a API nem sobe.
- **Código gerado:** `pnpm db:generate` (e o `postinstall`) gera em `src/generated/prisma/` o cliente e um model tipado por tabela. A pasta nunca é editada à mão.

## 2. Models gerados

| Model (código) | Tabela | Repositórios que usam |
| --- | --- | --- |
| `Usuario` | `usuarios` | auth, usuarios (e o `UPDATE` do último login) |
| `UsuarioSetor` | `usuario_setores` | usuarios (leitura também pelo auth) |
| `RefreshToken` | `refresh_tokens` | auth, usuarios |
| `Convite` | `convites` | usuarios (cria, troca e apaga), auth (confere e aceita) |
| `Setor` | `setores` | setores, pesquisa, perguntas, usuarios, auth, exportacao; nas junções do SQL dos relatórios |
| `Categoria` | `categorias` | categorias, perguntas; nas junções do SQL |
| `Turno` | `turnos` | turnos, pesquisa, exportacao; nas junções do SQL |
| `Pergunta` | `perguntas` | perguntas, pesquisa |
| `Resposta` | `respostas` | pesquisa, respostas; SQL do dashboard, da exportação e dos contatos |
| `RespostaItem` | `resposta_itens` | pesquisa (grava), perguntas (confere se há respostas); SQL do dashboard e da exportação |
| `Comentario` | `comentarios` | pesquisa (grava); SQL do dashboard, das respostas, da exportação e dos contatos |
| `ContatoRetorno` | `contatos_retorno` | pesquisa (grava o pedido), contatos (o atendimento); SQL das respostas e da exportação |
| `ContatoHistorico` | `contato_historico` | contatos |
| `TvTela` | `tv_telas` | tv-wall |
| `Configuracao` | `configuracoes` | lê: `src/database/configuracoes.ts`; grava: configuracoes (os tempos do totem, os limites de nota, o motivo e o tamanho dos textos) e perguntas (o texto do NPS e as sugestões do comentário) |
| `Auditoria` | `auditoria` | grava: auth, perguntas, usuarios, contatos, exportacao, setores, categorias, turnos, tv-wall e configuracoes, com o `src/database/auditoria.ts`; lê: auditoria |

## 3. Repositórios

Um por módulo, em `src/modules/<modulo>/<modulo>.repository.ts`, cada um um objeto com as funções de acesso (`setoresRepository.listar`, `pesquisaRepository.criar`...). As contagens abaixo foram tiradas do código.

| Repositório | Funções | Operações do Prisma | SQL puro | Transação |
| --- | --- | --- | --- | --- |
| [auth](../src/modules/auth/auth.repository.ts) | `buscarParaLogin`, `buscarParaAutenticar`, `buscarSenhaHash`, `buscarSetores`, `registrarLogin`, `buscarRefresh`, `trocarRefresh`, `revogarSessoes`, `trocarSenha`, `conferirConvite`, `aceitarConvite` | `usuario` (find, update, updateMany), `refreshToken` (create, find, update, updateMany), `convite` (findUnique, update, delete, count), `setor.findMany`, `auditoria.create` | `UPDATE usuarios SET ultimo_login_em`; `SELECT ... FOR NO KEY UPDATE` na conta, antes de mexer no convite | Login (sessão + último login + auditoria), troca do refresh, troca de senha, conferência do convite (a tentativa errada fica gravada), aceite (senha + sessão + fim do convite + auditoria) |
| [auditoria](../src/modules/auditoria/auditoria.repository.ts) | `listar`, `pessoas`, `usuarios`, `setores`, `categorias`, `perguntas`, `turnos`, `telas` | `usuario`, `setor`, `categoria`, `pergunta`, `turno` e `tvTela` (findMany, para os nomes) | O registro de ações e o total; quem aparece nele | Lista + total |
| [categorias](../src/modules/categorias/categorias.repository.ts) | `listar`, `criar`, `editar` | `categoria` (findMany, aggregate da maior ordem, create, findUnique, update), `auditoria.create` | — | Mudança + auditoria |
| [configuracoes](../src/modules/configuracoes/configuracoes.repository.ts) | `ler`, `mudar` | `configuracao` (findMany, pelo `lerConfiguracoes`, e upsert de cada chave que mudou), `auditoria.create` | `LOCK TABLE configuracoes` | Trava da tabela, leitura do antes, conferência da ordem dos limites, mudança e auditoria |
| [contatos](../src/modules/contatos/contatos.repository.ts) | `listar`, `buscar`, `historico`, `buscarSituacao`, `buscarTelefone`, `assumir`, `avancar`, `registrarRevelacao` | `contatoRetorno` (findUnique, updateMany, update), `contatoHistorico` (create, findMany, groupBy), `auditoria.create` | Lista dos pedidos, total e um pedido pelo ID | Lista + total; cada passo do atendimento (o pedido + o histórico + a auditoria) |
| [dashboard](../src/modules/dashboard/dashboard.repository.ts) | `resumo`, `npsPorSetor`, `evolucao`, `categorias`, `notasPorPonto`, `comentarios` | — | Todas as 7 consultas (só leitura) | Comentários + total |
| [exportacao](../src/modules/exportacao/exportacao.repository.ts) | `respostasDoArquivo`, `respostas`, `itens`, `comentarios`, `nomeDoSetor`, `nomeDoTurno`, `setores`, `registrarExportacao` | `setor` (find), `turno.findUnique`, `auditoria.create` | As respostas, os itens e os comentários do arquivo | — |
| [health](../src/modules/health/health.repository.ts) | `consultarBanco` | — | `SELECT 1` | — |
| [perguntas](../src/modules/perguntas/perguntas.repository.ts) | `setorExiste`, `buscarCategoria`, `listar`, `buscar`, `criar`, `editar`, `posicoes`, `ordenar`, `alterarStatus`, `sugestoesDoComentario`, `trocarSugestoesDoComentario` | `pergunta` (find, aggregate, create, update), `respostaItem.findFirst`, `setor.count`, `configuracao` (findUnique, upsert), `categoria.findUnique`, `auditoria.create` | — | Mudança + auditoria; nova ordem do setor; as sugestões do comentário do setor (o JSONB inteiro, com o antes e o depois na auditoria) |
| [pesquisa](../src/modules/pesquisa/pesquisa.repository.ts) | `buscarSetor`, `perguntasAtivas`, `setoresAtivosComPerguntas`, `buscarSetores`, `perguntasAtivasDosSetores`, `turnos`, `turnoExiste`, `buscarPorChave`, `buscarPorChaves`, `criar`, `completar`, `concluirGeral`, `buscarPeloToken`, `mudar`, `trocarTokens`, `trocarToken`, `complementar` | `setor`, `pergunta`, `turno` (leitura); `resposta` (create com os itens, find, update, updateMany); `respostaItem` (upsert, findMany, deleteMany); `comentario.create`, `contatoRetorno.create` | — | Envio com tudo numa avaliação aberta; nota da pesquisa geral; cada gravação pelo token; troca dos tokens; complemento |
| [respostas](../src/modules/respostas/respostas.repository.ts) | `listar`, `buscar`, `partesDoDetalhe` | `resposta.findUnique` (itens, comentário e pedido, sem o telefone cifrado) | Lista, total e resumo de uma resposta | Lista + total |
| [setores](../src/modules/setores/setores.repository.ts) | `listar`, `criar`, `editar`, `alterarStatus` | `setor` (findMany, create, findUnique, update, updateMany, count), `auditoria.create` | — | Mudança + auditoria |
| [turnos](../src/modules/turnos/turnos.repository.ts) | `listar`, `criar`, `editar` | `turno` (findMany, aggregate, create, findUnique, update), `auditoria.create` | — | Mudança + auditoria |
| [tv-wall](../src/modules/tv-wall/tv-wall.repository.ts) | `listar`, `criar`, `alterarStatus`, `gravarCodigo`, `ativarPeloCodigo`, `excluir`, `buscarPeloToken`, `registrarAcesso` | `tvTela` (findMany, create, updateMany, deleteMany, count, findUnique), `auditoria.create` | `UPDATE tv_telas SET ultimo_acesso_em` | Mudança + auditoria; código novo + auditoria; o uso do código com a condição no próprio `UPDATE` |
| [usuarios](../src/modules/usuarios/usuarios.repository.ts) | `listar`, `buscar`, `criar`, `editar`, `setoresExistem`, `definirSetores`, `alterarStatus`, `redefinirSenha`, `gerarConvite` | `usuario` (find, create, update, updateMany), `usuarioSetor` (createMany, deleteMany), `convite` (create, upsert, deleteMany), `refreshToken.updateMany`, `setor.count`, `auditoria.create` | — | Mudança + auditoria; conta + convite; setores trocados juntos; desativação, nova senha ou outro convite + revogação das sessões |

- **Os dois `UPDATE` em SQL** (último login e último acesso da TV) existem para não mexer no `atualizado_em`, que o Prisma atualiza sozinho em todo `update` e que marca a última mudança no **cadastro**, não o acesso.
- **Os indicadores da TV** não têm consulta própria: o `tv-wall.service` chama o `dashboardService`, então a TV usa as mesmas consultas do dashboard.

## 4. Auxiliares em `src/database/`

| Arquivo | Papel |
| --- | --- |
| [`prisma.ts`](../src/database/prisma.ts) | O cliente único (seção 1) |
| [`filtros-do-painel.ts`](../src/database/filtros-do-painel.ts) | `condicoesDoPainel`: o `WHERE` dos filtros (período, base da data, setor, turno, canal) e do escopo de setor, todo em parâmetros, sempre com o `AVALIACAO_COM_RESPOSTA`, que deixa de fora a avaliação aberta que ficou sem resposta nenhuma. `diaDaResposta`: o dia do atendimento ou o do envio em Brasília. Usado pelo dashboard, pelas respostas, pelos contatos e pela exportação |
| [`configuracoes.ts`](../src/database/configuracoes.ts) | `lerConfiguracoes`: lê a tabela `configuracoes` e cai no padrão de `CONFIGURACOES_PADRAO` quando falta uma chave ou o tipo está errado |
| [`limites-da-avaliacao.ts`](../src/database/limites-da-avaliacao.ts) | Os limites de nota que cada avaliação guarda: `limitesParaGravar`, das configurações para as colunas, quando ela nasce; `CAMPOS_DOS_LIMITES` e `limitesDaAvaliacao`, das colunas para a regra de classificação. Usado pela pesquisa, pelo detalhe das respostas e pelos dados de demonstração |
| [`auditoria.ts`](../src/database/auditoria.ts) | `linhaDeAuditoria`: monta a linha da auditoria (quem, o quê, qual registro, os setores da ação e os de quem fez, IP). `autorDe`: o autor a partir de quem está logado |
| [`erros.ts`](../src/database/erros.ts) | `traduzirErroDoPrisma`: `P2002` (valor repetido) vira 409 `CONFLITO` e `P2025` (registro inexistente) vira 404 `NAO_ENCONTRADO`; qualquer outro erro passa e vira 500 |

## 5. Principais consultas

As mais **frequentes** são as da pesquisa (a cada paciente) e as do painel e da TV, refeitas a cada 60 s no dashboard e a cada 30 s na TV. As mais **críticas** são a gravação da avaliação (integridade) e a evolução (a mais complexa).

### 5.1 Painel (dashboard e TV)

Todas leem `respostas r` com o `condicoesDoPainel` e respeitam o escopo de setor de quem pede.

| ID | Consulta | Função | Rota | Junções | Filtros | Agregações | Índice que atende |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Q01 | Resumo | `dashboardRepository.resumo` | `GET /dashboard/resumo`, TV | `resposta_itens` (numa CTE) | Painel | `count(*) FILTER` para promotores, neutros, detratores, notas baixas e baixíssimas; `count` e `sum` das notas | `respostas (data_atendimento)` ou `(setor_id, enviado_em)`; único `(resposta_id, pergunta_id)` nos itens |
| Q02 | NPS por setor | `npsPorSetor` | `GET /dashboard/nps-por-setor`, TV | `setores` | Painel | `count FILTER` por setor (`GROUP BY`) | O mesmo de Q01 |
| Q03 | Evolução | `evolucao` | `GET /dashboard/evolucao`, TV | `generate_series` `LEFT JOIN` respostas | Painel + granularidade | `date_trunc` por dia, semana ou mês; contagens do NPS por período, inclusive os vazios | O mesmo de Q01 |
| Q04 | Notas por categoria | `categorias` | `GET /dashboard/categorias` | `resposta_itens`, `categorias`, `setores` | Painel + só itens de escala com nota | `count`, `sum` e notas 4 e 5 por categoria | `resposta_itens (categoria_id)` |
| Q05 | Notas por ponto (setor × categoria) | `notasPorPonto` | `GET /dashboard/ranking`, destaques da TV | As de Q04 | Painel | O mesmo de Q04, por setor e categoria | O mesmo de Q04 |
| Q06 | Comentários recentes + total | `comentarios` | `GET /dashboard/comentarios` | `respostas`, `setores` | Painel + tipo do comentário | `count(*)` do total | Únicos de `comentarios.resposta_id` |

**Q03, a evolução por período**, é a que melhor mostra o porquê do PostgreSQL. A série de períodos vem do `generate_series`, e as respostas entram por `LEFT JOIN`, então uma semana sem nenhuma avaliação aparece com total 0, em vez de sumir do gráfico:

```sql
WITH periodos AS (
  SELECT generate_series(
           date_trunc($unidade, $inicio::date::timestamp),
           $fim::date::timestamp,
           $passo::interval
         ) AS inicio
),
filtradas AS (
  SELECT r.id, r.nps, date_trunc($unidade, <dia da resposta>::timestamp) AS periodo
  FROM respostas r
  WHERE <condicoesDoPainel>
)
SELECT to_char(p.inicio, 'YYYY-MM-DD') AS periodo,
       count(r.nps)::int AS total,
       (count(r.id) FILTER (WHERE r.nps >= 9))::int AS promotores,
       (count(r.id) FILTER (WHERE r.nps <= 6))::int AS detratores
FROM periodos p
LEFT JOIN filtradas r ON r.periodo = p.inicio
GROUP BY p.inicio
ORDER BY p.inicio;
```

O `<dia da resposta>` é `r.data_atendimento` ou, com a base do envio, `(r.enviado_em AT TIME ZONE 'America/Sao_Paulo')::date`: o instante gravado em UTC volta para o dia de Brasília. Com a base do envio, o filtro do período vira um intervalo de instantes (da meia-noite do início à meia-noite depois do fim, em Brasília), e não uma conversão linha a linha, para o índice `(setor_id, enviado_em)` continuar valendo. O 9 e o 6 vêm das constantes `PROMOTOR_A_PARTIR_DE` e `DETRATOR_ATE`, passadas como parâmetros. O `total` é `count(r.nps)`, que ignora as avaliações interrompidas antes da nota: o NPS conta só quem deu a nota, e os `FILTER` de promotores e detratores já deixam a nota vazia de fora. O NPS por setor (Q02) faz o mesmo com `AND r.nps IS NOT NULL`, para o setor só com avaliações interrompidas não aparecer.

**Q01, o resumo**, faz todas as contagens numa passada só, com `FILTER`:

```sql
WITH filtradas AS (
  SELECT r.id, r.nps, r.classificacao FROM respostas r WHERE <condicoesDoPainel>
),
notas AS (
  SELECT count(i.valor_numero)::int AS quantidade, coalesce(sum(i.valor_numero), 0)::int AS soma
  FROM resposta_itens i JOIN filtradas f ON f.id = i.resposta_id
  WHERE i.tipo = 'ESCALA_1_5'
)
SELECT count(r.nps)::int AS total,
       count(r.id)::int AS avaliacoes,
       (count(r.id) FILTER (WHERE r.nps >= 9))::int AS promotores,
       (count(r.id) FILTER (WHERE r.nps <= 6))::int AS detratores,
       (count(r.id) FILTER (WHERE r.nps > 6 AND r.nps < 9))::int AS neutros,
       (count(r.id) FILTER (WHERE r.classificacao IN ('BAIXA', 'BAIXISSIMA')))::int AS "notasBaixas",
       (count(r.id) FILTER (WHERE r.classificacao = 'BAIXISSIMA'))::int AS baixissimas,
       n.quantidade AS "quantidadeDeNotas", n.soma AS "somaDasNotas"
FROM notas n LEFT JOIN filtradas r ON TRUE
GROUP BY n.quantidade, n.soma;
```

O `total` ao lado do NPS conta só as avaliações com a nota, e `avaliacoes` conta todas; as notas de 1 a 5 e as notas baixas vêm de todas as avaliações, concluídas ou não. O NPS e a média não saem do banco: o banco só conta, e o service calcula com as regras de `src/shared/rules/` (`calcular-nps.ts`, `media.ts`), que têm testes unitários próprios.

### 5.2 Listas do painel

| ID | Consulta | Função | Rota | Junções | Filtros | Ordem e paginação |
| --- | --- | --- | --- | --- | --- | --- |
| Q07 | Lista de respostas + total | `respostasRepository.listar` | `GET /respostas` | `setores`, `turnos`, `LEFT JOIN comentarios` e `contatos_retorno` | Painel + classificação, com comentário, com pedido de retorno | Coluna e sentido pedidos, desempate pelo ID; `LIMIT`/`OFFSET`; o total na mesma transação |
| Q08 | Detalhe de uma resposta | `buscar` + `partesDoDetalhe` | `GET /respostas/:id` | As de Q07; depois itens, comentário e pedido pelo Prisma | O ID | Itens na ordem em que foram gravados (a que o paciente viu) |
| Q09 | Pedidos de retorno + total | `contatosRepository.listar` | `GET /contatos` | `respostas`, `setores`, `LEFT JOIN comentarios` e `usuarios` (o responsável), `LEFT JOIN LATERAL` na última ligação do `contato_historico`, com a contagem | Painel + status e os que estão com quem pergunta | Do consentimento mais recente; `LIMIT`/`OFFSET`; total na mesma transação |
| Q09a | Um pedido com o histórico | `buscar` + `historico` | `GET /contatos/:id` | As de Q09; depois o histórico, com quem fez, pelo Prisma | O ID | Os passos pelo ID, do mais antigo para o mais recente |
| Q09b | Um passo do atendimento | `buscarSituacao` + `assumir` ou `avancar` | `POST /contatos/:id/assumir`, `/ligacoes`, `/devolver` e `/encerrar` | `respostas` (o setor) e `usuarios` (o responsável) | O ID, o status e o responsável lidos, conferidos no próprio `UPDATE` | Numa transação: o `UPDATE` que trava o pedido, a contagem das ligações (menos no assumir), o pedido, a linha do histórico e a da auditoria |
| Q10 | Telefone de um pedido | `buscarTelefone` | `POST /contatos/:id/revelar-telefone` | `respostas` (o setor, para o escopo) e `usuarios` (o responsável) | O ID | A revelação vai para a auditoria |
| Q10a | Registro de ações + total | `auditoriaRepository.listar` | `GET /auditoria` | Nenhuma; os nomes (pessoas, setores, perguntas, categorias, turnos e telas) vêm depois, numa consulta por tipo, só dos IDs da página | Período nos dias de Brasília, quem fez, ação, setor (`setores_da_acao @>`) e o escopo do Gestor (`setores_do_autor &&` e `setores_da_acao <@` os setores dele) | Do `criado_em` mais recente, desempate pelo ID; `LIMIT`/`OFFSET`; total na mesma transação |
| Q10b | Quem aparece no registro | `auditoriaRepository.pessoas` | `GET /auditoria/pessoas` | `EXISTS` na `auditoria`, com o mesmo escopo de Q10a | O escopo | Em ordem alfabética, no código (`porNome`) |

Cada resposta tem no máximo um comentário e um pedido de retorno (as duas colunas `resposta_id` são únicas), então os `LEFT JOIN` de Q07 não repetem linhas. As listas só leem `telefone_final`; o `telefone_cifrado` sai do banco apenas em Q10 e na exportação detalhada de quem pode ver telefones.

### 5.3 Exportação

| ID | Consulta | Função | O que faz |
| --- | --- | --- | --- |
| Q11 | Respostas do arquivo | `exportacaoRepository.respostasDoArquivo` | Os IDs das respostas dos filtros, na ordem do arquivo. Só com a permissão de ver telefones a consulta faz o `LEFT JOIN contatos_retorno` e traz o telefone cifrado; sem ela, nem lê a tabela |
| Q12 | Lotes do arquivo | `respostas`, `itens`, `comentarios` | Os dados de um lote de IDs (`r.id = ANY($ids::int[])`), com `setores`, `turnos`, `categorias`, `comentarios` e `contatos_retorno` |

Primeiro vêm os IDs; depois, os dados em lotes de 500 respostas (`RESPOSTAS_POR_LOTE`), lidos só quando a aba da planilha pede o próximo. Assim a memória da API não cresce com o período exportado.

### 5.4 Pesquisa do paciente

| ID | Consulta | Função | Rota | O que faz |
| --- | --- | --- | --- | --- |
| Q13 | Abrir a pesquisa do setor | `buscarSetor`, `perguntasAtivas`, `turnos`, `lerConfiguracoes`, `sugestoesDoComentario` | `GET /publico/setores/:slug/pesquisa` | O setor pelo slug (índice único), as perguntas ativas do setor e as gerais (`setor_id` nulo), as do setor primeiro, cada grupo em ordem (`ordem`, depois `id`), com as sugestões do motivo, os turnos, as configurações e as sugestões do comentário, de todos os setores |
| Q14 | Abrir a pesquisa geral | `setoresAtivosComPerguntas`, `sugestoesDoComentario` | `GET /publico/pesquisa` | Os setores ativos e, numa segunda consulta, as perguntas ativas deles e as gerais (com as sugestões do motivo), as gerais no fim de cada setor; as sugestões do comentário, as mesmas em todos |
| Q15 | Criar a avaliação | `criar` | `POST /publico/setores/:slug/respostas` | `INSERT` da resposta, com os limites de nota de agora, e dos itens juntos, na primeira resposta (sem a nota) ou com tudo de uma vez (com a nota, já concluída) |
| Q15a | Cada resposta e a nota | `buscarPeloToken`, `mudar` | `PUT` e `DELETE /publico/respostas/:id/itens/:perguntaId`, `PUT /publico/respostas/:id/nps` | Numa transação: um `UPDATE` que confere o hash e o prazo do token e que a avaliação está aberta, e estende o prazo; só então o `upsert` do item (pelo único `(resposta_id, pergunta_id)`), o `DELETE` dele ou a nota com o `concluida_em`, e a classificação refeita com os itens que ficaram e os limites de nota da própria avaliação |
| Q15b | Nota da pesquisa geral | `buscarPorChaves`, `concluirGeral` | `POST /publico/respostas` | Numa transação: conclui as avaliações abertas dos setores pela chave de idempotência (completando os itens) e cria as que faltam; ou entra tudo, ou nada |
| Q16 | Reenvio | `buscarPorChave` / `buscarPorChaves`, `completar` | `POST /publico/setores/:slug/respostas`, `POST /publico/respostas` | Antes de gravar, a API procura a chave de idempotência (índice único); se ela já existe, devolve a avaliação gravada, com um token novo. Com a avaliação aberta, o reenvio a completa com o que veio nele (`completar`). Se dois envios iguais chegam ao mesmo tempo, o `INSERT` do segundo falha com `P2002`, e ele volta ao começo e acha a avaliação do primeiro |
| Q17 | Complemento | `buscarPeloToken`, `complementar` | `POST /publico/respostas/:id/complemento` | Numa transação: um `UPDATE` que confere o hash e o prazo do token e que a avaliação está concluída **e apaga o token na mesma instrução**; só então grava o comentário e o pedido de retorno |

**Q17** resolve a concorrência no próprio banco. Se duas requisições chegam com o mesmo token ao mesmo tempo, o PostgreSQL faz a segunda esperar a primeira; quando a segunda roda, o token já não existe, e ela não grava nada:

```sql
UPDATE respostas
SET token_complemento_hash = NULL, token_complemento_expira_em = NULL
WHERE id = $id AND token_complemento_hash = $hash AND token_complemento_expira_em > $agora
  AND concluida_em IS NOT NULL;
-- 0 linhas: o token não valia, e nada é gravado
```

### 5.5 Acesso e TV

| ID | Consulta | Função | O que faz |
| --- | --- | --- | --- |
| Q18 | Login | `authRepository.buscarParaLogin`, `registrarLogin` | A conta pelo e-mail (índice único); depois, numa transação, a sessão nova, o último login e a linha da auditoria |
| Q19 | Autenticar cada requisição | `buscarParaAutenticar` | A conta, o perfil e os setores a cada requisição: uma mudança feita pelo Super Admin vale na hora |
| Q20 | Token da TV | `tvWallRepository.buscarPeloToken`, `registrarAcesso` | A tela pelo hash do token (índice único); o último acesso só é gravado se mudou o bastante, numa condição do próprio `UPDATE` |
| Q21 | Saúde | `healthRepository.consultarBanco` | `SELECT 1`, chamado pelo `/api/health` (Docker e monitoramento) |

## 6. Segurança no acesso aos dados

- **Tudo parametrizado.** O Prisma e o `$queryRaw` em template mandam os valores separados do SQL (`$1`, `$2`...). Nenhuma consulta é montada com texto vindo da requisição, que já chega validada pelo Zod.
- **Escopo dentro da consulta.** Para o Gestor e o Visualizador, o `condicoesDoPainel` acrescenta `r.setor_id = ANY($setores::int[])` mesmo sem filtro de setor: um pedido de "todos" nunca devolve outro setor. No registro de ações (Q10a), o Gestor recebe só as linhas de quem tinha um setor dele no momento da ação e que não envolvem setor de fora.
- **Dados sensíveis só onde precisam.** O telefone cifrado não sai nas listas (seção 5.2), e a TV recebe só números agregados.

Mais em [`seguranca-e-nuvem.md`](seguranca-e-nuvem.md).
