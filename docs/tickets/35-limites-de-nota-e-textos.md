# 35 — Configurações: limites de nota, motivo e tamanho dos textos, sem reclassificar o passado

**Issue:** [#77](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/77). O número não é o do ticket porque os números de 34 a 75 já eram issues ou pull requests.

**O que construir:** O Super Admin passa a mudar, pelas rotas do ticket 34 ([#76](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/76)), as configurações que mexem nas avaliações: os limites de nota baixa e baixíssima, até qual nota de 1 a 5 a pesquisa pergunta o motivo e o tamanho máximo dos textos. A tela é o ticket 28 do front (GabrielPittaBr/fhdod-satisfacao-web#72).

**Regra já decidida: mudar um limite não reclassifica o passado.** Cada avaliação guarda os limites com que nasceu e é classificada por eles até o fim. Antes deste ticket, a classificação da avaliação era gravada, mas a de cada nota, no detalhe, era calculada com os limites de agora: depois de uma mudança, uma avaliação "Normal" podia mostrar uma nota "Baixa".

**Mudar estas configurações não é recomendado.** Quem muda precisa ter certeza do que está fazendo. O contrato diz isso, e a tela mostra o aviso em destaque, antes da mudança.

**Bloqueado por:** 34 — Configurações: tempos do totem pelo painel.

**Status:** done

**Vistoria** (11/12/2026: o time manteve as propostas da issue e pediu o aviso)

- [x] **Faixas permitidas**, sempre com a baixíssima menor que a baixa:

  | Configuração | Padrão | Faixa | Por quê |
  | --- | --- | --- | --- |
  | `nps_limite_baixa` | 6 | 1 a 8 | 9 e 10 são promotores e nunca contam como nota baixa |
  | `nps_limite_baixissima` | 2 | 0 a 7 | Abaixo do limite da baixa |
  | `escala_limite_baixa` | 3 | 2 a 4 | 5 (Muito bom) nunca é nota baixa |
  | `escala_limite_baixissima` | 1 | 1 a 3 | Abaixo do limite da baixa |
  | `escala_motivo_ate_nota` | 2 | 1 a 4 | Não se pergunta o que não foi bom a quem deu 5 |
  | `texto_limite_caracteres` | 500 | 200 a 1.000 | Cabe uma frase completa e ainda se lê num cartão |

- [x] **Quem está com a pesquisa aberta na hora da mudança** termina: a API confere pelo máximo da faixa (texto até 1.000, motivo até a nota 4), e a configuração só diz o que a pesquisa mostra.
- [ ] **O hospital concorda que os limites mudem pelo painel**, sabendo dos efeitos. Falta confirmar com ele antes de a tela chegar ao hospital.
- [ ] **Migration nos bancos que já têm avaliações.** Na demonstração pública, a consulta trouxe os padrões (6, 2, 3 e 1) em 11/12/2026. Falta conferir se há backup antes de aplicar.

**Critérios de aceite:**

- [x] Migration nova: `respostas` ganha os quatro limites da avaliação, obrigatórios, preenchidos nas linhas antigas com os valores de `configuracoes` (ou o padrão, na chave que faltar). Nenhuma `classificacao` gravada muda.
- [x] A avaliação nasce com os limites do momento da primeira resposta, e toda reclassificação dela (cada resposta, a nota, o envio com tudo e a pesquisa geral) usa esses, e não os de agora. Na pesquisa geral, cada avaliação usa os seus.
- [x] No `GET /respostas/:id`, a classificação de cada nota de 1 a 5 usa os limites da própria avaliação.
- [x] `GET` e `PATCH /configuracoes` ganham `notas` (os quatro limites e até qual nota perguntar o motivo) e `textos` (o tamanho máximo), no formato do ticket 34, com as faixas da vistoria. A baixíssima tem de ser menor que a baixa, conferido com o que já está gravado quando só uma delas vem no pedido: 400 no campo, com a explicação.
- [x] Duas mudanças ao mesmo tempo não deixam a baixíssima maior ou igual à baixa: a conferência e a gravação acontecem na mesma transação, com a tabela travada.
- [x] `GET /configuracoes/limites-de-nota`, para quem tem `dashboard:ver`: só os quatro limites. A Ajuda do painel explica o que é nota baixa a todos os perfis, e só o Super Admin lê o `GET /configuracoes`.
- [x] Quem está com a pesquisa aberta termina a avaliação, como a vistoria decidiu.
- [x] A auditoria registra as mudanças na ação `edicao_de_configuracoes`, com o nome de cada campo na leitura do `GET /auditoria`.
- [x] O `pnpm db:demo` grava os limites em cada avaliação e volta estas configurações para o padrão.
- [x] O contrato avisa, nas configurações e na mudança, que não é recomendado mudar e o que acontece com quem muda.
- [x] Testes: uma avaliação antiga não muda de classificação, nem no detalhe, depois de um limite mudar; uma avaliação começada antes e terminada depois usa os limites antigos do começo ao fim; a nova usa os novos; a migration preenche as linhas antigas; as faixas e a ordem entre baixa e baixíssima; duas mudanças ao mesmo tempo; os perfis de cada rota; e a pesquisa aberta durante a mudança.
- [x] O plano, os requisitos (RN-04, RN-18, RN-19 e RN-20), o modelo de dados, o mapeamento das consultas e o `AGENTS.md` registram que os limites ficam em cada avaliação. As descrições do contrato que citam os limites continuam certas.
- [x] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Reclassificar as avaliações antigas** com os limites novos.
- **Limites diferentes por setor.**
- **Promotores, neutros e detratores**: as faixas do NPS são do método e não mudam.
- **Avisar no dashboard em que dia os limites mudaram**: o registro de ações mostra a data.

**Branch:** `feat/35-limites-de-nota-e-textos`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
