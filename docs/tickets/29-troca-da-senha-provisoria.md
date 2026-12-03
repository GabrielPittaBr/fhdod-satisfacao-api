# 29 — Troca da senha provisória sem digitá-la de novo

**Issue:** [#54](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/54). O número não é o do ticket porque os números de 29 a 53 já eram issues ou pull requests.

**O que construir:** No primeiro acesso, e depois de "Redefinir senha", a pessoa entra com a senha provisória e cai na tela "Crie a sua senha", que pede a senha provisória de novo. Ela acabou de digitar essa senha no login: pedir outra vez só atrasa e confunde.

Este ticket faz a API aceitar a troca sem a senha atual quando a conta ainda está com a senha provisória (`trocarSenha: true`). Fora do primeiro acesso, nada muda: a troca pelo menu "Trocar senha" continua pedindo a senha atual, para quem achar um painel aberto não conseguir trocar a senha de outra pessoa. A tela fica no ticket 20 do front (GabrielPittaBr/fhdod-satisfacao-web#34).

Para a troca sem a senha atual valer só logo depois do login, a sessão aberta com a senha provisória passa a durar pouco. Hoje ela dura 7 dias, como qualquer sessão: um navegador esquecido na tela de troca deixaria, por dias, qualquer pessoa criar a senha da conta.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** in-progress

**Critérios de aceite:**

- [ ] `PATCH /auth/senha`: com `trocarSenha: true`, o `senhaAtual` é opcional; se vier, é conferido como hoje. Com `trocarSenha: false`, continua obrigatório.
- [ ] A nova senha não pode ser igual à provisória: a API confere a nova senha contra o hash atual e devolve 400 em `novaSenha` ("A nova senha precisa ser diferente da provisória."). O front não tem mais a provisória para comparar.
- [ ] O refresh emitido no login de uma conta com `trocarSenha: true` vale 30 minutos, e não os dias do `REFRESH_TOKEN_TTL_DAYS`. A renovação não estica esse prazo. Depois da troca, a sessão nova é a normal, como hoje.
- [ ] A troca continua revogando as outras sessões e indo para a auditoria (`troca_de_senha`), agora com `dados` dizendo se veio sem a senha atual.
- [ ] A documentação da rota (Swagger) diz quando `senhaAtual` pode faltar.
- [ ] O plano, em "Senhas e contas", registra a regra.
- [ ] Testes de integração: troca sem `senhaAtual` no primeiro acesso; recusa sem `senhaAtual` numa conta que já trocou a provisória; recusa da nova senha igual à provisória; `senhaAtual` errada continua dando 400; o refresh de 30 minutos da sessão provisória, que a renovação não estica.
- [ ] `openapi.json` regenerado e registro da entrega.
