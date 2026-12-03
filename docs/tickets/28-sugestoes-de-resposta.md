# 28 — Sugestões de resposta no motivo e no comentário

**Issue:** [#53](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/53). O número não é o do ticket porque os números de 28 a 52 já eram issues ou pull requests.

**O que construir:** Para a pessoa não precisar escrever, a pesquisa pode oferecer frases prontas: ela toca numa e a frase vai direto para a caixa de texto, onde dá para mudar antes de enviar. As sugestões aparecem em dois lugares:

1. **No motivo da nota ruim** (ticket 27): as sugestões que quem cadastrou a pergunta escolheu.
2. **No comentário depois da nota de 0 a 10** (elogio, reclamação, sugestão ou outro): as sugestões de cada tipo, escolhidas para o setor.

O catálogo de frases prontas fica no front (ticket 19, GabrielPittaBr/fhdod-satisfacao-web#33). A API guarda só as frases que cada pergunta e cada setor escolheram, no máximo 5 por lista, e as entrega na pesquisa.

**Bloqueado por:** ticket 27 (#52), Motivo da nota ruim nas perguntas de 1 a 5.

**Status:** in-progress

**Critérios de aceite:**

- [ ] `perguntas` ganha `sugestoes` (`text[]`, vazia por padrão). Só as perguntas de 1 a 5 aceitam sugestões: até 5 frases, cada uma com até 80 caracteres, sem frase vazia e sem repetir, sem diferenciar maiúsculas. Os erros vão em `sugestoes`, como os das `opcoes`. Lista vazia quer dizer sem sugestões.
- [ ] Criar e editar pergunta (`POST /setores/:setorId/perguntas` e `PATCH /perguntas/:id`) aceitam `sugestoes`, e a lista de perguntas do setor as devolve.
- [ ] Sugestões do comentário, por setor: `GET` e `PUT /setores/:setorId/sugestoes-do-comentario` (`perguntas:gerenciar` + escopo, quem cuida das perguntas do setor), com uma lista para cada tipo (`ELOGIO`, `RECLAMACAO`, `SUGESTAO` e `OUTRO`), até 5 frases em cada, com as mesmas regras. Ficam num campo JSONB do setor, porque não entram em conta nenhuma.
- [ ] A pesquisa do setor e a geral entregam as sugestões: em cada pergunta de 1 a 5, junto do limite do motivo (`motivo: { ateNota, sugestoes }`); e, em cada setor, as do comentário, por tipo.
- [ ] O comentário e o motivo continuam texto livre: a frase escolhida é texto como outro qualquer, sem validação nova.
- [ ] A edição de pergunta já guarda na auditoria o antes e o depois, e as sugestões entram junto. A troca das sugestões do comentário vai para a auditoria (`edicao_de_sugestoes_do_comentario`), com o setor e o antes e o depois. Se o ticket 23 já estiver na `develop`, a ação entra no enum da consulta, com o setor como setor da ação.
- [ ] Os dados de demonstração ganham sugestões em algumas perguntas e no comentário de um setor.
- [ ] O plano registra as sugestões nas regras, nas rotas e no modelo de dados.
- [ ] Testes de integração: os limites das listas, a sugestão só na pergunta de 1 a 5, o escopo do gestor nas sugestões do comentário e as sugestões nas duas pesquisas.
- [ ] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Saber quais sugestões são mais usadas:** precisaria gravar a frase escolhida separada do texto.
- **Sugestões nas perguntas de texto livre.**
