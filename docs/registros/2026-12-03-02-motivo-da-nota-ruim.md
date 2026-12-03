# Motivo da nota ruim nas perguntas de 1 a 5

03/12/2026 · Agente (Claude Code)

> Ticket [27](../tickets/27-motivo-da-nota-ruim.md), issue [#52](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/52). A nota 1 ou 2 numa pergunta de rostinhos passa a perguntar o motivo, numa caixa de texto que dá para pular. A API diz à pesquisa até qual nota perguntar, recebe o motivo junto com a nota, grava no item e o mostra no detalhe da resposta e na planilha. A tela fica no ticket 18 do front (GabrielPittaBr/fhdod-satisfacao-web#32).

## O que foi feito

- **Configuração `escala_motivo_ate_nota`**, com padrão 2, em `src/shared/constants/configuracoes.ts`. O seed base a cria nos bancos novos; num banco que já existe, vale o padrão até alguém gravar outro valor, como as outras chaves (`lerConfiguracoes`).
- **Migration `20261203182024_motivo_da_nota_ruim`:** `resposta_itens.motivo`, texto, nula.
- **Pesquisa:** o `GET /publico/setores/:slug/pesquisa` e o `GET /publico/pesquisa` mandam, em cada pergunta, `motivo: { ateNota }` na escala de 1 a 5 e `null` nos outros tipos (schema `MotivoDaPergunta`).
- **Envios:** os dois envios aceitam `motivo` em cada item. O `motivoDoItem`, no `pesquisa.service.ts`, confere a regra: só na escala, com a nota até o limite, sem os espaços das pontas, não vazio e até o `texto_limite_caracteres`. O erro vai em `itens.N.motivo` (no envio geral, `setores.N.itens.M.motivo`), junto dos outros problemas do envio, e nada é gravado. O motivo não entra no `classificarNota`.
- **Painel:** `GET /respostas/:id` traz o `motivo` de cada item, e as duas rotas das respostas trazem o `temMotivo` no resumo (um `EXISTS` nos itens, como o `temComentario`). A aba Itens da planilha das respostas ganhou a coluna "Motivo".
- **Dados de demonstração:** cerca de 40% das notas até o limite vêm com um motivo inventado da categoria da pergunta (`MOTIVOS_DE_DEMONSTRACAO`, no `dados.ts`).
- **Contrato:** `openapi.json` regenerado.
- **Testes:** 6 novos (a pesquisa com o limite, o motivo gravado, os quatro erros, o limite pela configuração, o envio geral e o `temMotivo` da lista) e os de antes acompanhando os campos novos: a pesquisa, o detalhe, a lista, a planilha, o seed (9 configurações) e os dados de demonstração (o motivo só na nota ruim). A factory `criarResposta` ganhou o `motivo`.
- **Documentação:** o plano (a regra em "Regras de negócio atualizadas", a etapa 3 do fluxo da pesquisa, o exemplo do envio, a decisão do modelo e a tabela das configurações), os requisitos (RN-20 e RF-PES-14), o modelo de dados e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| O motivo como coluna do item, e não uma tabela | É no máximo um por pergunta respondida e só existe junto da nota que explica. Uma tabela à parte só traria uma junção a mais |
| O limite na pergunta (`motivo.ateNota`), e não um número fixo no front | O ticket pede que o front não decida sozinho o que é nota ruim. A pergunta leva o limite porque o ticket 28 vai pôr ali as sugestões do motivo |
| Um limite próprio (2), separado dos de nota baixa (3 e 1) | O ticket separa as duas coisas: a nota 3 é baixa para os indicadores, mas a pesquisa só pergunta o motivo do "Ruim" e do "Muito ruim". Os limites de nota baixa continuam fora da pesquisa |
| `motivo` e `temMotivo` opcionais no contrato, embora a API sempre os mande | Regra do `AGENTS.md`: campo novo entra como opcional. Assim, gerar os tipos de novo no front para outro ticket não quebra as fixtures de lá antes do ticket 18 |
| Motivo em branco dá 400, em vez de virar "sem motivo" | O ticket pede "não vazio". O front manda o item sem o motivo quando a caixa fica vazia; um motivo só de espaços é erro do front, e o 400 o mostra |
| O sorteio dos motivos da demonstração separado do sorteio das avaliações | O gerador repete o mock do front com a semente do dia. Um sorteio a mais no mesmo gerador mudaria todas as avaliações seguintes; com um próprio, as avaliações ficam iguais e só ganham os motivos |
| O motivo fora do log sem chave nova no logger | O log nunca leva o corpo da requisição, e o comentário, que é o mesmo tipo de texto, também não está na lista de chaves ocultas |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, a do front (GabrielPittaBr/fhdod-satisfacao-web#32), o plano, o `AGENTS.md` e os módulos da pesquisa, das respostas e da exportação.
- PostgreSQL 18 do `docker-compose.yml`, para a migration e os testes de integração.

## Como foi verificado

- **Testes:** 679 em 57 arquivos, todos passando.
- **Mutações:** sem a conferência da nota no `motivoDoItem`, 2 testes falharam; com o `motivo` em todos os tipos de pergunta, 3.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm openapi:exportar` passaram.

## O que mudou em relação ao plano

- Regra nova: a nota até 2 numa pergunta de 1 a 5 pergunta o motivo. Entrou no plano, com a configuração nova, e nos requisitos (RN-20 e RF-PES-14).

## Pendências e dúvidas

- **Tela:** o ticket 18 do front (GabrielPittaBr/fhdod-satisfacao-web#32) só começa depois que este PR entrar na `develop`.
- **Sugestões no motivo:** o ticket 28 (#53) depende deste.
- **Gravação de cada resposta:** o ticket 30 (#55) precisa levar o motivo também no item gravado sozinho, como ele mesmo prevê.
- **Confirmar com o hospital** se 2 é o limite certo, ou se o "Regular" (3) também deve perguntar o motivo. Basta mudar a configuração.
