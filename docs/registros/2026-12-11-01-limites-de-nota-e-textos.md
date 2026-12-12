# Configurações: limites de nota, motivo e tamanho dos textos

11/12/2026 · Agente (Claude Code) · [Ticket 35](../tickets/35-limites-de-nota-e-textos.md) · [Issue #77](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/77)

> O Super Admin passa a mudar, pela API, os limites de nota baixa e baixíssima, até qual nota a pesquisa pergunta o motivo e o tamanho dos textos. Nenhuma avaliação que já existe muda de classificação: cada uma guarda os limites com que nasceu. **Mudar estas configurações não é recomendado**, e o contrato avisa.

## O que foi feito

- **Limites em cada avaliação:** `respostas` ganhou `nps_limite_baixa`, `nps_limite_baixissima`, `escala_limite_baixa` e `escala_limite_baixissima`, obrigatórios. A migration preenche as avaliações antigas com o que está em `configuracoes` (ou o padrão) e não toca em nenhuma `classificacao`.
- **Classificação pelos limites da avaliação:** cada resposta, a resposta apagada, a nota, o envio com tudo, a pesquisa geral e a classificação de cada nota no `GET /respostas/:id`.
- **`GET` e `PATCH /configuracoes`** com as seções `notas` e `textos`, no formato do ticket 34, com as faixas da vistoria. A baixíssima fica sempre abaixo da baixa, também quando vem só uma das duas.
- **`GET /configuracoes/limites-de-nota`**, para os quatro perfis: só os quatro limites.
- **Aviso** no contrato, nas duas seções e no `PATCH`: não é recomendado mudar, só com certeza do que se está fazendo, e o que acontece com quem muda. O aviso grande na tela é do ticket 28 do front (GabrielPittaBr/fhdod-satisfacao-web#72).
- **Pesquisa aberta na hora da mudança:** a API confere pelo máximo das faixas (texto até 1.000 caracteres, motivo até a nota 4). A configuração só diz o que a pesquisa mostra.
- **Auditoria:** a mesma ação `edicao_de_configuracoes`, com seis campos novos no `GET /auditoria`.
- **Demonstração:** o `pnpm db:demo` volta estas configurações ao padrão e grava os limites em cada avaliação.
- **Conta da banca:** o `leitura-da-banca.sql` libera as quatro colunas novas. Onde a conta já existe, rode só o `GRANT SELECT` de `respostas` de novo: o script inteiro para no `CREATE ROLE`.
- **Contrato:** só campos, seções e uma rota a mais. No `PATCH`, `totem` deixou de ser obrigatório.
- **Testes:** `limites-de-nota.test.ts`, novo, cobre a avaliação de antes, a começada antes e terminada depois, o reenvio, a pesquisa geral, a pesquisa aberta e a migration; `configuracoes.test.ts`, as faixas, a ordem, as duas mudanças ao mesmo tempo e os perfis. Os 862 testes passam.
- **Conferido com a API rodando:** o build num banco descartável, com a demonstração. A migration passou por 966 avaliações sem mudar a classificação de nenhuma; depois de uma mudança, a antiga e a que estava no meio continuaram iguais e a nova usou os limites novos; e, em 15 pares de mudanças simultâneas que se contradiziam, uma passou e a outra levou 400 em todos.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Propostas da vistoria mantidas como estavam na issue | Pedido do time |
| As colunas não têm padrão no banco | Um padrão esconderia uma gravação que esquecesse os limites: a avaliação entraria com um número errado, sem ninguém notar. Sem ele, a gravação falha |
| A trava é da tabela `configuracoes`, e não das linhas | A chave que ninguém mudou pode não ter linha, e aí não há o que travar. Sem a trava, o teste das duas mudanças falha. Quem só lê, como a pesquisa, não espera |
| Quem classifica uma avaliação que já existe não recebe os limites: o repositório os lê da própria linha | Assim não há como passar os de agora por engano |
| Com os dois limites do par no pedido, o erro da ordem vai na baixíssima | Um problema, uma mensagem. Com só um deles, vai no que veio, com o valor do outro |
| Uma ordem errada, gravada direto no banco, não tem `CHECK` em `respostas` | O `CHECK` faria o paciente perder a avaliação por causa de uma configuração errada |
| Um número quebrado em `configuracoes` vale o padrão | As colunas são inteiras: sem isso, um 7,5 posto à mão no banco pararia a pesquisa |
| `notas` e `textos` entram como opcionais no contrato | É a regra do contrato para campo novo. A API sempre os manda |

## Ferramentas e skills usadas

- Claude Code.

## O que mudou em relação ao plano

- Os limites saíram da fase 2 na API; falta a tela.
- O motivo na nota 3 ou 4 e o texto de até 1.000 caracteres passam a ser aceitos pela API, mesmo com a configuração menor (RN-20).
- A issue falava em travar as linhas; a trava é da tabela, pelo motivo acima.

## Pendências e dúvidas

- **O hospital ainda precisa concordar** que os limites mudem pelo painel, sabendo dos efeitos. É um item da vistoria que o time não confirmou com ele.
- **Antes de aplicar a migration na demonstração pública**, conferir se há backup. A consulta da vistoria trouxe os padrões (6, 2, 3 e 1) em 11/12/2026.
- **A migration e a versão nova entram juntas:** com a migration aplicada, a versão antiga da API não consegue criar avaliações; sem ela, a nova também não. No compose de produção isso é automático; na Vercel, o `pnpm db:deploy` é à mão, logo antes da publicação. Voltar a versão depois da migration pede tirar o `NOT NULL` das quatro colunas.
- **A tela**, com o aviso em destaque, é o ticket 28 do front (GabrielPittaBr/fhdod-satisfacao-web#72), que espera o ticket 27 de lá.
- Nesta máquina, com ela carregada, dois testes lentos às vezes passam do prazo de 5 s do Vitest: o do recorte do PDF (que este ticket não toca) e o da demonstração rodada de novo. Sozinhos, levam de 2 a 3 s, e no CI não aconteceu.
