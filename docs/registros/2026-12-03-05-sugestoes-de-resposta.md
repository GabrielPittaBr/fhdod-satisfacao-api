# Sugestões de resposta no motivo e no comentário

03/12/2026 · Agente (Claude Code)

> Ticket [28](../tickets/28-sugestoes-de-resposta.md), issue [#53](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/53). A pesquisa passa a oferecer frases prontas no motivo da nota ruim e no comentário depois da nota de 0 a 10: a pessoa toca numa, a frase vai para a caixa de texto e dá para mudá-la antes de enviar. O catálogo das frases fica no front (ticket 19 de lá, GabrielPittaBr/fhdod-satisfacao-web#33); a API guarda as que cada pergunta e cada setor escolheram e as entrega nas duas pesquisas.

## O que foi feito

- **Migration `20261203201457_sugestoes_de_resposta`:** `perguntas.sugestoes` (`text[]`, não nula, vazia por padrão) e `setores.sugestoes_do_comentario` (`jsonb`, não nula, `{}` por padrão). O `NOT NULL` da lista vai em SQL no fim da migration, como nas listas da auditoria, porque o Prisma cria as listas sem ele.
- **Regras das listas**, no `perguntas.schemas.ts`: até `MAXIMO_DE_SUGESTOES` (5) frases, cada uma com até `SUGESTAO_MAXIMO` (80) caracteres, sem os espaços das pontas, sem frase vazia e sem repetir, nem com maiúsculas diferentes (`MENSAGENS_DAS_SUGESTOES`). A lista vazia quer dizer sem sugestões.
- **Perguntas:** a criação e a edição aceitam `sugestoes`, só na escala de 1 a 5 (nos outros tipos, a lista com frases dá 400 em `sugestoes`, e a lista fica vazia). Na edição, sem o campo, ficam as que a pergunta já tem. A `Pergunta` do contrato ganhou `sugestoes`, e a edição que não muda nada continua sem gravar.
- **Sugestões do comentário:** `GET` e `PUT /setores/:setorId/sugestoes-do-comentario`, no módulo das perguntas, com `perguntas:gerenciar` e o `setorScope`. O `PUT` recebe as quatro listas (`ELOGIO`, `RECLAMACAO`, `SUGESTAO` e `OUTRO`), com as mesmas regras e o erro no tipo, e devolve as listas como ficaram (schema `SugestoesDoComentario`). O JSONB é lido com o `sugestoesDoComentarioGravadas`, sem confiar no formato.
- **Pesquisa:** o `GET /publico/setores/:slug/pesquisa` e o `GET /publico/pesquisa` mandam as sugestões do motivo em cada pergunta de 1 a 5 (`motivo: { ateNota, sugestoes }`) e as do comentário no setor (`setor.sugestoesDoComentario` na do setor e `sugestoesDoComentario` em cada `SetorDaPesquisa` na geral). Os envios e o complemento não mudaram: a frase escolhida é texto como outro qualquer.
- **Auditoria:** as sugestões entram no antes e no depois da criação e da edição da pergunta, e a troca das do comentário grava `edicao_de_sugestoes_do_comentario` (entidade `setores`, o setor como setor da ação, com o `setorId` e as quatro listas de antes e de depois); o pedido que não muda nada não grava. No registro de ações, a ação entrou no enum `AcaoDaAuditoria`, o alvo é o setor, e o `CampoDaMudanca` ganhou `sugestoes`, `sugestoesDeElogio`, `sugestoesDeReclamacao`, `sugestoesDeSugestao` e `sugestoesDeOutro`. Numa criação, a lista vazia fica de fora das mudanças, como já ficava o `null`.
- **Dados de demonstração:** sugestões do motivo em três perguntas do Pronto Atendimento e numa da Internação, e as do comentário no Pronto Atendimento. Rodar de novo volta as sugestões ao que está no `dados.ts`.
- **Contrato:** `openapi.json` regenerado.
- **Testes:** 15 novos (as regras das listas na criação, a sugestão só na escala, a edição que mantém e a que tira as sugestões, as seis das sugestões do comentário com o escopo do gestor e a leitura do JSONB, as sugestões na pesquisa do setor, a frase escolhida como texto livre, a ação nova no registro, duas da leitura da auditoria e as da demonstração dentro das regras da API) e os de antes acompanhando os campos novos, entre eles o da pesquisa geral. As factories `criarPergunta` e `criarSetor` ganharam as sugestões.
- **Documentação:** o plano (a regra em "Regras de negócio atualizadas", o modelo de dados, a decisão do modelo, as rotas e as etapas 3 e 5 do fluxo da pesquisa), os requisitos (RN-21, RF-PER-05 e RF-PES-15), o modelo de dados, o mapeamento das classes e consultas, a arquitetura e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| As rotas das sugestões do comentário no módulo das perguntas, e não num módulo novo | O ticket pede `perguntas:gerenciar` e o escopo de quem cuida das perguntas do setor, e o front as edita na página de perguntas do setor. A rota fica junto das outras `/setores/:setorId/...` desse módulo |
| Na edição, sem o campo `sugestoes`, ficam as que a pergunta já tem | Regra do `AGENTS.md`: campo novo entra como opcional e não quebra o front. O formulário de hoje manda a pergunta inteira sem as sugestões; se a falta valesse a lista vazia, mudar o texto de uma pergunta da demonstração apagaria as sugestões dela. A lista vazia continua tirando as sugestões, e a pergunta que deixa de ser de 1 a 5 fica sem elas |
| `sugestoes` sempre como lista, vazia fora da escala, e não `null` como as `opcoes` | O ticket diz que a lista vazia quer dizer sem sugestões. Com um só jeito de dizer "nenhuma", o front não trata dois casos; `null` no pedido dá 400 |
| O `PUT` recebe as quatro listas, todas obrigatórias | Ele substitui as sugestões do setor inteiras. Se uma lista que falta valesse a vazia, um pedido incompleto apagaria frases sem a pessoa pedir; com o 400, o erro aparece |
| O `PUT` devolve 200 com as listas gravadas | A tela mostra o que ficou, já sem os espaços das pontas, como na edição da pergunta. A nova ordem das perguntas devolve 204 porque ali não há nada novo para mostrar |
| O erro de uma lista do comentário vai no tipo (`ELOGIO`, `RECLAMACAO`...) | É o caminho do campo no corpo, como o `sugestoes` da pergunta e o `opcoes`. O ticket só fixou o campo da pergunta |
| As sugestões do comentário num JSONB do setor, com `{}` por padrão e leitura tolerante | O ticket pede o JSONB, porque elas não entram em conta nenhuma. A leitura segue a das configurações: o tipo que falta, ou que não é lista, vale a lista vazia, e uma gravação antiga ou feita à mão não derruba a pesquisa |
| Sem `CHECK` no banco para os 5 e os 80 caracteres | As opções da pergunta também não têm: as regras ficam num lugar só, na API. A lista da pergunta ganhou só o `NOT NULL`, como as da auditoria |
| Um `CampoDaMudanca` por tipo de comentário (`sugestoesDeElogio`...) | A mudança do registro só tem campo, antes e depois. Com um campo por tipo, o front mostra cada lista que mudou sem abrir o JSON, e só as que mudaram aparecem |
| Na criação, a lista vazia fica fora das mudanças do registro | Como o `null`: uma pergunta criada sem sugestões não precisa de uma linha "Sugestões: nenhuma". Só a criação muda; a edição continua mostrando a lista que ficou vazia |
| As sugestões do comentário no `setor` da pesquisa do setor | Na geral, elas vêm em cada setor. No mesmo lugar nas duas pesquisas, o front as lê do mesmo jeito |
| O campo opcional da pesquisa sem `.meta()` próprio | Com a descrição no campo, o gerador do OpenAPI repete o objeto inteiro no lugar do `$ref`, e o front perderia o tipo `SugestoesDoComentario`. A explicação foi para a descrição do componente |
| As frases da demonstração curtas, na voz do paciente e sem marcar gênero | É a regra do catálogo do front (GabrielPittaBr/fhdod-satisfacao-web#33), e a demonstração mostra o que o hospital vai ver |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, a do front (GabrielPittaBr/fhdod-satisfacao-web#33), o plano, o `AGENTS.md` e os módulos das perguntas, da pesquisa e da auditoria.
- PostgreSQL 18 do `docker-compose.yml`, para a migration e os testes de integração, e um banco descartável no container de teste para a checagem de ponta a ponta.

## Como foi verificado

- **Testes:** 704 em 57 arquivos, todos passando.
- **Mutações:** 8, todas pegas pelos testes: sugestões aceitas em qualquer tipo de pergunta (1 teste falhou), repetidas sem ignorar as maiúsculas (3), a edição sem o campo apagando as sugestões (1), o `PUT` sem o `setorScope` (1), a troca sem auditoria (4), a pesquisa sem as sugestões do motivo (2), a pesquisa geral sem as do comentário (1) e a leitura do JSONB aceitando qualquer item (1).
- **Ponta a ponta:** o build (`node dist/server.js`) num banco novo, com o seed base e os dados de demonstração: as duas pesquisas com as sugestões do `dados.ts`, a Gestora da demonstração lendo e trocando as do comentário do seu setor (e a pesquisa mostrando a troca na hora), a edição de uma pergunta com sugestões, o 400 numa pergunta de sim ou não com sugestões, o 403 num setor que não é dela e as duas ações no registro de ações. Depois, o banco foi apagado.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm openapi:exportar` passaram.

## O que mudou em relação ao plano

- Regra nova: as sugestões de resposta no motivo e no comentário. Entrou no plano, com as duas colunas e as rotas, e nos requisitos (RN-21, RF-PER-05 e RF-PES-15).
- O ticket diz que as perguntas aceitam `sugestoes`; a edição sem o campo mantém as que a pergunta tem, em vez de apagá-las (ver as decisões).

## Pendências e dúvidas

- **Telas:** o ticket 19 do front (GabrielPittaBr/fhdod-satisfacao-web#33) só começa depois que este PR entrar na `develop`. Lá, o `ROTULO_ACAO` e o `ROTULO_CAMPO` são tipados pelo contrato: gerar os tipos de novo faz o `pnpm typecheck` do front pedir o nome de `edicao_de_sugestoes_do_comentario` e dos cinco campos novos, como o próprio arquivo prevê.
- **`MotivoDaPergunta` sem nome no contrato:** desde o ticket 27, o `motivo` da pergunta pública sai como objeto escrito por inteiro, sem o `$ref`, porque o campo tem descrição própria (o mesmo caso da decisão acima). O front não ganha o tipo `MotivoDaPergunta` com nome; se fizer falta, basta tirar a descrição do campo, num PR à parte.
- **Confirmar com o hospital** as frases da demonstração e se 5 por lista bastam. O limite é uma constante da API e do front.
