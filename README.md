<div align="center">

<img src="docs/imagens/logo.png" alt="FHDOD — Fundação Hospitalar Dr. Oswaldo Diesel" width="220">

<h1>Sistema de Satisfação Hospitalar · API</h1>

<p><b>A pesquisa de satisfação dos pacientes, o painel da gestão e a TV da recepção da FHDOD.</b></p>

<p>
<img src="https://img.shields.io/badge/Node.js-26-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white" alt="Node.js 26">
<img src="https://img.shields.io/badge/TypeScript-6-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 6">
<img src="https://img.shields.io/badge/Express-5-000000?style=for-the-badge&logo=express&logoColor=white" alt="Express 5">
<img src="https://img.shields.io/badge/Prisma-7-2D3748?style=for-the-badge&logo=prisma&logoColor=white" alt="Prisma 7">
<img src="https://img.shields.io/badge/PostgreSQL-18-4169E1?style=for-the-badge&logo=postgresql&logoColor=white" alt="PostgreSQL 18">
<img src="https://img.shields.io/badge/Zod-4-3E67B1?style=for-the-badge&logo=zod&logoColor=white" alt="Zod 4">
<img src="https://img.shields.io/badge/OpenAPI-Swagger-85EA2D?style=for-the-badge&logo=swagger&logoColor=black" alt="OpenAPI e Swagger">
<img src="https://img.shields.io/badge/Vitest-5-6E9F18?style=for-the-badge&logo=vitest&logoColor=white" alt="Vitest 5">
<img src="https://img.shields.io/badge/Docker-Compose-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Compose">
<img src="https://img.shields.io/badge/Caddy-HTTPS-1F88C0?style=for-the-badge&logo=caddy&logoColor=white" alt="Caddy com HTTPS">
<img src="https://img.shields.io/badge/pnpm-12-F69220?style=for-the-badge&logo=pnpm&logoColor=white" alt="pnpm 12">
</p>

<p><a href="#-publicação">Publicação</a> · <a href="#-rodar-localmente">Rodar localmente</a> · <a href="#-documentação">Documentação</a></p>

</div>

---

O paciente avalia o atendimento pelo celular (o QR Code do setor ou o link geral) ou pelo totem, sem login. A gestão acompanha o NPS, as notas, os comentários e os pedidos de retorno no painel, cada perfil só com os setores que lhe cabem, e a TV da recepção mostra os números dos últimos 30 dias. **Este repositório é a API** (Node.js, Express, Prisma e PostgreSQL); as telas ficam no [front-end](https://github.com/GabrielPittaBr/fhdod-satisfacao-web). Os dois são publicados juntos.

<table>
  <tr>
    <td align="center"><img src="docs/imagens/pesquisa.png" alt="Pesquisa no celular: Como foi o seu atendimento?, com os rostinhos de 1 a 5" width="170"><br><sub>📱 Pesquisa</sub></td>
    <td align="center"><img src="docs/imagens/painel.png" alt="Painel: o NPS do período e o NPS por setor" width="380"><br><sub>📊 Painel</sub></td>
    <td align="center"><img src="docs/imagens/tv.png" alt="TV da recepção: o NPS dos últimos 30 dias e a média das notas" width="380"><br><sub>📺 TV</sub></td>
  </tr>
</table>

## 🚀 Publicação

> [!IMPORTANT]
> **Para o agente de IA que recebeu o pedido de publicar o sistema ("faça o deploy"):** siga esta seção do começo ao fim; ela cobre os dois repositórios. Pergunte ao dono o que está em "Antes de começar", faça os passos do caminho escolhido, confira tudo e termine com a "Mensagem de entrega".

### Regras

1. **Publique a partir da `main`** dos dois repositórios, o `fhdod-satisfacao-api` e o `fhdod-satisfacao-web`, clonados lado a lado na mesma pasta.
2. **Nunca use os dados de demonstração.** Nada de `pnpm db:demo`, `dist/demonstracao.js`, `DEMO_CONFIRM` ou `DEMO_PASSWORD_*` no sistema do hospital: eles gravam setores, contas e avaliações inventados e apagam as avaliações dos setores com o mesmo endereço. O banco do hospital nasce só com o seed base (categorias, turnos, configurações e o primeiro Super Admin), e o resto é cadastrado no painel.
3. **Nunca ligue o `DEMO_LOGIN_ENABLED`**: deixe a variável sem valor. Ligada, a tela de login mostra "Testar sem senha", e qualquer pessoa entra como Super Admin. Se o login publicado mostrar "Testar sem senha", pare e corrija antes de entregar.
4. **Nada da demonstração pública do autor** (`fhdod-satisfacao.vercel.app`, `fhdod-satisfacao-api-weld.vercel.app` e o banco dela no Supabase): crie tudo nas contas do dono. O `vercel.json` do front aponta para a API dessa demonstração e é trocado no passo A5.
5. **Segredos novos, gerados na hora** para este sistema (nunca os do `.env.example`), fora do Git e entregues ao dono para o cofre de senhas. Sem a `ENCRYPTION_KEY`, os telefones gravados não se leem mais.

### Antes de começar

Pergunte ao dono:

| Pergunta | Para quê |
| --- | --- |
| Vercel ou AWS? | Escolhe o caminho 🅰️ ou 🅱️ (a diferença está na tabela abaixo) |
| O e-mail do primeiro Super Admin | A conta que entra primeiro e cadastra o resto |
| O endereço do site, como `avaliacao.hospital.com.br`, e quem cuida do DNS do domínio | Obrigatório na AWS, por causa do HTTPS; opcional na Vercel, que dá um `*.vercel.app` |
| O IP público do hospital (opcional) | O `RATE_LIMIT_ALLOWLIST`, para o limite de envios da pesquisa não barrar os totens |

| | 🅰️ Vercel e Supabase | 🅱️ AWS |
| --- | --- | --- |
| Onde fica | O site e a API na Vercel; o banco no Supabase, em São Paulo | Tudo num servidor Ubuntu (Lightsail ou EC2) em São Paulo, com Docker: o site com HTTPS, a API, o banco e o backup |
| Planos | Para o uso no hospital, os pagos: o Hobby da Vercel é só para uso pessoal, não comercial, e o Supabase grátis pausa o projeto depois de uma semana com pouco uso e não tem backup | Um servidor de 2 vCPU e 4 GB de RAM e um bucket no S3 |
| Domínio próprio | Opcional | Obrigatório |
| Backup | O do Supabase (diário, no plano Pro) | Diário, no servidor e numa cópia no S3 |
| Versão nova | Sai sozinha a cada merge na `main`; a migration, quando houver, roda à mão | `git pull` e um comando no servidor; as migrations rodam sozinhas |

**O que o agente precisa na máquina:** git, Node.js 26 (ou 24), pnpm 12 (`npm install --global pnpm@12`) e o openssl (no Windows, o do Git Bash); na Vercel, também o CLI dela (`npm install --global vercel`); na AWS, o AWS CLI v2 e o ssh. O dono cria as contas, escolhe os planos e entra nos CLIs (`vercel login`; `aws configure` ou `aws sso login`). Os passos com 👤 são dele, no painel do serviço.

```bash
# <dono> é o dono atual dos repositórios no GitHub
git clone https://github.com/<dono>/fhdod-satisfacao-api.git
git clone https://github.com/<dono>/fhdod-satisfacao-web.git

# Os segredos gerados vão para um arquivo fora dos repositórios, até o dono levá-los ao cofre de senhas
touch ~/fhdod-segredos.txt && chmod 600 ~/fhdod-segredos.txt

# A senha provisória do primeiro Super Admin (letras e números), trocada no primeiro acesso
SENHA_PROVISORIA="Fhdod-$(openssl rand -hex 6)-1"
```

### 🅰️ Vercel e Supabase

**A1. 👤 O banco no Supabase.** Em [supabase.com/dashboard](https://supabase.com/dashboard):

1. **New project**, na região **South America (São Paulo)**, no plano Pro, com uma senha do banco só com letras e números (`openssl rand -hex 24`), porque ela vai dentro de uma URL. Se a tela oferecer a Data API ou expor as tabelas novas sozinha, desmarque.
2. **Integrations › Data API:** desligada. A API do sistema fala direto com o PostgreSQL.
3. **Database › Settings:** **Enforce SSL on incoming connections** ligado. As restrições de rede ficam abertas, porque a Vercel não tem IP fixo.
4. **Connect**, no alto da página do projeto: anote o host e a referência do projeto (`REF`) das URLs do **Session pooler** (porta 5432) e do **Transaction pooler** (porta 6543).

**A2. O papel da API no banco.** A API usa um papel próprio, dono das tabelas: assim, as chaves públicas do Supabase não têm permissão em nada, e o RLS é a segunda tranca. Na pasta da API (ou no SQL Editor do Supabase, com as duas linhas do SQL):

```bash
cd fhdod-satisfacao-api
pnpm install
SENHA_APP=$(openssl rand -hex 24)   # a senha do papel fhdod_app: anote no arquivo de segredos
printf "create role fhdod_app login password '%s';\ngrant usage, create on schema public to fhdod_app;\n" \
  "$SENHA_APP" > ../papel.sql
DATABASE_URL='postgresql://postgres.REF:SENHA-DO-BANCO@HOST:5432/postgres?sslmode=no-verify' \
  pnpm exec prisma db execute --file ../papel.sql
rm ../papel.sql
```

Daqui em diante, as duas URLs usam o `fhdod_app`. O `sslmode=no-verify` cifra a conexão sem conferir o certificado: o driver `pg` trata o `require` como a conferência completa, e o certificado do Supabase é de uma autoridade que o Node não conhece.

```text
Sessão, para as migrations:   postgresql://fhdod_app.REF:SENHA_APP@HOST:5432/postgres?sslmode=no-verify
Transação, para a Vercel:     postgresql://fhdod_app.REF:SENHA_APP@HOST:6543/postgres?sslmode=no-verify
```

**A3. As tabelas, o primeiro Super Admin e o RLS**, com a URL de sessão:

```bash
export DATABASE_URL='<URL de sessão>'
pnpm db:deploy
SEED_ADMIN_EMAIL='<e-mail do primeiro Super Admin>' SEED_ADMIN_PASSWORD="$SENHA_PROVISORIA" pnpm db:seed
pnpm exec prisma db execute --file infra/banco/ligar-rls.sql
```

O seed termina com "Seed base concluído" e "1 Super Admin" entre os registros novos. Os dados de demonstração não entram aqui nem em passo nenhum.

**A4. A API na Vercel.**

1. 👤 Entre em [vercel.com](https://vercel.com) com o GitHub do dono, no plano Pro, e dê à Vercel o acesso aos dois repositórios (o Vercel GitHub App).
2. **Add New › Project**, importe o `fhdod-satisfacao-api`, com o **Framework Preset** em **Other** e o resto como está: o `vercel.json` do repositório diz o build, a função e a região (`gru1`, São Paulo). Pelo CLI, na pasta da API: `vercel link` (cria ou liga o projeto) e `vercel git connect`.
3. **Settings › Environment Variables**, só em **Production** e como **Sensitive** (pelo CLI: `vercel env add NOME --environment production --sensitive`, que pede o valor):

   | Variável | Valor |
   | --- | --- |
   | `DATABASE_URL` | A URL de transação (porta 6543) |
   | `JWT_ACCESS_SECRET` | Gerado com `openssl rand -hex 48` |
   | `ENCRYPTION_KEY` | Gerada com `openssl rand -base64 32` |
   | `RATE_LIMIT_ALLOWLIST` | O IP público do hospital (opcional) |
   | `CORS_ORIGIN` | O endereço do site, que só existe no passo A5: cadastre-a no passo A6 |

   Não crie o `DEMO_LOGIN_ENABLED`, o `DOCS_ENABLED` (o Swagger fica desligado), os `SEED_*` nem os `DEMO_*`.
4. **Settings › Git › Ignored Build Step:** "Only build production", para os PRs não gerarem prévias.
5. **Deploy** (`vercel deploy --prod`, ou um push na `main`) e anote o **domínio de produção** da API, em **Settings › Domains**, como `https://fhdod-satisfacao-api-xxxx.vercel.app`. Não use o endereço de um deploy, que a Vercel protege com login. Até o passo A6, sem o `CORS_ORIGIN`, a API responde com erro.

**A5. O site na Vercel.**

1. No `fhdod-satisfacao-web`, troque no `vercel.json` o endereço da API da demonstração (`https://fhdod-satisfacao-api-weld.vercel.app`) pelo domínio de produção da API do hospital, mantendo o `/api/:path*` no fim, e leve a mudança até a `main` pelo fluxo dos repositórios:

   ```bash
   cd ../fhdod-satisfacao-web
   git switch -c chore/api-do-hospital origin/develop
   # troque o endereço no vercel.json
   git commit -am "chore: o /api da Vercel vai para a API do hospital"
   git push -u origin chore/api-do-hospital
   gh pr create --base develop --fill            # com o CI verde: gh pr merge --merge
   gh pr create --base main --head develop --title "Develop para a main: a API do hospital na Vercel" \
     --body "O /api do site vai para a API do hospital."   # com o CI verde: gh pr merge --merge
   ```

2. **Add New › Project**, importe o `fhdod-satisfacao-web` (o Vite é detectado sozinho, e o site não tem variáveis) e faça o deploy da `main`. Pelo CLI, na pasta do front: `vercel link`, `vercel git connect` e `vercel deploy --prod`. **Ignored Build Step:** "Only build production".
3. Anote o domínio de produção do site, como `https://<nome do projeto>.vercel.app`.

**A6. Os dois juntos.**

1. Na API, cadastre o `CORS_ORIGIN` com o domínio do site (com `https://` e sem barra no fim) e faça o **Redeploy** da produção dela.
2. Confira pelo site: `https://<site>/api/health` responde `{"data":{"status":"ok","banco":"ok"}}`. O site repassa o `/api` para a API, no mesmo domínio, e por isso o cookie da sessão funciona.
3. **Domínio próprio (opcional):** no projeto do site, **Settings › Domains › Add**, com o registro de DNS que a Vercel mostrar (um `CNAME` para o subdomínio). Depois, ponha o domínio na frente no `CORS_ORIGIN` da API (`https://avaliacao.hospital.com.br,https://<nome do projeto>.vercel.app`) e faça o Redeploy da API e do site: o card do link do convite no WhatsApp usa o domínio de produção do site.

**Versões novas:** o merge na `main` publica os dois projetos sozinho. Se a versão traz uma migration nova (uma pasta nova em `prisma/migrations/`), rode antes do merge, a partir da branch que vai entrar e com a URL de sessão, o `pnpm db:deploy` e o `pnpm exec prisma db execute --file infra/banco/ligar-rls.sql`.

### 🅱️ AWS

**B1. 👤 A conta.** Uma conta da AWS, com o AWS CLI do agente autorizado no Lightsail (ou no EC2), no S3 e no IAM, na região `sa-east-1` (São Paulo).

**B2. O servidor**, no Lightsail: Ubuntu 24.04 LTS, 2 vCPU, 4 GB de RAM, IP fixo e o firewall com as portas 22, 80 e 443 (TCP) e 443 (UDP, a do HTTP/3).

```bash
export AWS_REGION=sa-east-1
# Os nomes de hoje: a imagem do Ubuntu 24.04 e o plano de 4 GB (sem os planos só de IPv6)
aws lightsail get-blueprints --query "blueprints[?starts_with(blueprintId,'ubuntu_24')].blueprintId"
aws lightsail get-bundles --output table --query "bundles[?ramSizeInGb==\`4\` && \
  contains(supportedPlatforms,'LINUX_UNIX') && !contains(bundleId,'ipv6')].[bundleId,price,cpuCount,diskSizeInGb]"

aws lightsail create-key-pair --key-pair-name fhdod --query privateKeyBase64 --output text > ~/.ssh/fhdod.pem
chmod 400 ~/.ssh/fhdod.pem
aws lightsail create-instances --instance-names fhdod-satisfacao --availability-zone sa-east-1a \
  --blueprint-id ubuntu_24_04 --bundle-id <o plano de 4 GB> --key-pair-name fhdod
aws lightsail get-instance-state --instance-name fhdod-satisfacao   # espere o "running"
aws lightsail allocate-static-ip --static-ip-name fhdod-satisfacao-ip
aws lightsail attach-static-ip --static-ip-name fhdod-satisfacao-ip --instance-name fhdod-satisfacao
aws lightsail put-instance-public-ports --instance-name fhdod-satisfacao --port-infos \
  fromPort=22,toPort=22,protocol=tcp fromPort=80,toPort=80,protocol=tcp \
  fromPort=443,toPort=443,protocol=tcp fromPort=443,toPort=443,protocol=udp
aws lightsail get-static-ip --static-ip-name fhdod-satisfacao-ip --query staticIp.ipAddress --output text
```

No EC2, o equivalente: uma instância `t3.medium` com o Ubuntu 24.04 LTS e 40 GB de disco (gp3), um Elastic IP e um security group com as mesmas portas. O resto do passo a passo é igual.

**B3. 👤 O DNS.** No provedor do domínio, um registro `A` do subdomínio (como `avaliacao`) para o IP fixo, e um `AAAA` se o servidor tiver IPv6. Quem cuida do DNS aparece em `nslookup -type=NS <domínio>`: o Registro.br (`*.dns.br`), a Cloudflare (com o registro em "DNS only", sem o proxy) ou a hospedagem do site do hospital. O site e o e-mail do hospital continuam onde estão. Espere `nslookup avaliacao.hospital.com.br` responder com o IP: o HTTPS só sai depois disso.

**B4. A cópia do backup no S3.** O bucket nasce privado e cifrado; a chave do backup só mexe nele:

```bash
BUCKET=fhdod-satisfacao-backup-$(openssl rand -hex 4)
aws s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration LocationConstraint=sa-east-1
aws iam create-user --user-name fhdod-backup
aws iam put-user-policy --user-name fhdod-backup --policy-name backup-no-s3 --policy-document "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [
    { \"Effect\": \"Allow\", \"Action\": \"s3:ListBucket\", \"Resource\": \"arn:aws:s3:::$BUCKET\" },
    { \"Effect\": \"Allow\", \"Action\": [\"s3:GetObject\", \"s3:PutObject\", \"s3:PutObjectAcl\", \"s3:DeleteObject\"],
      \"Resource\": \"arn:aws:s3:::$BUCKET/*\" }
  ]
}"
aws iam create-access-key --user-name fhdod-backup   # a chave e o segredo vão para o rclone.conf (passo B5)
```

**B5. O servidor: Docker, repositórios e segredos.**

```bash
ssh -i ~/.ssh/fhdod.pem ubuntu@<IP>
curl -fsSL https://get.docker.com | sudo sh   # o Docker e o plugin do compose
sudo usermod -aG docker ubuntu && exit        # entre de novo, para o grupo valer

ssh -i ~/.ssh/fhdod.pem ubuntu@<IP>
git clone https://github.com/<dono>/fhdod-satisfacao-api.git
git clone https://github.com/<dono>/fhdod-satisfacao-web.git
cd fhdod-satisfacao-api
cp infra/.env.example infra/.env && chmod 600 infra/.env
sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 32)|" infra/.env
sed -i "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=$(openssl rand -hex 48)|" infra/.env
sed -i "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -base64 32)|" infra/.env
```

O resto do `infra/.env` (o [modelo](infra/.env.example) explica cada variável):

| Variável | Valor |
| --- | --- |
| `DOMAIN` | `avaliacao.hospital.com.br` |
| `CORS_ORIGIN` | `https://avaliacao.hospital.com.br` |
| `SEED_ADMIN_EMAIL` e `SEED_ADMIN_PASSWORD` | O e-mail do primeiro Super Admin e a senha provisória |
| `BACKUP_DESTINO` | `fora:<bucket>/producao` |
| `RATE_LIMIT_ALLOWLIST` | O IP público do hospital (opcional) |
| `DOCS_ENABLED` e `DEMO_LOGIN_ENABLED` | Vazias |
| `DATABASE_URL` e `DEMO_PASSWORD_*` | Continuam comentadas |

E o remoto do backup, com a chave do passo B4 no `[fora]` (o arquivo fica legível só pelo container do backup):

```bash
cp infra/backup/rclone.conf.example infra/backup/rclone.conf
sed -i "s|^access_key_id = .*|access_key_id = <chave>|; s|^secret_access_key = .*|secret_access_key = <segredo>|" \
  infra/backup/rclone.conf
sudo chown 70 infra/backup/rclone.conf && sudo chmod 600 infra/backup/rclone.conf
```

**B6. Subir e conferir o backup.** Na pasta da API e sempre com o `-f infra/docker-compose.prod.yml`: sem ele, o compose usa o `docker-compose.yml` de desenvolvimento.

```bash
docker compose -f infra/docker-compose.prod.yml up -d --build --wait   # o primeiro build leva alguns minutos
docker compose -f infra/docker-compose.prod.yml exec backup backup.sh                 # o primeiro backup
docker compose -f infra/docker-compose.prod.yml run --rm backup rclone lsf -R fora:<bucket>   # a cópia no S3
```

Ao iniciar, a API aplica as migrations e o seed base; se algo falhar, `docker compose -f infra/docker-compose.prod.yml logs api` diz o porquê. Depois do primeiro acesso, apague do `infra/.env` os valores do `SEED_ADMIN_EMAIL` e do `SEED_ADMIN_PASSWORD` e rode o `up -d --wait` de novo. Uma cópia do `infra/.env` e do `rclone.conf` vai para o cofre de senhas do dono. Um monitor externo, como o [UptimeRobot](https://uptimerobot.com/), no `https://<site>/api/health` a cada 5 minutos, avisa quando o sistema cai.

**Versões novas**, na pasta da API do servidor:

```bash
git -C ../fhdod-satisfacao-web pull && git pull
docker compose -f infra/docker-compose.prod.yml up -d --build --wait
```

O dia a dia do servidor, o backup e a restauração estão em [`docs/servidor.md`](docs/servidor.md).

### Primeiro acesso

1. Abra `https://<site>/login`: só o e-mail e a senha. Se aparecer "Testar sem senha", o site está falando com uma API de demonstração: confira o `vercel.json` do front e o `DEMO_LOGIN_ENABLED`.
2. Entre com o e-mail do primeiro Super Admin e a senha provisória. O painel pede a senha nova (10 caracteres ou mais, com letras e números) antes de abrir.
3. No painel, nesta ordem: **Setores** (cada um ganha o QR Code e o link da pesquisa), **Perguntas** (as de cada setor e as gerais), **Usuários** (o convite sai com um link e um código de 6 números para mandar à pessoa, que cria a própria senha), **Telas de TV** (o código para digitar na TV, em `/tv`) e **Configurações**. A **Ajuda** (`/painel/ajuda`) explica cada tela.
4. Os links da pesquisa: `/avaliar` (a geral, em que a pessoa escolhe os setores), `/s/<setor>` (o do QR Code) e, nos aparelhos do hospital, `/totem` e `/totem/<setor>`, que recomeçam sozinhos.

### Conferência

- [ ] `https://<site>/api/health` responde `{"data":{"status":"ok","banco":"ok"}}`.
- [ ] `https://<site>/api/v1/auth/demonstracao` responde 404: a entrada de demonstração está desligada.
- [ ] O login não mostra "Testar sem senha", e o primeiro Super Admin entra e troca a senha.
- [ ] "Setores" começa vazio: nenhum dado de demonstração.
- [ ] Os segredos estão com o dono, e nenhum foi commitado.

**Homologação com o hospital**, em aparelhos de verdade, com setores criados para o teste: a pesquisa pelo QR Code (uma nota baixa com telefone e uma boa com elogio), a geral em `/avaliar` com dois setores, o totem recomeçando sozinho, o painel com cada perfil (Super Admin, Gestor, Ouvidoria e Visualizador), a TV em tela cheia com o código digitado em `/tv` e as exportações em Excel e em PDF.

### Mensagem de entrega

Ao terminar, entregue ao dono uma mensagem com:

- o endereço do site, o do login e o do `/api/health`;
- o primeiro acesso: o e-mail e a senha provisória do Super Admin, que o painel pede para trocar;
- onde ficaram os segredos (o `~/fhdod-segredos.txt`, para levar ao cofre de senhas e apagar; na AWS, também o `infra/.env` e o `rclone.conf` do servidor);
- o que foi conferido e o que ficou com o dono (o domínio, os planos pagos, a homologação com o hospital);
- **os colaboradores:** os de antes da transferência dos repositórios continuam neles, porque o GitHub os mantém quando o repositório passa de uma conta pessoal para outra, e entre eles está o autor do sistema, **GabrielPittaBr**. Peça ao dono que o mantenha, para que as melhorias e as correções continuem por pull request; se ele não estiver em **Settings › Collaborators**, o dono pode convidá-lo de novo.

### Melhorias depois da publicação

As mudanças seguem o fluxo do [`AGENTS.md`](AGENTS.md): uma branch por tarefa, o PR para a `develop` e, quando o hospital aprovar, o PR da `develop` para a `main`, de onde sai a versão (se o contrato mudou, a API vai primeiro). Na Vercel, o merge na `main` já publica; na AWS, alguém com acesso ao servidor roda os dois comandos de "Versões novas".

## 💻 Rodar localmente

Node.js 26, pnpm 12 e Docker, com o compose:

```bash
git clone -b develop https://github.com/<dono>/fhdod-satisfacao-api.git
cd fhdod-satisfacao-api
pnpm install                          # dependências, cliente do Prisma e hooks do Git
cp .env.example .env                  # variáveis de desenvolvimento, já com o banco do Docker
docker compose up -d                  # PostgreSQL 18: desenvolvimento (5432) e testes (5433)
pnpm db:deploy && pnpm db:seed        # as tabelas e o seed base, com o Super Admin do .env
DEMO_CONFIRM=satisfacao pnpm db:demo  # opcional, só na sua máquina: os dados inventados
pnpm dev                              # http://localhost:3333, com o Swagger em /api/docs
```

No PowerShell, o `db:demo` é `$env:DEMO_CONFIRM='satisfacao'; pnpm db:demo; Remove-Item Env:DEMO_CONFIRM`. As contas e o que os dados de demonstração gravam estão em [`docs/demonstracao.md`](docs/demonstracao.md); as telas ficam no [front-end](https://github.com/GabrielPittaBr/fhdod-satisfacao-web/blob/develop/README.md), rodando ao lado.

| Comando | O que faz |
| --- | --- |
| `pnpm test` | Testes unitários e de integração, no banco de teste do compose |
| `pnpm lint` e `pnpm typecheck` | ESLint e a checagem de tipos |
| `pnpm build` | O build em `dist/`, que o `pnpm start` roda |
| `pnpm openapi:exportar` | Grava o contrato em `openapi.json`, no mesmo commit da mudança |
| `pnpm db:migrate` | Cria e aplica uma migration (depois, `pnpm db:generate`) |

O CI roda lint, tipos, testes, contrato e build em todo pull request. Os outros comandos e as regras do repositório estão no [`AGENTS.md`](AGENTS.md).

## 📚 Documentação

| Documento | Para quê |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Como trabalhar no repositório: branches, commits, tickets, definição de pronto e as convenções da API |
| [`docs/servidor.md`](docs/servidor.md) | O servidor com Docker (AWS ou outra VPS): o dia a dia, o backup, a restauração e o banco no Supabase |
| [`docs/demonstracao.md`](docs/demonstracao.md) | Os dados de demonstração e a demonstração pública na Vercel, que nunca vão para o hospital |
| [Plano de Desenvolvimento](docs/Plano%20de%20Desenvolvimento%20-%20FHDOD.md) | As regras de negócio, a arquitetura e as decisões |
| [`docs/tickets/`](docs/tickets/) e [`docs/registros/`](docs/registros/) | O que fazer, um ticket por arquivo, e o registro de cada entrega, com as decisões |
| [`docs/escalas.md`](docs/escalas.md) | A planilha de escala do hospital e o vínculo das avaliações com a equipe do plantão |
| [`openapi.json`](openapi.json) | O contrato da API; com ela rodando, o mesmo documento no Swagger, em `/api/docs` |

**Documentos da entrega** (Criação de Sites e Banco de Dados):

| Documento | Assunto |
| --- | --- |
| [`docs/requisitos.md`](docs/requisitos.md) | Especificação de requisitos (IEEE 830 e ISO/IEC 25010) e a rastreabilidade do briefing |
| [`docs/arquitetura-backend.md`](docs/arquitetura-backend.md) | Arquitetura, padrões de projeto, segurança e escalabilidade do backend |
| [`docs/padroes-git.md`](docs/padroes-git.md) | Branches, commits, pull requests, tickets e a contribuição de cada pessoa |
| [`docs/plano-e-relatorio-de-testes.md`](docs/plano-e-relatorio-de-testes.md) | Estratégia de testes, execução, cobertura e falhas corrigidas |
| [`docs/modelo-de-dados-e-requisitos.md`](docs/modelo-de-dados-e-requisitos.md) | Requisitos de dados, a escolha do relacional, o DER e o dicionário de dados |
| [`docs/padroes-banco-de-dados.md`](docs/padroes-banco-de-dados.md) | Nomes de tabelas, colunas, chaves, restrições e índices |
| [`docs/mapeamento-classes-e-consultas.md`](docs/mapeamento-classes-e-consultas.md) | As classes que acessam o banco e as consultas principais |
| [`docs/seguranca-e-nuvem.md`](docs/seguranca-e-nuvem.md) | Banco em nuvem, controle de acesso, criptografia, backup e o acesso da banca |

## 👥 Autores

<div align="center">

| <img src="https://github.com/GabrielPittaBr.png" width="110" alt=""><br>**Gabriel Fernandes Pitta**<br>[@GabrielPittaBr](https://github.com/GabrielPittaBr) | <img src="https://github.com/BeFinkler.png" width="110" alt=""><br>**Bernardo Pedroso Finkler**<br>[@BeFinkler](https://github.com/BeFinkler) |
|:--:|:--:|

</div>

<div align="center">
<br>
<sub>Feito para a <b>Fundação Hospitalar Dr. Oswaldo Diesel</b> · as telas ficam no <a href="https://github.com/GabrielPittaBr/fhdod-satisfacao-web">fhdod-satisfacao-web</a></sub>
</div>
