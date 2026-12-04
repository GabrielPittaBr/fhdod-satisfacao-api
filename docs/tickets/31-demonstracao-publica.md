# 31 — Demonstração pública na Vercel, com entrada sem senha por perfil

**Issue:** [#65](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/65). O número não é o do ticket porque os números de 31 a 64 já eram issues ou pull requests.

**O que construir:** Uma demonstração do sistema que qualquer pessoa testa só pelo link, sem saber senha nenhuma: no login, um botão por perfil (Super Admin, Gestor, Ouvidoria e Visualizador) entra na conta de demonstração daquele perfil. A API fica na Vercel e o banco, no Supabase, como o BeFinkler já tinha feito num fork; agora o deploy sai do repositório do projeto.

A entrada sem senha só existe com a variável `DEMO_LOGIN_ENABLED=true`. Sem ela, como no servidor do hospital, as rotas respondem 404 e nada muda.

**Bloqueado por:** 12 — Dados de demonstração para a apresentação; 29 — Troca da senha provisória sem digitá-la de novo

**Status:** done

**Critérios de aceite:**

- [x] `GET /auth/demonstracao` lista as contas de demonstração, uma por perfil, com o nome e os setores; `POST /auth/demonstracao` entra na do perfil escolhido, sem a senha, com o mesmo token, o mesmo cookie e a mesma linha `login` na auditoria do login.
- [x] Sem `DEMO_LOGIN_ENABLED=true`, as duas rotas respondem 404, e as contas de demonstração são contas como as outras.
- [x] Com a entrada ligada, ninguém edita, muda os setores, desativa, redefine a senha ou troca a senha das contas de demonstração (409, com a mensagem para quem está na tela): o botão de cada perfil entra sempre na mesma conta.
- [x] Com a entrada ligada, sair encerra só a sessão de quem saiu: a mesma conta está aberta para todos que testam o perfil.
- [x] Com a entrada ligada, a auditoria não grava o IP: o Registro de ações do Super Admin de demonstração fica aberto a qualquer visitante.
- [x] Limite de 100 entradas a cada 15 minutos por IP, com o 429 padrão.
- [x] Rotas documentadas no Swagger e `openapi.json` regenerado; testes em `tests/integration/entrada-de-demonstracao.test.ts`.
- [x] API publicada na Vercel (função única, região `gru1`) a partir do repositório, com o banco no Supabase (São Paulo), migrations, seed base e dados de demonstração carregados.
