# Registro de ações: consulta da auditoria e escopo por setor

02/12/2026 · Agente (Claude Code)

> Ticket [23](../tickets/23-registro-de-acoes.md), issue [#48](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/48). A API já gravava a auditoria, mas ninguém conseguia lê-la, e as mudanças em setores, categorias, turnos e telas de TV nem chegavam a ser gravadas. Agora o Super Admin e o Gestor consultam o registro, cada um com o seu escopo, e toda mudança do painel entra nele. A tela fica no ticket 16 do front (GabrielPittaBr/fhdod-satisfacao-web#30).

## O que foi feito

- **Migration `20261202232924_registro_de_acoes`:** a `auditoria` ganhou `setores_da_acao` e `setores_do_autor` (`integer[]`, não nulas, vazias por padrão) e quatro índices: `(criado_em, id)` para a ordem e o período, `(usuario_id, criado_em)` para o filtro "Quem fez" (a chave estrangeira saiu da lista `CHAVES_SEM_INDICE`) e um GIN em cada lista, para o escopo e o filtro por setor. As linhas antigas ganharam os setores pelo que já guardavam em `dados` (ver "Decisões").
- **Gravação:** o `linhaDeAuditoria` recebe os setores da ação, e o `autorDe(usuario, ip)`, de `src/database/auditoria.ts`, os de quem fez (os `setorIds` de quem está logado, vazios para Super Admin e Ouvidoria). As ações ficaram numa lista só, `ACOES_DA_AUDITORIA` (`src/shared/constants/acoes-da-auditoria.ts`), que tipa a gravação e vira o enum `AcaoDaAuditoria` do contrato. Todas as chamadas de hoje mandam os setores pela tabela do ticket; o login e a troca de senha leem os setores da conta no login.
- **Ações novas:** criação, edição e situação dos setores; criação e edição das categorias e dos turnos; criação e situação das telas de TV (sem o token); e a troca de nome de um usuário (`alteracao_de_nome_do_usuario`), que antes não ia para o registro. Cada uma entra na mesma transação da mudança, e as edições guardam o antes e o depois. Um pedido que não muda nada não grava linha nem mexe no `atualizado_em`.
- **Consulta (`src/modules/auditoria/`):**
  - `GET /auditoria`: da ação mais recente para a mais antiga (`criado_em` e `id`), paginada, com os filtros `inicio` e `fim` (dias de Brasília), `usuarioId`, `acao` e `setorId` (com o `setorScope`). Cada linha traz o autor (nome e perfil), o alvo (tipo, ID e nome), os setores com os nomes, as mudanças (`campo`, `antes` e `depois`, só do que mudou), os filtros da exportação e, só para o Super Admin, o `ip`;
  - `GET /auditoria/pessoas`: quem aparece nas ações que a pessoa pode ver, em ordem alfabética, para o filtro "Quem fez";
  - o escopo fica no SQL (`condicoesDoEscopo`); o `auditoria.leitura.ts` transforma o `dados` de cada ação na linha do registro, sem ler o banco, e o service busca os nomes de todos os IDs da página com uma consulta por tipo.
- **Permissão:** `auditoria:ver` passou a valer também para o Gestor (o mapa e os dois testes dele).
- **Contrato:** `openapi.json` regenerado, com os schemas `AcaoRegistrada`, `AcaoDaAuditoria`, `CampoDaMudanca`, `MudancaDaAcao`, `ValorDaMudanca`, `AlvoDaAcao`, `TipoDoAlvo`, `SetorDaAcao`, `AutorDaAcao`, `ExportacaoAuditada` e `PessoaDaAuditoria`.
- **Testes:** `tests/integration/auditoria.test.ts` (28) e `src/modules/auditoria/auditoria.leitura.test.ts` (7), novos; os de `auth`, `perguntas`, `usuarios`, `permissoes` e `modelo-de-dados` passaram a conferir as duas colunas, os índices e a troca de nome.
- **Correção num teste antigo** (commit próprio): o `exportacao-pdf.test.ts` criava as respostas com o envio "agora" e filtrava novembro pela data do envio. Em dezembro, o arquivo ficava vazio e o teste falhava. O envio passou a ser fixo no dia do atendimento.
- **Documentação:** o plano (as duas rotas no MVP, a linha `auditoria:ver` com o Gestor, a regra de quem vê o quê e as colunas no modelo de dados), o `AGENTS.md` (a auditoria e a seção "Registro de ações"), o README e os documentos de `docs/` que a mudança desatualizava: modelo de dados, padrões do banco, classes e consultas, requisitos (RF-AUD-02 novo), arquitetura, segurança e o plano de testes.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Os setores do autor gravados na linha, e não lidos de `usuario_setores` na consulta | É a regra do ticket: o que a pessoa fez enquanto estava no setor continua com o gestor dele, e o que fizer depois de sair, não. Com a junção na consulta, o registro mudaria a cada troca de setor |
| O escopo do Gestor como `setores_do_autor && seus` e `setores_da_acao <@ seus` | O primeiro diz "a pessoa era da equipe"; o segundo, "nada de outro setor", a regra do resto do painel. A ação sem setor (lista vazia) passa no `<@`, como o ticket pede para o login |
| Listas `integer[]` com GIN, e não uma tabela de ligação | As listas são gravadas uma vez e comparadas inteiras; o GIN atende o `&&`, o `<@` e o `@>`. A exceção à primeira forma normal ficou explicada no modelo de dados |
| A troca de nome como ação própria (`alteracao_de_nome_do_usuario`) | O ticket pede que a troca de nome vá para o registro, e a tabela dele não tinha uma ação para ela. Juntar com a de perfil mudaria o sentido de `alteracao_de_perfil`, que o filtro por ação usa. Editar os dois grava duas linhas |
| A exportação sem filtro de setor guarda todos os setores que cobriu | "Os setores que o arquivo cobriu", do ticket: os do Gestor, ou todos os setores para quem enxerga todos. Assim o arquivo de dois setores não aparece para o gestor de um só |
| As linhas antigas, por aproximação | Elas não guardaram os setores de quem fez: valem os de hoje. A exportação antiga sem setor ganhou os setores de hoje do Gestor e do Visualizador, e, para quem enxerga todos, os que já existiam na hora; a troca de setores, os de antes e os de depois. Foi além do que o ticket pedia (o `setorId` em `dados`) para essas linhas não sumirem nem aparecerem para o gestor errado |
| Os nomes de hoje no alvo e nos setores; os valores gravados nas mudanças | A API resolve os nomes, como o ticket pede, sem gravar nome em cada linha. As mudanças mostram o que foi gravado no momento, então uma edição de nome continua legível depois de outra |
| O alvo da nova ordem das perguntas é o setor, e o da revelação do telefone, a resposta | A nova ordem mexe em várias perguntas do setor. A revelação fica na tabela dos pedidos de retorno, mas o que o painel abre é a resposta. A exportação não tem alvo: não é de um registro |
| `campo` das mudanças como enum do contrato (`CampoDaMudanca`) | O front dá um nome a cada campo pelo `rotulos.ts` dele; campo novo na API quebra o `typecheck` de lá até ganhar nome, como o ticket do front pede para as ações |
| O `ip` só para o Super Admin, e para o Gestor o campo nem vem | O IP é dado pessoal de quem usa o painel; o ticket pede que o campo não venha |
| Uma linha antiga com formato inesperado não quebra a consulta | O `auditoria.leitura.ts` lê o JSON sem confiar no formato: o que não se lê fica de fora (sem alvo, sem mudanças), e a página continua abrindo |
| Edições e situações que não mudam nada não gravam, também nos cadastros | Como nas perguntas e nos usuários. Antes, setores, categorias, turnos e telas regravavam a linha mesmo sem mudança; sem isso, o registro teria linhas vazias |
| Nenhuma trava no banco contra `UPDATE` e `DELETE` na auditoria | Os dados de demonstração e o `limparBanco` dos testes apagam linhas. A regra "só leitura" é das rotas: nenhuma edita ou apaga, e o teste confere que `PUT`, `PATCH` e `DELETE` dão 404 |
| O teste da transação com um autor que não existe no banco | É a forma de fazer a linha da auditoria falhar depois da mudança, pelas rotas de verdade: a chave estrangeira recusa a linha, e o teste confere que o setor, a categoria, o turno e a tela ficaram como estavam |

## Ferramentas e skills usadas

- Claude Code, lendo o ticket, a issue do front (GabrielPittaBr/fhdod-satisfacao-web#30), o plano, o `AGENTS.md`, os módulos que gravam a auditoria e os testes.
- PostgreSQL 18 do `docker-compose.yml`: o banco de teste e um banco descartável, para conferir a migration nas linhas antigas.
- `prisma migrate diff`, para conferir que o banco migrado e o schema batem (o `NOT NULL` escrito à mão não volta numa migration gerada depois).

## Como foi verificado

- **Testes:** 673 testes em 57 arquivos, todos passando (175 unitários em 32 arquivos e 498 de integração em 25).
- **Migration nas linhas antigas:** num banco descartável, com linhas inventadas de cada tipo (pergunta, revelação, exportação com e sem setor de um Gestor e de um Super Admin, troca de setores, login de cada perfil), a migration preencheu as duas listas como descrito em "Decisões". Um erro de precedência no `||` do JSON, que dava a lista vazia na troca de setores, foi achado assim e corrigido com parênteses.
- **Mutações:** 9, nos testes novos e nos que mudaram. 8 foram pegas: sem o `&&` do autor (5 testes falharam), sem o `<@` da ação (2), o IP para todos (1), o fim do período excluído (1), o desempate pelo ID invertido (1), a situação do setor gravada mesmo sem mudar (1), as mudanças com os campos que não mudaram (2) e os setores gravados para o Super Admin no login (1). A que passou é equivalente: no filtro de um setor só, `@>` e `&&` dão o mesmo resultado.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm openapi:exportar` passaram; o `prisma migrate diff` entre o banco migrado e o schema saiu vazio.

## O que mudou em relação ao plano

- **`GET /auditoria` saiu da fase 2** e entrou no MVP, com o Gestor. O plano dizia "só o Super Admin, fase 2"; a tabela de permissões, a de rotas e a lista da fase 2 foram atualizadas, e a regra de quem vê o quê entrou em "Perfis e permissões".
- **Ação a mais:** `alteracao_de_nome_do_usuario`, que a tabela do ticket não tinha (ver "Decisões").
- **Aproximação das linhas antigas** além do pedido: as exportações sem setor e as trocas de setores também ganharam os setores da ação.
- **Mudança de comportamento:** editar um setor, uma categoria ou um turno sem mudar nada, ou pedir a situação que a tela já tem, não regrava a linha. A resposta é a mesma de antes.

## Pendências e dúvidas

- **Front:** a tela fica no ticket 16 do front (GabrielPittaBr/fhdod-satisfacao-web#30), que já pode começar com este contrato.
- **Para o hospital:** o Gestor não vê o que o Super Admin mudou nos setores dele (fora deste ticket, pela regra pedida). Se o hospital quiser, basta incluir no escopo do Gestor as ações do Super Admin com setor dentro dos dele: muda a consulta, não o banco.
- **Para o hospital:** o prazo de retenção do registro, como o dos telefones.
- **Fora deste ticket:** as tentativas de login recusadas continuam só no log do servidor, e a exportação do registro em Excel não existe.
- **Nomes de hoje:** um setor renomeado aparece com o nome novo também nas ações antigas (o alvo e os setores); as mudanças guardam os valores da época. Se o hospital precisar do nome da época no alvo, ele terá de ser gravado em `dados`.
