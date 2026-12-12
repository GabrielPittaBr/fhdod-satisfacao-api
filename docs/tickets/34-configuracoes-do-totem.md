# 34 — Configurações: tempos do totem pelo painel

**Issue:** [#76](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/76). O número não é o do ticket porque os números de 34 a 75 já eram issues ou pull requests.

**O que construir:** Os tempos do totem já ficam na tabela `configuracoes` e a pesquisa já os lê de lá (`totem_reinicio_segundos` e `totem_inatividade_segundos`), mas ninguém consegue mudá-los sem mexer no banco. Este ticket abre as rotas de configurações, que o plano deixou para a fase 2, começando pelos dois tempos do totem. A tela é o ticket 27 do front (GabrielPittaBr/fhdod-satisfacao-web#71).

Os tempos só mudam o comportamento do aparelho: nenhuma avaliação gravada e nenhum indicador dependem deles. Os limites de nota, até qual nota perguntar o motivo e o tamanho dos textos mexem nas avaliações e ficam no ticket 35 ([#77](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/77)), que precisa de vistoria antes.

A tabela, os valores padrão (`CONFIGURACOES_PADRAO`), a leitura (`lerConfiguracoes`) e a permissão `configuracoes:gerenciar`, só do Super Admin, já existem.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

- [x] Módulo novo `src/modules/configuracoes/`, com os arquivos de todo módulo. As duas rotas passam por `authenticate` → `authorize('configuracoes:gerenciar')`: Gestor, Ouvidoria e Visualizador recebem 403.
- [x] `GET /configuracoes` devolve `totem.reinicioSegundos` e `totem.inatividadeSegundos`, cada um como `{ valor, padrao, minimo, maximo }`. O front mostra as faixas e o padrão a partir daí, sem repeti-los no código. Sem a linha no banco, `valor` é o padrão.
- [x] `PATCH /configuracoes` recebe só o que muda, como `{ "totem": { "reinicioSegundos": 12 } }`, e responde com o mesmo formato do `GET`. Os valores são inteiros dentro da faixa: reinício de 10 a 15 s, a faixa do plano, e tempo sem toque de 30 a 300 s, faixa nova, que entra no plano. Fora dela, 400 `VALIDACAO` no campo (`totem.reinicioSegundos`), com a faixa na mensagem. Corpo vazio ou com campo desconhecido também dá 400.
- [x] As faixas ficam ao lado dos padrões, em `src/shared/constants/configuracoes.ts`, e são a única fonte para a validação e para o `GET`.
- [x] A gravação e a auditoria vão numa transação só: ação nova `edicao_de_configuracoes`, entidade `configuracoes`, `entidadeId` nulo, sem setor, com `dados: { antes, depois }` só dos campos que mudaram, e `atualizado_por_id` preenchido. Mandar o valor que já vale responde 200, sem gravar nada e sem linha na auditoria.
- [x] A ação nova entra em `ACOES_DA_AUDITORIA`, na leitura do `GET /auditoria` (`auditoria.leitura.ts`, com o nome e os segundos de cada campo) e na linha da tabela `auditoria`, no modelo de dados do plano.
- [x] A mudança aparece na abertura seguinte da pesquisa do setor (`GET /publico/setores/:slug/pesquisa`) e da geral (`GET /publico/pesquisa`), sem reiniciar a API.
- [x] O `pnpm db:demo` volta os dois tempos para o padrão, como já faz com as sugestões do comentário: na demonstração pública, qualquer visitante entra como Super Admin.
- [x] Testes de integração: leitura com e sem as linhas no banco; mudança de um campo sem tocar no outro; as pontas das faixas, logo fora delas, número quebrado, texto, corpo vazio e campo desconhecido; 403 dos outros três perfis e 401 sem login; a auditoria com o antes e o depois; nenhuma linha quando nada muda; e os tempos novos nas duas pesquisas públicas.
- [x] O plano tira da fase 2 a parte entregue do `GET, PATCH /configuracoes` e registra a faixa nova. Os requisitos ganham o RF da tela de configurações, e o RN-18 passa a dizer o que já dá para mudar pelo painel. `AGENTS.md`, modelo de dados e arquitetura atualizados no que mudar.
- [x] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Limites de nota, motivo e tamanho dos textos**: ticket 35 (#77).
- **Texto da pergunta de 0 a 10 e sugestões do comentário**: já mudam em Perguntas (`/pergunta-nps` e `/sugestoes-do-comentario`) e continuam lá.
- **Os 10 segundos do aviso "Ainda está aí?"**: são fixos no front.
- **Tempos diferentes por setor ou por aparelho**: os mesmos valem para todos os totens.

**Branch:** `feat/34-configuracoes-do-totem`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
