# 30 — Pesquisa: cada resposta gravada na hora, mesmo sem chegar à nota de 0 a 10

**Issue:** [#55](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/55). O número não é o do ticket porque os números de 30 a 54 já eram issues ou pull requests.

**O que construir:** Hoje a avaliação só é gravada quando a pessoa confirma a nota de 0 a 10: o front guarda as respostas na memória e manda tudo numa chamada só. Quem desiste no meio da pesquisa não deixa nada, nem as notas que já tinha dado.

Pedido do professor: cada resposta é gravada no momento em que é dada. Assim, se alguém parar no meio, as respostas que deu já contam. A nota de 0 a 10 continua sendo a última pergunta e continua obrigatória para terminar a pesquisa, mas a avaliação existe sem ela. É esperado, e aceito, que haja menos notas de 0 a 10 do que respostas às primeiras perguntas.

Isso muda duas regras do plano: "a resposta é gravada ao confirmar o NPS" e "coluna `nps` obrigatória (NOT NULL)". A parte do front fica no ticket 24 do front (GabrielPittaBr/fhdod-satisfacao-web#38), que começa depois deste.

**Como fica a gravação:**

1. **Primeira resposta**, ou a nota de 0 a 10, se a pessoa pulou todas as perguntas: `POST /publico/setores/:slug/respostas` cria a avaliação com o canal, a data, o turno, a chave de idempotência e o que já tiver de itens. O `nps` passa a ser opcional. A rota devolve o `id`, a classificação até ali e o token da avaliação.
2. **Cada resposta seguinte:** `PUT /publico/respostas/:id/itens/:perguntaId` grava ou troca a resposta da pergunta. `DELETE` no mesmo endereço apaga a resposta, para quando a pessoa volta e pula.
3. **Nota de 0 a 10:** `PUT /publico/respostas/:id/nps` grava a nota e conclui a avaliação. Devolve a classificação final, como hoje.
4. **Comentário e telefone:** o complemento de hoje, com o mesmo token, depois da nota.

O envio de hoje, com tudo de uma vez, continua valendo: é a criação com todos os itens e a nota. O front usa esse envio quando uma gravação no meio falhou.

Avaliação sem resposta nenhuma não existe: quem abre a pesquisa e sai sem responder não deixa registro.

**Bloqueado por:** nenhum.

**Status:** done

**Critérios de aceite:**

- [x] Migration: em `respostas`, `nps` passa a aceitar nulo (o CHECK de 0 a 10 continua quando há nota). A tabela ganha `concluida_em`, o instante da nota de 0 a 10, e `atualizado_em`. O `enviado_em` passa a ser o instante da primeira resposta.
- [x] O token de complemento de hoje vira o token da avaliação. Ele vale para os itens, a nota e o complemento, até 30 minutos depois da última gravação. O complemento continua valendo uma vez só.
- [x] `POST /publico/setores/:slug/respostas` com o `nps` opcional e as regras de hoje para os itens e a isca (`site`). A mesma chave de idempotência devolve a avaliação gravada, com um token novo, como hoje.
- [x] `PUT` e `DELETE /publico/respostas/:id/itens/:perguntaId` (token da avaliação): só perguntas ativas do setor da avaliação, com as mesmas regras de valor do envio. Avaliação já concluída dá 409: depois da nota, as respostas não mudam mais, como no fluxo de hoje.
- [x] `PUT /publico/respostas/:id/nps` (token da avaliação) grava a nota, preenche `concluida_em` e devolve a classificação. Repetir a mesma nota devolve a mesma resposta; uma nota diferente depois de concluída dá 409.
- [x] A classificação é refeita a cada gravação, com o que a avaliação tem: a pior entre a nota de 0 a 10, se houver, e as notas de 1 a 5.
- [x] **Pesquisa geral:** a avaliação de cada setor nasce na primeira resposta daquele setor, com a data, o turno e o canal da pesquisa geral. Na nota de 0 a 10, `POST /publico/respostas` grava a nota em todos os setores escolhidos numa transação só: os que já têm avaliação vão pelo `id` e pelo token; os outros, pelo slug, como hoje. (Entregue pela chave de idempotência de cada setor, em vez do `id` e do token: ver o registro.)
- [x] **Limite por IP:** só a criação de avaliações conta. Itens, nota e complemento passam pelo token, como o complemento de hoje. Uma pesquisa geral continua contando uma vez, mesmo criando a avaliação de cada setor numa chamada diferente (por exemplo, por uma chave da pesquisa geral, gerada pelo front no começo).
- [x] **Indicadores:**
  - o NPS, os promotores, os neutros e os detratores contam só as avaliações com nota de 0 a 10, e o número que acompanha o NPS passa a ser o de quem deu a nota (dashboard, TV e exportações);
  - médias, notas 4 e 5, categorias, ranking e notas baixas contam todas as notas gravadas, de avaliações concluídas ou não;
  - o resumo do dashboard traz o total de avaliações e quantas chegaram à nota de 0 a 10.
- [x] `GET /respostas` traz `concluida` em cada avaliação e aceita o filtro `situacao` (concluídas ou interrompidas). `GET /respostas/:id` traz a avaliação interrompida com a nota de 0 a 10 vazia.
- [x] As exportações levam as avaliações interrompidas: no Excel, com a nota de 0 a 10 vazia e uma coluna "Concluída"; no PDF do resumo, com os totais novos.
- [x] Se o ticket 27 (motivo da nota ruim) já estiver na `develop`, o `motivo` vai também no item gravado sozinho. Se este entrar antes, o 27 põe o motivo nas duas formas.
- [x] Os dados de demonstração ganham avaliações interrompidas em pontos diferentes da pesquisa.
- [x] O plano registra a regra nova: em "Regras de negócio atualizadas" (pergunta obrigatória, ordem e demais perguntas), no fluxo da pesquisa, nas rotas, no modelo de dados, nas contas dos indicadores e no risco "Paciente desiste antes do NPS". Os documentos da entrega que descrevem a regra (requisitos, modelo de dados e mapeamento das consultas) acompanham.
- [x] Testes de integração:
  - a avaliação criada na primeira resposta, as respostas seguintes, a troca e o apagamento de uma resposta, a nota que conclui;
  - a avaliação sem nota conta nas médias e não conta no NPS;
  - token vencido ou de outra avaliação dá 401; avaliação concluída recusa itens com 409;
  - a mesma chave de idempotência e o envio com tudo de uma vez;
  - a pesquisa geral e o limite por IP.
- [x] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Onde as pessoas desistem:** um indicador no dashboard com a pergunta em que as avaliações param. Vira outro ticket, agora que o dado existe.
- **Respostas dadas sem rede no totem:** sem a fila offline (fase 3), o que não gravou e não foi junto na nota se perde se a pessoa desistir.

**Branch:** `feat/30-gravacao-de-cada-resposta`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
