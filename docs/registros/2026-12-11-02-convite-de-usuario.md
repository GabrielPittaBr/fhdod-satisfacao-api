# Convite de usuário: link de uso único com código

11/12/2026 · Agente (Claude Code) · [Ticket 36](../tickets/36-convite-de-usuario.md) · [Issue #78](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/78)

> O Super Admin cria a conta e recebe um link e um código de 6 números, no lugar da senha provisória. A pessoa abre o link, digita o código, cria a própria senha e já entra.

## O que foi feito

- **Tabela `convites`** (migration `20261211150000_convites_de_usuario`): no máximo um por conta, só com os hashes do token e do código, as tentativas e a validade.
- **Super Admin:** o `POST /usuarios` devolve `{ usuario, convite }`; o `POST /usuarios/:id/convite`, novo, gera outro; e o `GET /usuarios` mostra a situação do convite (`PENDENTE`, `VENCIDO` ou `BLOQUEADO`). O token e o código saem uma vez só, com `no-store`.
- **Quem recebe:** `POST /auth/convite/conferir`, que não gasta o convite, e `POST /auth/convite/aceitar`, que cria a senha e abre a sessão. As duas dividem o limite de 20 falhas em 15 minutos por IP.
- **Registro de ações:** `geracao_de_convite` e `aceite_de_convite`. O logger passou a ocultar `codigoDeAcesso`.
- **Demonstração:** o `pnpm db:demo` apaga os convites das contas de demonstração.
- **Testes:** `convites.test.ts` (integração) e `convite.test.ts` (unitário), novos, e casos nos testes de usuários, logs, demonstração e modelo de dados.
- **Documentos:** plano, requisitos (RF-USU-01 e RF-AUT-07, novo), modelo de dados, segurança, arquitetura, padrões do banco, mapeamento e `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| A trava é a linha da conta em `usuarios`, e não a do convite | Aceitar, gerar outro, desativar e redefinir mexem nas duas tabelas. Começando todas pela conta, entram uma de cada vez e não travam uma à outra |
| A conferência devolve o resultado, e o erro só é lançado fora da transação | Lançado dentro, ele desfaria a contagem da tentativa errada |
| `usuario_id` é a chave primária de `convites` | Garante um convite por conta sem uma coluna `id` que ninguém usaria |
| O quinto código errado ainda responde 400, dizendo que o convite foi bloqueado; depois, 404 | A pessoa fica sabendo por que precisa pedir outro. O código certo depois disso também dá 404 |
| `PATCH /auth/senha` dá 401 se a conta tem um convite, ou se a pessoa criou a senha por ele depois de a sessão ser conferida | O token de acesso de uma sessão provisória dura até 15 minutos. Sem isso, quem tivesse a senha provisória antiga criaria a senha por fora do convite, ou trocaria a que a pessoa acabou de criar |
| Código fora do formato (que não sejam 6 números) dá 400 sem contar tentativa | Não é um palpite. Conta só no limite por IP |

## Ferramentas e skills usadas

- Claude Code, num worktree à parte e com um banco de teste próprio, porque o ticket 35 estava em andamento na pasta principal.
- PostgreSQL 18 do `docker-compose.yml`, para os testes de integração.

## Como foi verificado

- `pnpm lint`, `pnpm typecheck`, `pnpm test` (883 testes em 66 arquivos), `pnpm build` e `pnpm openapi:exportar`, já sobre a `develop` com o ticket 35.
- **Mutações:** 14 defeitos postos de propósito (trava, contagem, validade, exclusões, limite, log e seed). Os testes pegaram 13; o que escapou, o convite de uma conta inativa, ganhou um teste.

## O que mudou em relação ao plano

- A conta nova não nasce mais com uma senha provisória. Ela continua em "Redefinir senha" e no primeiro Super Admin.
- **O `POST /usuarios` mudou de formato:** `senhaProvisoria` saiu e `convite` entrou. É uma exceção à regra de não quebrar o contrato, prevista no ticket: a API e o front deste assunto vão juntos para a `main`.

## Pendências e dúvidas

- As telas são o ticket 29 do front (GabrielPittaBr/fhdod-satisfacao-web#73). Até elas entrarem, o front da `develop` não mostra o convite ao criar uma conta.
- **Demonstração pública:** a migration cria uma tabela, então falta ligar o RLS em `convites` no Supabase depois do `pnpm db:deploy`, como diz o README.
- Os testes de "rodar de novo" da demonstração levam cerca de 3 s dos 5 s do limite, também na `develop` sem este ticket. Com a máquina ocupada, às vezes passam do tempo.
