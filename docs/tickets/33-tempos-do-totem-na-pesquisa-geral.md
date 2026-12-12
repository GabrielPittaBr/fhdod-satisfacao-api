# 33 — Tempos do totem na pesquisa geral

**Issue:** [#73](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/73). O número não é o do ticket porque os números de 32 a 72 já eram issues ou pull requests.

**O que construir:** O front vai ganhar o totem da pesquisa geral (`/totem`, sem setor), para o tablet da recepção que atende todos os setores (ticket 26 de lá, GabrielPittaBr/fhdod-satisfacao-web#68). Hoje um aparelho desses só pode abrir o `/avaliar`, que não tem limite de tempo: se a pessoa começa a avaliação e vai embora, a tela fica parada para sempre, com as respostas dela à vista do próximo paciente.

Do lado da API falta pouco: a pesquisa geral precisa dizer os tempos do totem, como a pesquisa do setor já diz, para o front não fixar esses números no código. O envio e as gravações da pesquisa geral já aceitam `canal: 'TOTEM'`.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

- [x] `GET /publico/pesquisa` traz `totem: { reinicioSegundos, inatividadeSegundos }`, das mesmas configurações (`totem_reinicio_segundos` e `totem_inatividade_segundos`) e com o mesmo schema da pesquisa do setor (`GET /publico/setores/:slug/pesquisa`). Sem setores ativos, o campo vem do mesmo jeito.
- [x] A descrição do `Canal` no contrato deixa de dizer só "aparelho fixo do setor": o `TOTEM` vale também para o totem da pesquisa geral.
- [x] Teste de integração: a pesquisa geral traz os tempos do totem (os padrões e os gravados nas configurações), e uma avaliação da pesquisa geral com `canal: 'TOTEM'`, gravada aos poucos e concluída com a nota, fica com o canal `TOTEM` em todos os setores do lote.
- [x] O plano registra o totem da pesquisa geral (`/totem`) no fluxo da pesquisa e na tabela de telas do front, e diz que o hospital usa o link do totem, e nunca o `/avaliar`, nos aparelhos dele.
- [x] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Mudar os tempos do totem pelo painel**: entra com a tela de configurações da fase 2.
- **Fechar no servidor as avaliações abandonadas no meio**: elas já ficam gravadas como interrompidas (ticket 30) e aparecem no painel.

**Branch:** `feat/33-tempos-do-totem-na-pesquisa-geral`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
