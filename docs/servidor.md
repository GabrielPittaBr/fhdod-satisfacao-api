# O servidor com Docker: dia a dia, backup e restauração

O sistema inteiro num servidor Linux (a AWS, no caminho 🅱️ do [README](../README.md), em "Publicação", ou outra VPS), com os dois repositórios lado a lado e o [`infra/docker-compose.prod.yml`](../infra/docker-compose.prod.yml). A publicação está no README; aqui fica o que vem depois.

| Serviço | O que faz |
| --- | --- |
| `caddy` | Serve o front com HTTPS, emitido e renovado sozinho, e repassa `/api` para a API. A imagem sai do repositório do front, ao lado |
| `api` | Aplica as migrations pendentes e o seed base ao iniciar e só então sobe. O Caddy espera o `/api/health` responder |
| `postgres` | PostgreSQL 18 com os dados num volume, sem nenhuma porta aberta para fora |
| `backup` | `pg_dump` diário às 3h (Brasília), com 7 cópias diárias, 4 semanais e uma cópia fora do servidor |

Os comandos abaixo rodam na pasta da API e supõem o `COMPOSE_FILE` da sessão. Sem ele, o `docker compose` daquela pasta usa o `docker-compose.yml` de desenvolvimento:

```bash
export COMPOSE_FILE=infra/docker-compose.prod.yml   # ou -f infra/docker-compose.prod.yml em cada comando
```

Para deixá-lo em toda sessão interativa, acrescente a linha ao `~/.bashrc`. Um `ssh servidor 'comando'` não lê o `~/.bashrc`: ali, use o `-f`.

## No dia a dia

```bash
docker compose ps              # cada serviço e se está saudável
docker compose logs -f api     # os logs da API (ou do caddy, do postgres e do backup)
docker compose restart api     # reinicia a API
docker compose down            # para tudo, sem apagar nada
```

**Nunca use `docker compose down -v`**: ele apaga os volumes, com o banco e as cópias do backup. Os logs de todos os containers ficam em JSON no disco do Docker, com rotação: no máximo 5 arquivos de 10 MB por container.

**Versão nova:** depois de ela entrar na `main` nos dois repositórios (se o contrato mudou, a API vai primeiro):

```bash
git -C ../fhdod-satisfacao-web pull
git pull
docker compose up -d --build --wait
```

O compose gera de novo só as imagens que mudaram e troca só os containers delas. A API aplica as migrations novas ao subir; enquanto ela reinicia, por alguns segundos, o Caddy responde com erro. As imagens antigas ficam no disco até um `docker image prune`.

**Trocar a senha do banco:** mude-a primeiro no PostgreSQL (`docker compose exec postgres psql -U app -d satisfacao` e, lá dentro, `\password app`), depois no `POSTGRES_PASSWORD` do `infra/.env`, e rode o `up -d --wait` de novo. O `POSTGRES_PASSWORD` só vale sozinho na criação do volume.

**Trocar o endereço do site:** mude o `DOMAIN` e o `CORS_ORIGIN` do `infra/.env`, aponte o DNS novo para o servidor e rode o `up -d --build --wait` (o endereço entra no build do front, no card do link do convite).

## O domínio do hospital

O sistema ganha um **subdomínio**, como `avaliacao.<domínio do hospital>`, apontado para o servidor. O site e o e-mail do hospital continuam onde estão: só quem cuida do DNS do domínio cria um registro. Para descobrir quem é, veja os servidores de nome do domínio:

```bash
nslookup -type=NS exemplo.com.br
```

| Os servidores de nome são... | Quem cria o registro |
| --- | --- |
| `*.dns.br`, como `a.auto.dns.br` | O titular do domínio, no painel do [Registro.br](https://registro.br/), na zona DNS do domínio |
| `*.ns.cloudflare.com` | Quem administra a conta da Cloudflare, em **DNS › Records** |
| Os da hospedagem do site (HostGator, Locaweb, Hostinger...) | Quem tem o acesso ao painel da hospedagem, na zona DNS |
| Os da AWS (`awsdns`) | Quem administra o Route 53 da conta, na zona hospedada do domínio |
| Do próprio hospital | O TI do hospital |

O registro: `A` com o nome do subdomínio (`avaliacao`) e o IPv4 do servidor, e `AAAA` com o IPv6, se ele tiver. Na Cloudflare, o registro fica **sem o proxy** (a nuvem cinza, "DNS only"): com o proxy, o Caddy não consegue emitir o certificado, e a API veria o IP da Cloudflare no lugar do de cada paciente, o que faria o limite de envios da pesquisa barrar todo mundo junto.

Um servidor do próprio hospital também serve, se o TI liberar as portas 80 e 443 para a internet: os pacientes respondem de casa.

## Backup

Todo dia às 3h, no horário de Brasília, o container `backup` grava uma cópia do banco com o `pg_dump`, no formato próprio do PostgreSQL, e a confere com o `pg_restore` antes de substituir a do dia. As cópias ficam no volume `backups`:

- `diarios/fhdod-AAAA-MM-DD.dump`: uma por dia, as 7 mais recentes;
- `semanais/fhdod-AAAA-Wss.dump`: a última de cada semana, de segunda a domingo, trocada a cada backup da semana; as 4 mais recentes.

Depois, o rclone manda para o `BACKUP_DESTINO` o que ainda não está lá e apaga de lá as cópias que saíram da retenção. Ele nunca espelha a pasta: se o volume dos backups for apagado por engano, as cópias de fora continuam. Se o servidor estava desligado às 3h, o backup roda assim que ele volta; se falhar, tenta de novo a cada 30 minutos. O `docker compose ps` mostra o `backup` como `unhealthy` quando a última tentativa falhou ou quando o último backup bom tem mais de 26 horas; o motivo está no `docker compose logs backup`.

**A cópia de fora do servidor:** o remoto do rclone vai no `infra/backup/rclone.conf`, a partir do [modelo](../infra/backup/rclone.conf.example) (o S3 da AWS, outro armazenamento compatível com o S3 ou um servidor por SFTP), e o caminho, no `BACKUP_DESTINO` do `infra/.env`. O arquivo é lido pelo usuário do container do backup (uid 70):

```bash
cp infra/backup/rclone.conf.example infra/backup/rclone.conf
# preencha o rclone.conf e depois:
sudo chown 70 infra/backup/rclone.conf && sudo chmod 600 infra/backup/rclone.conf
```

```bash
# Um backup na hora (troca a cópia do dia)
docker compose exec backup backup.sh

# As cópias do servidor, e uma delas trazida para a pasta atual
docker compose exec backup ls -l /backups/diarios /backups/semanais
docker compose cp backup:/backups/diarios/fhdod-AAAA-MM-DD.dump .

# As cópias de fora do servidor (com o remoto e a pasta do seu BACKUP_DESTINO)
docker compose run --rm backup rclone lsf -R fora:fhdod-backups
```

Na primeira publicação, rode o `backup.sh` depois de a API criar as tabelas: o agendador já faz um backup quando o container sobe depois das 3h, mas pode copiar o banco antes disso.

As cópias têm as avaliações e os comentários dos pacientes, e os telefones cifrados. O destino de fora precisa ser de confiança, de preferência no Brasil, e a `ENCRYPTION_KEY` nunca vai junto com elas. Para o destino guardar só arquivos cifrados, o `rclone.conf.example` mostra um remoto `crypt`.

## Restaurar um backup

O [`restaurar.sh`](../infra/backup/restaurar.sh) restaura uma cópia com o `pg_restore` num banco vazio: cria o banco se ele não existir e para se ele já tiver tabelas, sem apagar nada. A restauração é feita numa transação só: ou a cópia entra inteira, ou o banco fica como estava. No fim, ele mostra quantos setores, usuários e respostas entraram e a data da resposta mais recente.

**Conferir uma cópia, num banco à parte**, sem mexer no banco da API (o teste de todo mês):

```bash
docker compose run --rm backup restaurar.sh /backups/diarios/fhdod-AAAA-MM-DD.dump satisfacao_restaurada
docker compose exec postgres dropdb -U app satisfacao_restaurada
```

**Voltar o banco da API para uma cópia.** Tudo o que entrou depois dela se perde, por isso o passo 2 guarda o estado atual antes:

1. Pare quem grava no banco: `docker compose stop caddy api backup`.
2. Guarde o banco como está: `docker compose run --rm backup pg_dump --format=custom --file=/backups/antes-da-restauracao.dump`.
3. Apague o banco: `docker compose exec postgres dropdb -U app satisfacao`.
4. Restaure a cópia, que cria o banco de novo: `docker compose run --rm backup restaurar.sh /backups/diarios/fhdod-AAAA-MM-DD.dump`.
5. Suba tudo: `docker compose up -d --wait`.

**Num servidor novo**, com o antigo perdido, a cópia vem de fora:

1. Prepare o servidor como no README (Docker, os dois repositórios e o `infra/.env`), com a mesma `ENCRYPTION_KEY` do servidor antigo (sem ela, os telefones da cópia não se leem) e o `rclone.conf`.
2. Suba só o banco, que nasce vazio: `docker compose up -d --build --wait postgres`.
3. Traga a cópia de fora para o volume: `docker compose run --rm backup rclone copy fora:fhdod-backups/producao/diarios/fhdod-AAAA-MM-DD.dump /backups/restaurar/` (com o caminho do seu `BACKUP_DESTINO`).
4. Restaure: `docker compose run --rm backup restaurar.sh /backups/restaurar/fhdod-AAAA-MM-DD.dump`.
5. Suba o resto: `docker compose up -d --build --wait`. As migrations da cópia já estão aplicadas, e o seed base não cria nada, porque o banco já tem usuários.

## O banco no Supabase, com o servidor

O servidor pode usar o banco do Supabase no lugar do PostgreSQL dele, com o [`infra/docker-compose.banco-externo.yml`](../infra/docker-compose.banco-externo.yml) por cima do de produção. O backup passa a ser o do Supabase (diário, no plano Pro), e o servidor fica sem o `postgres` e sem o `backup`.

1. O projeto e o papel `fhdod_app` no Supabase, como nos passos A1 e A2 do README; em **Database Settings › Network Restrictions**, deixe entrar só o IP do servidor (`IP-DO-SERVIDOR/32`).
2. No `infra/.env`, tire o `#` do `DATABASE_URL` e cole a URL de sessão do `fhdod_app` (a do **Session pooler**, com `?sslmode=no-verify` no fim). A conexão direta do Supabase é só IPv6, que os containers não alcançam, e o pooler de sessão serve também para as migrations, que a API aplica ao subir.
3. Use os dois arquivos em todos os comandos: `export COMPOSE_FILE=infra/docker-compose.prod.yml:infra/docker-compose.banco-externo.yml`. Só com o de produção, o compose sobe um PostgreSQL vazio no servidor e liga a API nele.
4. Depois da primeira subida, e de cada versão que cria uma tabela, ligue o RLS com o [`infra/banco/ligar-rls.sql`](../infra/banco/ligar-rls.sql), como no passo A3 do README.

O `POSTGRES_PASSWORD` e o `BACKUP_DESTINO` continuam obrigatórios no `infra/.env`, porque o compose lê o arquivo de produção inteiro antes de juntar os dois, mas não são usados. As seções de backup e restauração acima não valem nesse caminho.
