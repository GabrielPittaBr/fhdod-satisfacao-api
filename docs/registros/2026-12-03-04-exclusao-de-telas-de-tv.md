# Exclusão de telas de TV

03/12/2026 · Agente (Claude Code)

> Ticket [26](../tickets/26-exclusao-de-telas-de-tv.md), issue [#51](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/51). Até aqui, uma tela de TV só podia ser desativada e ficava na lista para sempre, com as telas de teste e os links que vazaram. Agora o Super Admin a exclui: ela sai do banco, o link para na consulta seguinte da TV e a exclusão fica na auditoria. O botão fica no ticket 17 do front (GabrielPittaBr/fhdod-satisfacao-web#31).

## O que foi feito

- **`DELETE /tv-telas/:id`** (`tvwall:gerenciar`): `authenticate` → `authorize` → `validate(excluirTela)`, como as outras rotas das telas. Apaga a tela, ativa ou desativada, e devolve 204. Tela inexistente, ou já excluída, dá 404 com "Tela não encontrada.". É a primeira rota `DELETE` da API.
- **Repository (`excluir`):** numa transação, lê a tela, apaga com `deleteMany` e grava a linha `exclusao_de_tela_de_tv`, sem setor, com `dados: { nome, ativa, criadoEm, ultimoAcessoEm }`. Se a linha da auditoria não puder ser gravada, a tela fica.
- **O link da tela excluída:** nada muda no `tvToken`. O token não acha mais tela e cai no mesmo 401 da tela desativada ("Esta tela não está ativa.").
- **Registro de ações:** a ação entrou no `ACOES_DA_AUDITORIA`, e com isso no enum do filtro `acao`, e no `LEITURAS`, sem mudanças (o que a tela era fica em `dados`, e o nome, no alvo). O `telas` do `auditoria.repository.ts` passou a buscar o nome da tela excluída na linha da exclusão: as linhas da criação, da situação e da exclusão continuam com o nome no alvo.
- **Swagger:** a rota nova, o PATCH apontando para ela e o 401 da TV citando a tela excluída. `openapi.json` regenerado.
- **Testes** (5 novos): em `tv-wall.test.ts`, os 401 e 403 (também com a senha provisória) sem apagar nada, a exclusão da tela ativa (sai da lista, o link para e as outras continuam), a da desativada, os 404 (inexistente, já excluída, e o PATCH de uma excluída) e o 400 do ID. Em `auditoria.test.ts`, a linha gravada com o que a tela era e o registro com o nome dela em todas as linhas. O teste da transação desfeita ganhou a exclusão.
- **Documentação:** o plano (a rota na tabela de endpoints, a regra da `tv_telas` e a exceção na "Exclusão lógica"), o comentário do `schema.prisma`, `modelo-de-dados-e-requisitos.md`, `padroes-banco-de-dados.md`, os requisitos (RF-TV-05) e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| `findUnique` e depois `deleteMany`, e não `delete` | O `delete` do Prisma dá erro quando a linha não existe. Duas exclusões da mesma tela ao mesmo tempo: a segunda espera a primeira no `DELETE`, recebe `count` 0 e devolve 404, sem gravar uma segunda linha na auditoria |
| A leitura da ação é "nada" | O que a tela era fica em `dados`, para quem precisar investigar. Para o registro, basta saber quem excluiu qual tela: o alvo já diz. Assim o contrato não ganha campo nem tipo de mudança novos |
| O nome da tela excluída vem da linha da exclusão | O registro mostra o nome de hoje de cada alvo. Sem a tela no banco, as linhas dela ficariam sem nome. A segunda consulta só roda quando falta alguma tela, e o ID nunca volta a ser usado (sequência do PostgreSQL) |
| Sem linha de revisão no topo do plano | A mudança é uma exceção ao modelo de dados, e fica registrada em "Decisões do modelo" e na tabela da `tv_telas`. A linha de revisão é das mudanças de regra de negócio |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, o módulo `tv-wall`, o módulo `auditoria` e o teste do contrato.
- PostgreSQL 18 do `docker-compose.yml`, para os testes de integração.

## Como foi verificado

- **Testes:** 678 em 57 arquivos, todos passando.
- **Mutações:** sem o nome buscado na linha da exclusão, o teste da auditoria falhou; com o repository devolvendo "excluída" para a tela que não existe, o teste do 404 falhou.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm openapi:exportar` e `prisma validate` passaram.

## O que mudou em relação ao plano

- A tela de TV é a exceção ao "nada é apagado de verdade": a excluída sai do banco, e a auditoria guarda o que ela era.
- A tabela de endpoints ganhou `DELETE /tv-telas/:id`.

## Pendências e dúvidas

- **Botão no painel:** ticket 17 do front (GabrielPittaBr/fhdod-satisfacao-web#31), depois deste PR. Ao gerar os tipos, o `rotulos.ts` do registro de ações precisa do nome da ação `exclusao_de_tela_de_tv`.
