# Demonstração pública na Vercel, com entrada sem senha por perfil

04/12/2026 · Agente (Claude Code) · [Ticket 31](../tickets/31-demonstracao-publica.md)

> A parte do front fica no ticket 24 de lá (GabrielPittaBr/fhdod-satisfacao-web#49). A demonstração está em https://fhdod-satisfacao.vercel.app, com a API em https://fhdod-satisfacao-api-weld.vercel.app (Swagger em `/api/docs`).

## O que foi feito

- **Entrada de demonstração** (`src/modules/auth/`): `GET /auth/demonstracao` lista as contas de `CONTAS_DE_DEMONSTRACAO` (`src/shared/constants/demonstracao.ts`, uma por perfil, as mesmas do `pnpm db:demo`) que existem, estão ativas, têm o perfil do botão e não estão com a senha provisória; `POST /auth/demonstracao` entra na conta do perfil pelo mesmo `abrirSessao` do login (o refresh no cookie, o último login e a linha `login`). As duas rotas existem sempre, para o contrato ser um só, e respondem 404 sem o `DEMO_LOGIN_ENABLED`.
- **Contas protegidas** (`src/shared/security/demonstracao.ts`): com a entrada ligada, o `protegerContaDeDemonstracao` responde 409 na edição, nos setores, na situação e na senha redefinida (`usuarios.service.ts`) e na troca da própria senha (`auth.service.ts`).
- **Sair:** com a entrada ligada, a conta de demonstração revoga só o refresh do cookie (`authRepository.revogarSessao`), e não todos.
- **Auditoria sem o IP:** com a entrada ligada, o `ipDaRequisicao` devolve `null`. O limite de tentativas lê o `req.ip` direto e continua por IP.
- **Limite:** `criarLimiteDaDemonstracao`, 100 entradas a cada 15 minutos por IP.
- **Variável nova:** `DEMO_LOGIN_ENABLED` no `env.ts`, nos dois `.env.example` e no compose de produção.
- **Deploy na Vercel:** `api/index.js` (a função), `src/vercel.ts` (o app sem o `listen`), `tsup.vercel.config.ts` (o bundle, com o pdfmake dentro) e `vercel.json` (build, região `gru1`, tudo para a função), trazidos do fork do BeFinkler. O `exportacao.pdf.ts` lê a Roboto ao lado do bundle quando roda na Vercel. O `engines` aceita o Node 24, o mais novo da Vercel, além do 26.
- **Banco no Supabase:** projeto `fhdod-satisfacao` em `sa-east-1`, criado pelo conector do Supabase; um papel próprio, `fhdod_app`, dono das tabelas; migrations pelo `prisma migrate deploy`, seed base e `pnpm db:demo` com senhas aleatórias que ninguém guardou (a entrada não usa senha); RLS ligado em todas as tabelas, sem política.
- **Testes:** `tests/integration/entrada-de-demonstracao.test.ts` (18 testes), e o `env.test.ts` com a variável nova.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| A entrada é uma rota da API, e não o front com as senhas do repositório | O front não guarda senha nenhuma, e a entrada continua funcionando mesmo se alguém mudar a senha de uma conta. As senhas da demonstração são aleatórias e ninguém as conhece: só o botão entra |
| As rotas existem sempre e respondem 404 desligadas | O contrato é um só (o `tests/contrato.test.ts` confere as rotas do app), e o front descobre pela API se mostra os botões. No servidor do hospital, nada aparece |
| As contas de demonstração não mudam com a entrada ligada | O Super Admin de demonstração é de qualquer visitante. Se um desativasse o Gestor ou trocasse o perfil dele, o botão quebraria para todos os outros |
| Sair encerra só a sessão de quem saiu | Todos que testam um perfil usam a mesma conta. O logout de sempre (revogar tudo) derrubaria quem está testando ao mesmo tempo |
| A auditoria não grava o IP na demonstração | O Registro de ações mostra o IP ao Super Admin, e qualquer visitante entra como Super Admin: veria o IP dos outros, que é dado pessoal (LGPD) |
| 100 entradas por IP em 15 minutos | Segura um robô sem barrar uma turma testando junta atrás do IP da escola. Conferido na Vercel: a API recebe o IP de quem acessa, também pelo repasse do front |
| A conta no primeiro acesso (Luana) fica fora dos botões | A troca de senha que ela pede só aconteceria uma vez. O Super Admin de demonstração pode redefinir a senha dela para testar o primeiro acesso |
| API e front na Vercel, com o `/api` repassado pelo front | O cookie do refresh é `SameSite=Strict` e só vale no mesmo site: o front repassa o `/api` para a API, como o Caddy faz no servidor |
| Banco pelo pooler de transação (6543) na função, e o de sessão (5432) nas migrations | Cada requisição da função abre e devolve conexões; o pooler de transação aguenta muitas funções ao mesmo tempo. A conexão direta do Supabase é só IPv6, que a Vercel não alcança |
| Papel `fhdod_app`, dono das tabelas, com RLS ligado e sem política | A Data API do Supabase (a chave pública `anon`) não lê nem grava nada: o `anon` não tem permissão nas tabelas do `fhdod_app`, e o RLS é a segunda tranca. O dono passa pelo RLS, então a API funciona igual |
| Deploy de produção só com o `vercel.json` e fora das prévias | O projeto da Vercel ignora as prévias dos PRs e os commits sem o `vercel.json` (`commandForIgnoringBuildStep`): o CI do GitHub continua sendo o único que roda nos PRs, e um merge antigo na `main` não derruba a demonstração |

## Ferramentas e skills usadas

- Claude Code, com os conectores da Vercel (projetos, variáveis, deploys) e do Supabase (projeto, papel, avisos de segurança), o navegador do app para testar o site publicado e o fork do BeFinkler como referência do deploy.

## O que mudou em relação ao plano

- O plano não previa uma entrada sem senha. Ela só existe com o `DEMO_LOGIN_ENABLED`, desligado em homologação e produção, e entrou na tabela de rotas e nos requisitos (RF-AUT-06).
- O ticket 20 (homologação) previa a VPS com o Caddy. A demonstração pública na Vercel não o substitui: é outro ambiente, para quem quiser testar sem o hospital.

## Pendências e dúvidas

- Os visitantes mudam os dados da demonstração (setores, perguntas, telas de TV). Para voltar ao começo, rode o `pnpm db:demo` contra o Supabase (README, em "Demonstração pública na Vercel"). Um reinício automático, todo dia, ficou de fora.
- O projeto da Vercel tem a `main` como branch de produção. Enquanto este PR não chegar à `main`, o deploy de produção é feito pelo conector, a partir da branch.
