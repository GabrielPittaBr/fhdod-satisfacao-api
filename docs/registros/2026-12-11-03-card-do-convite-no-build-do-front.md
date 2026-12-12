# Endereço do site no build do front, para o card do convite no WhatsApp

11/12/2026 · Agente (Claude Code)

> Parte do ticket 30 do front, o card do link do convite no WhatsApp ([GabrielPittaBr/fhdod-satisfacao-web#74](https://github.com/GabrielPittaBr/fhdod-satisfacao-web/issues/74)). A API não muda: só o compose de produção, que constrói a imagem do front.

## O que foi feito

- **`infra/docker-compose.prod.yml`:** o serviço `caddy` passa a construir a imagem com o argumento `SITE_URL`, o `CORS_ORIGIN` do `infra/.env`. O build do front o põe no `og:url` e no `og:image` do `convite.html`, que o WhatsApp lê para montar o card.
- **`infra/.env.example` e README:** o `CORS_ORIGIN` diz que também é o endereço do card, e que mudar o endereço pede o `up` com `--build`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| O `CORS_ORIGIN`, e não uma variável nova | Já é obrigatório e já é o endereço do site, com `https://`. Uma variável a mais no servidor seria mais uma para esquecer ou deixar diferente. Quando é uma lista, o front usa o primeiro endereço, como a API faz com o link da TV |
| Argumento de build, e não variável do container | O card sai pronto no HTML do build: o Caddy só serve o arquivo. O front ticket 30 explica por que o domínio não fica no código nem numa variável `VITE_` |
| O `DOMAIN` ficou de fora | Na máquina ele vale `:80` ou `localhost`, que não formam um endereço com `https://` |

## Ferramentas e skills usadas

- Claude Code, lendo o compose, o `tests/producao.test.ts` e o ticket 30 do front.

## Como foi verificado

- `docker compose config` com um `infra/.env` de teste: o `caddy` sai com `args: SITE_URL`, com o valor do `CORS_ORIGIN`.
- O `docker compose build caddy`, com o front da branch do ticket 30 e um `CORS_ORIGIN` com dois endereços: o `convite.html` da imagem sai com `https://<primeiro endereço>/convite` e a imagem do card com o endereço completo.
- `tests/producao.test.ts` passa, e o Prettier aceita o compose.

## O que mudou em relação ao plano

- Nada.

## Pendências e dúvidas

- Este PR e o do front entram juntos: sem o do front, o argumento não muda nada; sem este, o card da imagem Docker sai sem a imagem, e o build avisa.
