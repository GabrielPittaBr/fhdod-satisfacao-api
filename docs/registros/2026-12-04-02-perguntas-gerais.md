# Perguntas gerais e sugestões do comentário para todos os setores

04/12/2026 · Agente (Claude Code)

> Pedido sem ticket. Não havia como criar uma pergunta que valesse para todos os setores, e as sugestões do comentário, que aparecem depois da nota de 0 a 10, eram escolhidas em cada setor, embora a nota seja a mesma pergunta para todos ("recomendaria o hospital"). Agora há perguntas gerais e as sugestões do comentário são uma só lista por tipo, para todos os setores. A tela fica na seção Perguntas do front (GabrielPittaBr/fhdod-satisfacao-web, branch `feat/perguntas-gerais`).

## O que foi feito

- **Perguntas gerais:** `perguntas.setor_id` aceita nulo (migration `20261204120000_perguntas_gerais`). A pergunta sem setor é geral: `GET` e `POST /perguntas-gerais` e `PUT /perguntas-gerais/ordem`; a edição e a situação usam as rotas pelo ID, como as do setor. O contrato devolve `setorId: null`.
- **Na pesquisa:** a pesquisa do setor e a geral (`/avaliar`) trazem as perguntas ativas do setor e depois as gerais (`ORDEM_DAS_PERGUNTAS`, com o setor nulo por último, e `ativasDosSetores`). O envio, a gravação de cada resposta e a conferência dos itens já usavam essa lista, então a geral é respondida como qualquer outra.
- **Sugestões do comentário para todos:** saíram da coluna `setores.sugestoes_do_comentario` e foram para a linha `sugestoes_do_comentario` da tabela `configuracoes` (`CHAVE_DAS_SUGESTOES_DO_COMENTARIO`). A migration copia as do primeiro setor (pelo ID) que tinha alguma frase. As rotas viraram `GET` e `PUT /sugestoes-do-comentario`. A pesquisa pública continua com o campo `sugestoesDoComentario` em cada setor, agora igual em todos: o front da pesquisa não muda.
- **Quem muda:** o que vale para todos os setores só muda por quem enxerga todos eles (`podeAcessarSetor(usuario, null)`, o Super Admin). O Gestor lê as gerais e as sugestões, para saber o que a pesquisa dos seus setores mostra, e a mudança dele dá 403 com o `MENSAGEM_SO_TODOS_OS_SETORES`.
- **Auditoria:** as ações nas gerais usam as mesmas ações das perguntas, com o `setorId` nulo e sem setor. A troca das sugestões do comentário fica na entidade `configuracoes`, sem alvo e sem setor; as linhas antigas, por setor, continuam legíveis.
- **Demonstração:** as sugestões do comentário de `dados.ts` saíram do Pronto Atendimento para `SUGESTOES_DO_COMENTARIO_DE_DEMONSTRACAO`, gravadas nas configurações a cada `pnpm db:demo`.
- **Testes:** `perguntas.test.ts` (as gerais e as sugestões novas), `pesquisa.test.ts` e `pesquisa-geral.test.ts` (a geral no fim de cada setor e no envio), `auditoria.test.ts`, `auditoria.leitura.test.ts` e `demonstracao.test.ts`. O `openapi.json` foi exportado de novo.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| A geral é a pergunta com `setor_id` nulo, e não uma tabela nova ou uma cópia em cada setor | A pesquisa, os itens, a ordem e a auditoria já funcionam com perguntas; uma cópia por setor teria de ser mantida igual à mão. Os relatórios usam o setor da resposta e o texto copiado no item, então não mudam |
| As gerais vêm depois das do setor | O setor pergunta primeiro o que é dele; as gerais ficam junto da nota de 0 a 10, que também é do hospital |
| Na pesquisa geral (`/avaliar`), a geral aparece em cada setor escolhido | Cada setor tem a própria avaliação, com a classificação dele, e a resposta da geral entra na avaliação de cada setor, como a nota de 0 a 10 do envio geral |
| As sugestões do comentário ficam nas `configuracoes`, fora das `CONFIGURACOES_PADRAO` | São uma configuração do hospital, como o texto da nota. O valor é um objeto, e o `lerConfiguracoes` só aceita o tipo do padrão; sem a linha, não há sugestões, como antes em cada setor |
| Só quem enxerga todos os setores muda o que é geral | Um Gestor mudaria a pesquisa de setores que não são dele |
| A migration guarda as do primeiro setor que tinha frases | As sugestões entraram ontem (ticket 28), e só o Pronto Atendimento da demonstração as tinha. Um setor com frases diferentes perde as dele |

## Como foi verificado

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e o teste do contrato passaram. O `prisma migrate diff` entre o schema e o banco de teste migrado saiu vazio.
- Com o front da branch e o banco de desenvolvimento: a pergunta geral criada no painel apareceu no fim de cada setor do `GET /publico/pesquisa`, e as sugestões do elogio trocadas num setor saíram em todos. O Gestor leu as gerais e as sugestões e não conseguiu mudá-las.

## Ferramentas e skills usadas

- Claude Code, lendo o `AGENTS.md`, o módulo das perguntas, o da pesquisa e os testes, e o painel de navegador do app para conferir com o front.

## O que mudou em relação ao plano

- O plano tinha só perguntas de um setor. A pergunta geral entrou na tabela `perguntas`, nas rotas e nos requisitos (RF-PER-06).
- O ticket 28 pôs as sugestões do comentário em cada setor. Agora são uma lista só, nas configurações (RF-PER-05).

## Pendências e dúvidas

- Na pesquisa geral (`/avaliar`), quem escolhe vários setores responde a geral uma vez em cada um. Se o hospital preferir uma vez só, o front pode perguntar na primeira e repetir a resposta nos outros setores.
- A demonstração não tem uma pergunta geral pronta: o Super Admin cria uma na seção Perguntas.
