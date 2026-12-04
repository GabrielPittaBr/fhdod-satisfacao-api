# 26 — Exclusão de telas de TV

**Issue:** [#51](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/51). O número não é o do ticket porque os números de 26 a 50 já eram issues ou pull requests.

**O que construir:** Hoje uma tela de TV só pode ser desativada. Ela para de abrir na TV, mas continua na lista de Telas de TV para sempre, e a lista acumula telas de teste e links que vazaram. Este ticket deixa o Super Admin excluir uma tela.

Setores, perguntas, categorias e usuários nunca são apagados, porque o histórico das respostas aponta para eles. A tela de TV não está no histórico de nada: pode sair do banco de verdade. O botão fica no ticket 17 do front (GabrielPittaBr/fhdod-satisfacao-web#31).

**Fora deste ticket:** excluir várias telas de uma vez, ou desfazer uma exclusão.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

- [x] `DELETE /tv-telas/:id` (`tvwall:gerenciar`) apaga a tela, ativa ou desativada, e devolve 204. Tela inexistente dá 404, com a mensagem de hoje.
- [x] O link da tela excluída para na consulta seguinte da TV, com o mesmo 401 da tela desativada ("Esta tela não está ativa.").
- [x] A exclusão vai para a auditoria na mesma transação (`exclusao_de_tela_de_tv`). Como a linha da tela deixa de existir, `dados` guarda o nome, se ela estava ativa, quando foi criada e o último acesso. Se o ticket 23 já estiver na `develop`, a ação entra no enum da consulta, sem setor. *O ticket 23 já estava: a ação entrou no enum e no registro de ações, que mostra o nome da tela excluída.*
- [x] Testes de integração: exclusão de tela ativa e de tela desativada, 404, 403 sem `tvwall:gerenciar`, 401 para o token da tela excluída e a linha da auditoria.
- [x] O plano ganha a `DELETE /tv-telas/:id` na tabela de endpoints, e o modelo de dados (no plano e no comentário do `schema.prisma`) diz que a tela de TV é a exceção ao "nada é apagado de verdade".
- [x] `openapi.json` regenerado e registro da entrega.
