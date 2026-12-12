# 37 — TV Wall: código de 6 números para ativar a tela

**Issue:** [#79](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/79). O número não é o do ticket porque os números de 34 a 75 já eram issues ou pull requests.

## O que construir

Hoje, para pôr uma tela no ar, alguém precisa levar até a TV um link de mais de 60 caracteres. Com este ticket, o painel gera um **código de 6 números**, a pessoa abre na TV um endereço curto (`/tv`), digita o código, e a tela entra no ar.

A API gera o código, confere o que foi digitado e entrega à TV o token que ela já usa hoje no `X-Tv-Token`. O `GET /tv/indicadores` não muda. A tela de digitar, o painel e a Ajuda são o ticket 31 do front (GabrielPittaBr/fhdod-satisfacao-web#75). O endereço curto e o teste numa TV do hospital são o ticket 38 (#80).

## Como funciona

1. O Super Admin cria a tela, ou toca em "Gerar código" numa que já existe. A API devolve o código, que vale **1 hora** e **uma vez só**.
2. A TV manda o código para `POST /tv/ativacao` e recebe um token novo, só dela.
3. **Uma tela é uma TV:** o token novo substitui o anterior. Trocar de aparelho, perder o link ou desconfiar de que ele vazou se resolve com outro código, sem excluir a tela.

O link `/tv#<token>` continua existindo, e as TVs que já estão no ar com ele não param. Gerar um código também não derruba ninguém: o acesso anterior só deixa de valer quando o código novo é **usado**.

## Regras de segurança

Seis números são 1 milhão de combinações, e a TV não manda mais nada junto com eles. O que o código abre são só os números gerais que já ficam à vista na recepção, mas estas regras são obrigatórias:

| Risco | Regra |
| --- | --- |
| Alguém testa códigos até acertar | 10 códigos errados a cada 15 minutos por IP, depois 429. O código vence em 1 hora |
| O código é visto por outra pessoa depois de usado | Vale uma vez só |
| O banco vaza | Só o HMAC-SHA256 do código, com uma chave do servidor. O `hashDoToken` não serve aqui: um SHA-256 de 6 números se desfaz testando todas as combinações |
| O código aparece no log ou na auditoria | O campo se chama `codigoDeAcesso`, como no convite (ticket 36, #78), e entra em `CHAVES_OCULTAS` |

## Critérios de aceite

**Dados**

- [x] Migration nova: `tv_telas` ganha `codigo_hash` (único, nulo sem código) e `codigo_expira_em`. As telas que já existem continuam iguais, com o mesmo token.
- [x] Código de 6 algarismos sorteado com o `randomInt` do `node:crypto`, com os zeros da esquerda. Se o sorteado já for o de outra tela, a API sorteia outro, sem erro para quem pediu. Um código vencido não ocupa o número.
- [x] A validade (1 hora) e o limite de erros ficam em constantes.

**Super Admin (`tvwall:gerenciar`)**

- [x] `POST /tv-telas` devolve também `codigo: { codigoDeAcesso, expiraEm }`, ao lado de `tela` e `token`, que continuam.
- [x] `POST /tv-telas/:id/codigo` gera outro código e devolve `{ codigo }`, no mesmo formato. O código anterior da tela, se houver, deixa de valer na hora. Tela desativada dá 409, com a explicação de que ela precisa ser ativada antes; tela inexistente, 404.
- [x] `GET /tv-telas` ganha `codigoExpiraEm`: a validade do código que ainda pode ser usado, ou `null`. O código em si só aparece na resposta que o cria, com `Cache-Control: no-store`.
- [x] Desativar a tela apaga o código pendente. Ativar de novo não o traz de volta.

**TV (rota pública, sem login)**

- [x] `POST /tv/ativacao` recebe `{ codigoDeAcesso }` e devolve `{ token }`, com `Cache-Control: no-store`. O token é novo (`gerarTokenOpaco`), e o hash dele toma o lugar do anterior na tela.
- [x] Na mesma gravação, o código é apagado e o `ultimo_acesso_em` passa para agora: quem está no painel vê que a TV abriu, mesmo trocando de aparelho em menos de 5 minutos.
- [x] Código que não existe, vencido, já usado ou de tela desativada: sempre o mesmo 404, "Código errado ou vencido. Confira os números ou peça outro código.". Fora do formato de 6 algarismos, 400 em `codigoDeAcesso`.
- [x] Duas TVs com o mesmo código ao mesmo tempo: só uma entra, e a outra recebe o 404. A condição vai no próprio `UPDATE`.
- [x] Limite por IP: 10 falhas a cada 15 minutos, depois 429, com a mensagem escrita para quem está na frente da TV. Ativação que dá certo não conta.

**Registro, banco e demonstração**

- [x] Auditoria: ação nova `geracao_de_codigo_de_tela_de_tv`, em `ACOES_DA_AUDITORIA`, no `auditoria.leitura.ts` e na tabela do plano, sem o código. A da tela nova continua sendo só `criacao_de_tela_de_tv`. A ativação não entra na auditoria, porque a TV não tem login: vai para o log, com o ID da tela.
- [x] `codigo_hash` entra na lista de colunas de segredo do `docs/seguranca-e-nuvem.md` e não é liberado em `infra/banco/leitura-da-banca.sql`.
- [x] O `pnpm db:demo` acha as telas de demonstração pelo hash do token, que agora pode mudar. Depois de alguém usar um código na "Recepção principal", rodar de novo não duplica a tela, e `/tv#demo-recepcao-fhdod` volta a abrir. As telas criadas por outras pessoas continuam como estão.

**Testes e documentos**

- [x] Testes de integração: o caminho inteiro, da criação ao `GET /tv/indicadores` com o token da ativação; código com zero à esquerda; token antigo aceito até o código ser usado e recusado depois; uso repetido; vencido; trocado por outro; tela desativada e excluída; os dois usos simultâneos; número sorteado repetido; 409, 403 dos outros perfis e 401 sem login; 429; e nenhum código ou token na auditoria, no log ou no `GET /tv-telas`.
- [x] Plano (rotas, a tabela `tv_telas`, a tabela de credenciais e "Segurança"), requisitos (RF-TV-01 e um RF novo para o código), modelo de dados, documento de segurança, `AGENTS.md` e README atualizados.
- [x] `openapi.json` regenerado e registro da entrega. O contrato só ganha campos e rotas: o front atual continua funcionando.

## Fora deste ticket

- **O sentido contrário**, em que a TV mostra o código e o Super Admin o digita no painel. Era a ideia anotada no ticket 12 do front (GabrielPittaBr/fhdod-satisfacao-web#24). Digitar na TV foi a escolha porque quem instala não precisa do painel: basta alguém passar os 6 números.
- **Várias TVs na mesma tela.** Cada TV tem a sua, para dar para desligar uma sem afetar as outras.
- **Outro perfil gerar o código.** Continua só o Super Admin.
- **Código para o totem**, que já abre por um endereço sem token.

## Bloqueado por

Nenhum — pode começar já.

**Status:** done

---

**Branch:** `feat/37-codigo-da-tv`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
