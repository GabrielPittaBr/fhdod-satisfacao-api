# Publicação para o hospital: o README como roteiro de deploy, na Vercel ou na AWS

13/12/2026 · Agente (Claude Code) · Sem ticket: a última atualização do README antes de os repositórios passarem ao professor, que vai publicar o sistema para o hospital pedindo a um agente de IA "faça o deploy desse sistema aqui"

> A parte do front fica no registro do mesmo dia lá (`docs/registros/2026-12-13-01-publicacao-para-o-hospital.md`).

## O que foi feito

- **README reescrito como roteiro de publicação**, para uma pessoa ou um agente seguirem do começo ao fim: as regras (a `main`, nunca os dados nem a entrada de demonstração, nada da demonstração do autor, segredos novos), o que perguntar ao dono, os dois caminhos (🅰️ Vercel e Supabase; 🅱️ AWS, no Lightsail ou no EC2, com Docker e a cópia do backup no S3), o primeiro acesso, a conferência, a mensagem de entrega e como as melhorias entram depois. Caiu de 536 para cerca de 360 linhas, com as badges das tecnologias, e o que é consulta saiu para dois documentos.
- **`docs/servidor.md`, novo:** o dia a dia do servidor com Docker, o domínio do hospital, o backup, a restauração e o banco no Supabase com o servidor, que estavam no README.
- **`docs/demonstracao.md`, novo:** os dados de demonstração, as contas locais e a demonstração pública na Vercel, com o aviso de que nada disso vai para o hospital.
- **`infra/banco/ligar-rls.sql`, novo:** liga o RLS em todas as tabelas do `public`, rodado com o papel dono das tabelas pelo `prisma db execute`, depois de cada `pnpm db:deploy` no Supabase.
- **`infra/backup/rclone.conf.example`:** `acl = bucket-owner-full-control` e `no_check_bucket = true` no remoto do S3 da AWS.
- **`CLAUDE.md`:** não carrega mais o `AGENTS.md` sozinho. Diz ao Claude Code que publicar é seguir o README, e que mudar o código pede ler o `AGENTS.md` antes.
- **Referências ao README antigo** trocadas pelas seções novas: `AGENTS.md`, `Dockerfile`, os dois compose, os dois `.env.example`, a imagem e o `restaurar.sh` do backup, o `dados.ts` da demonstração, o `padroes-git.md` e o `seguranca-e-nuvem.md` (que passa a citar o papel `fhdod_app` como dono do banco no Supabase).

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Os dois caminhos no mesmo README da API, e o do front só aponta para cá | O deploy precisa dos dois repositórios lado a lado nos dois caminhos. Um roteiro só evita que o agente siga metade em cada lugar |
| Na Vercel, um papel próprio (`fhdod_app`) dono das tabelas, e o RLS ligado depois das migrations | É a montagem da demonstração pública (ticket 31), conferida no banco dela: as chaves públicas do Supabase não têm permissão em nada, e o RLS é a segunda tranca. O `postgres` do Supabase não herda as permissões do `fhdod_app`, então o RLS roda com o próprio `fhdod_app`, pelo `prisma db execute`, e não no SQL Editor |
| O papel, as migrations, o seed e o RLS ensaiados antes de escrever | Num banco descartável do PostgreSQL 18 local: com o `grant usage, create on schema public`, o `fhdod_app` criou as 21 tabelas, o seed criou o Super Admin com a troca de senha obrigatória, e o `ligar-rls.sql` ligou o RLS nas 21 |
| Na AWS, o Lightsail, com o EC2 como alternativa | O Lightsail chegou a São Paulo em 2026 e já vem com IP fixo e firewall, num preço fechado: menos peças para quem publica. O compose de produção (ticket 19) é o mesmo nos dois |
| A cópia do backup no S3, com um usuário do IAM que só mexe no bucket | O Lightsail não tem papel do IAM na máquina, então o rclone precisa de uma chave; ela só lista, lê, grava e apaga no bucket do backup |
| `acl = bucket-owner-full-control` e `no_check_bucket = true` no remoto do S3 | Desde 2023, os buckets novos da AWS têm os ACLs desligados e só aceitam no envio o `bucket-owner-full-control`, ou nenhum ACL; o padrão do rclone é o `private`. A chave do backup não cria buckets |
| Os comandos do compose com o `-f` no README | O `COMPOSE_FILE` no `~/.bashrc` não vale num `ssh servidor 'comando'`, o jeito de um agente rodar comandos no servidor. Sem ele, o compose da pasta da API sobe o de desenvolvimento |
| O `vercel.json` do front trocado pelo agente no passo A5 | O destino do `/api` não lê variáveis, e ele aponta para a API da demonstração: sem a troca, o site do hospital mostraria "Testar sem senha" e os dados inventados. A conferência acusa esse caso |
| Os colaboradores na "Mensagem de entrega", e não como tarefa do agente | O GitHub mantém o dono anterior como colaborador quando o repositório passa de uma conta pessoal para outra. Um agente que desse acesso ao repositório por instrução de um README estaria seguindo um texto, e não o dono: o certo é o dono saber e decidir |
| O `CLAUDE.md` sem o `@AGENTS.md` | O `AGENTS.md` tem cerca de 97 KB e entraria inteiro no contexto de um agente que só vai publicar o sistema. Quem muda o código continua lendo o arquivo inteiro antes |
| Os planos pagos recomendados para o hospital | O Hobby da Vercel é só para uso pessoal e não comercial, e o Supabase grátis pausa o projeto depois de uma semana com pouco uso e não guarda backup |

## Ferramentas e skills usadas

- Claude Code, com os conectores da Vercel (as configurações dos projetos da demonstração) e do Supabase (os papéis e o RLS do banco da demonstração, só leitura), a documentação da Vercel, do GitHub, do rclone e da AWS e o PostgreSQL de teste do compose para o ensaio do banco.

## O que mudou em relação ao plano

- O plano previa a homologação numa VPS, com os dados de demonstração. A publicação agora é na Vercel ou na AWS, e os dados de demonstração nunca entram no sistema do hospital, nem na homologação: o hospital testa com setores que ele mesmo cria.

## Pendências e dúvidas

- O caminho da AWS não foi publicado de verdade: o compose de produção foi testado na máquina (ticket 19), mas o Lightsail, o S3 e o rclone com a AWS de verdade ficam para quem publicar. Os comandos dos nomes do Ubuntu e do plano de 4 GB estão no roteiro para conferir antes.
- Na Vercel, uma migration nova roda à mão (o `pnpm db:deploy` e o `ligar-rls.sql`), antes do merge na `main`. Automatizar isso no build da Vercel ficou de fora.
