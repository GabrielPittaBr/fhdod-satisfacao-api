# Troca da senha provisória sem digitá-la de novo

03/12/2026 · Agente (Claude Code)

> Ticket [29](../tickets/29-troca-da-senha-provisoria.md), issue [#54](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/54). No primeiro acesso, e depois de "Redefinir senha", a tela "Crie a sua senha" pedia de novo a senha provisória que a pessoa tinha acabado de digitar no login. Agora a API aceita a troca sem ela enquanto a conta está com a senha provisória, e a sessão aberta com essa senha dura 30 minutos. A tela fica no ticket 20 do front (GabrielPittaBr/fhdod-satisfacao-web#34).

## O que foi feito

- **`PATCH /auth/senha`:** o `senhaAtual` ficou opcional no schema. O service decide: com `trocarSenha: true`, pode faltar; se vier, é conferido como antes; com `trocarSenha: false`, a falta dá 400 em `senhaAtual` ("Digite a senha atual"), a mesma mensagem do campo vazio.
- **A nova senha contra a gravada:** o service confere a `novaSenha` contra o hash atual. Na conta com a senha provisória, o erro é "A nova senha precisa ser diferente da provisória."; nas outras, a mensagem de sempre, "diferente da atual".
- **Sessão provisória de 30 minutos** (`VALIDADE_DA_SESSAO_PROVISORIA_MS`): o login de uma conta com `trocarSenha: true` grava o refresh e o cookie com 30 minutos. Na renovação, enquanto a conta continua com a senha provisória, o refresh novo vence no mesmo instante que o antigo. A troca abre a sessão normal, de `REFRESH_TOKEN_TTL_DAYS`.
- **Auditoria:** a linha `troca_de_senha` ganhou `dados: { semSenhaAtual }`, na mesma transação de antes. A leitura do registro de ações continua sem mostrar nada dessa linha além da ação.
- **Swagger:** o login, o cookie e a troca dizem quando o `senhaAtual` pode faltar e quanto dura a sessão provisória. `openapi.json` regenerado.
- **Testes** (`tests/integration/auth.test.ts`, 5 novos): o refresh de 30 minutos e a renovação que não o estica (com o relógio parado), a troca sem `senhaAtual` no primeiro acesso (com a sessão nova de 7 dias e o `semSenhaAtual` na auditoria), a recusa sem `senhaAtual` numa conta que já trocou, a nova igual à provisória e a `senhaAtual` errada no primeiro acesso. O teste da troca de antes passou a conferir o `semSenhaAtual: false`.
- **Documentação:** o plano ("Senhas e contas" e a revisão no topo), os requisitos (RF-AUT-05) e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| A regra no service, e não no Zod | Só o service sabe se a conta está com a senha provisória (`trocarSenha` de quem está logado). O Zod continua conferindo o formato |
| A nova senha conferida contra o hash também quando a senha atual vem | Antes, a comparação era só entre os dois campos do corpo. Sem a senha atual, o front não tem mais com o que comparar, e a mesma conferência vale nos dois casos |
| A renovação copia o prazo do refresh antigo | É o jeito mais simples de "não esticar": a sessão provisória acaba 30 minutos depois do login, renovada ou não. Não precisa de coluna nova |
| O prazo curto lido de `trocarSenha` do usuário, e não do refresh | Se o Super Admin redefine a senha de quem está logado, as sessões já são revogadas na mesma transação; a próxima sessão nasce no login, já com a senha provisória e com os 30 minutos |
| `senhaAtual` faltando numa conta normal dá "Digite a senha atual" | É a mensagem do campo vazio, que o front já mostra no campo. Para quem usa a tela, faltar e vir vazio são a mesma coisa |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, a do front (GabrielPittaBr/fhdod-satisfacao-web#34), o plano, o `AGENTS.md` e o módulo `auth`.
- PostgreSQL 18 do `docker-compose.yml`, para os testes de integração.

## Como foi verificado

- **Testes:** 678 em 57 arquivos, todos passando.
- **Mutações:** com a renovação esticando a sessão provisória, 1 teste falhou; sem a exigência do `senhaAtual` nas contas normais, 1 teste falhou.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm openapi:exportar` passaram.

## O que mudou em relação ao plano

- Regra nova em "Senhas e contas": a troca com a senha provisória não pede a senha atual, e a sessão provisória dura 30 minutos.

## Pendências e dúvidas

- **Tela:** o ticket 20 do front (GabrielPittaBr/fhdod-satisfacao-web#34) só começa depois que este PR entrar na `develop`. Até lá, o front de hoje continua funcionando: ele manda a senha atual, que segue sendo conferida.
- **Sessão que acaba na tela de troca:** com 30 minutos sem trocar, a pessoa volta ao login e entra de novo com a mesma senha provisória.
