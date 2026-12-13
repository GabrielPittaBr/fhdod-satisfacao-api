# Dados de demonstração e demonstração pública

> [!CAUTION]
> **Nada daqui vai para o sistema do hospital.** Os dados de demonstração são inventados, as senhas das contas locais são públicas (estão neste arquivo) e a entrada sem senha deixa qualquer pessoa entrar como Super Admin. A publicação do hospital está no [README](../README.md), em "Publicação", e não usa nada disto.

## Dados de demonstração (`pnpm db:demo`)

Para desenvolver e apresentar o sistema na sua máquina. O comando grava os 6 setores (a Maternidade desativada) com as perguntas de cada um, uma conta de cada perfil, duas telas de TV, cerca de quatro meses de avaliações até hoje, com comentários, pedidos de retorno (na fila, em atendimento e encerrados) e algumas avaliações interrompidas antes da nota de 0 a 10, e uma escala semanal confirmada da Internação e do Pronto Atendimento, com as avaliações ligadas à equipe do plantão. **Tudo é inventado**, os nomes e os registros dos profissionais também.

Ele precisa do seed base antes e só roda com o nome do banco em `DEMO_CONFIRM`, na linha do comando (no `.env` não vale):

```bash
DEMO_CONFIRM=satisfacao pnpm db:demo
```

| Conta | Perfil | Senha na sua máquina |
| --- | --- | --- |
| `admin@fhdod.example` | Super Admin | `admin-demo-2026` |
| `marta@fhdod.example` | Gestor do Pronto Atendimento e da Internação | `gestor-demo-2026` |
| `renata@fhdod.example` | Ouvidoria | `ouvidoria-demo-2026` |
| `diego@fhdod.example` | Visualizador do Raio-X | `leitura-demo-2026` |
| `luana@fhdod.example` | Gestor do Laboratório, no primeiro acesso (troca a senha ao entrar) | `provisoria-2026` |

A TV abre em <http://localhost:5173/tv#demo-recepcao-fhdod> (o endereço do front é o primeiro do `CORS_ORIGIN`). A outra tela, `demo-corredor-desativada`, está desativada e não abre.

- **Rodar de novo** substitui os dados de demonstração, sem duplicar nada: os setores, as contas e as telas voltam ao que eram, com os mesmos IDs, e as perguntas e as avaliações desses setores são geradas outra vez até hoje. As contas voltam com as senhas de demonstração, e as sessões abertas delas caem. A escala de demonstração sai e volta do zero. As sugestões do comentário voltam às da demonstração, e as configurações que mudam pelo painel, ao padrão. Outros setores, contas, telas e escalas, as categorias, os turnos e as outras configurações ficam como estão.
- **As avaliações** saem com uma semente fixa por dia: no mesmo dia, o comando grava sempre as mesmas. A classificação usa a regra da API, com os limites de nota padrão, que cada avaliação guarda.
- **Num servidor de teste** (nunca o do hospital), com `NODE_ENV=production`, as senhas do repositório não valem: o comando exige as cinco variáveis `DEMO_PASSWORD_*`, uma por conta, e não as mostra no fim. Na imagem Docker, o comando é `node dist/demonstracao.js`.
- **Nunca no hospital.** Os setores de demonstração são achados pelo endereço (`pronto-atendimento`, `internacao`...): num banco com setores de mesmo endereço, as avaliações deles seriam apagadas.

O código fica em [`prisma/demonstracao.ts`](../prisma/demonstracao.ts) e [`prisma/seeds/demonstracao/`](../prisma/seeds/demonstracao/).

## Demonstração pública na Vercel

Para quem quer conhecer o sistema sem instalar nada (a banca, os colegas, o professor), com os dados de demonstração e a entrada sem senha. É do autor e fica fora do hospital:

| | Endereço |
| --- | --- |
| Site | https://fhdod-satisfacao.vercel.app |
| API e Swagger | https://fhdod-satisfacao-api-weld.vercel.app/api/docs |
| TV de demonstração | https://fhdod-satisfacao.vercel.app/tv#demo-recepcao-fhdod |

No login, **"Testar sem senha"** tem um botão por perfil (Super Admin, Gestor, Ouvidoria e Visualizador), que entra na conta de demonstração daquele perfil sem pedir a senha (`POST /api/v1/auth/demonstracao`). Isso só existe com `DEMO_LOGIN_ENABLED=true`: ligada, as contas de demonstração não mudam (409), sair encerra só a sessão de quem saiu e a auditoria não grava o IP. Desligada, as rotas respondem 404 e o login não mostra nada.

Como está montada:

- **API:** um projeto na Vercel ligado a este repositório. O `vercel.json` gera o bundle (`tsup.vercel.config.ts`) e manda tudo para a função `api/index.js`, na região `gru1` (São Paulo). Variáveis de produção: `DATABASE_URL` (o pooler de transação do Supabase, porta 6543, com `sslmode=no-verify`), `JWT_ACCESS_SECRET`, `ENCRYPTION_KEY`, `CORS_ORIGIN`, `DOCS_ENABLED=true` e `DEMO_LOGIN_ENABLED=true`.
- **Front:** um projeto na Vercel ligado ao repositório do front, com o `/api` repassado para a API pelo `vercel.json` de lá.
- **Banco:** um projeto no Supabase, em `sa-east-1`, com o papel `fhdod_app` dono das tabelas e o RLS ligado em todas, sem política.
- **Deploys:** os dois projetos só constroem a produção; as prévias dos PRs são ignoradas.

Para voltar os dados ao começo (os visitantes mudam setores, perguntas, telas e as configurações), rode os dados de demonstração contra o Supabase, com a URL do pooler de sessão (porta 5432) e a mesma `ENCRYPTION_KEY` da Vercel. As senhas podem ser aleatórias e esquecidas: a entrada da demonstração não usa senha.

```bash
DEMO_CONFIRM=postgres NODE_ENV=production DATABASE_URL=<sessão> ENCRYPTION_KEY=<a da Vercel> \
  CORS_ORIGIN=https://fhdod-satisfacao.vercel.app JWT_ACCESS_SECRET=<qualquer, com 32 caracteres ou mais> \
  DEMO_PASSWORD_SUPER_ADMIN=<aleatória> DEMO_PASSWORD_GESTOR=<aleatória> DEMO_PASSWORD_OUVIDORIA=<aleatória> \
  DEMO_PASSWORD_VISUALIZADOR=<aleatória> DEMO_PASSWORD_PRIMEIRO_ACESSO=<aleatória> pnpm db:demo
```

Uma migration nova entra pelo `pnpm db:deploy` com a mesma URL de sessão, seguida do [`infra/banco/ligar-rls.sql`](../infra/banco/ligar-rls.sql), como no passo A3 do README.
