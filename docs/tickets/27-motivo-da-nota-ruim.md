# 27 — Motivo da nota ruim nas perguntas de 1 a 5

**Issue:** [#52](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/52). O número não é o do ticket porque os números de 27 a 51 já eram issues ou pull requests.

**O que construir:** Quando a pessoa marca "Muito ruim" (1) ou "Ruim" (2) numa pergunta de rostinhos, a pesquisa passa a perguntar o motivo, numa caixa de texto que dá para pular (ticket 18 do front, GabrielPittaBr/fhdod-satisfacao-web#32). A API recebe o motivo junto com a nota, grava no item da resposta e o mostra no painel e na planilha de respostas.

Vale só para as perguntas de 1 a 5 (`ESCALA_1_5`). O NPS de 0 a 10, as perguntas de sim ou não, as de múltipla escolha e as de texto livre continuam como estão.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** in-progress

**Critérios de aceite:**

- [ ] Configuração nova `escala_motivo_ate_nota`, com padrão 2: até essa nota, a pesquisa pergunta o motivo. Fica em `src/shared/constants/configuracoes.ts`, como os outros limites, e na tabela "Configurações do sistema" do plano.
- [ ] A pesquisa do setor (`GET /publico/setores/:slug/pesquisa`) e a pesquisa geral (`GET /publico/pesquisa`) dizem, em cada pergunta de 1 a 5, até qual nota perguntar o motivo (`motivo: { ateNota: 2 }`, e `null` nos outros tipos). Assim o front não decide sozinho o que é nota ruim, e os limites de nota baixa continuam fora da pesquisa.
- [ ] Os dois envios (`POST /publico/setores/:slug/respostas` e `POST /publico/respostas`) aceitam `motivo` em cada item: texto opcional, só em item de 1 a 5 com nota até o limite, sem os espaços das pontas, não vazio e até o `textoLimiteCaracteres`. Fora disso, 400 com o problema em `itens.N.motivo` (no envio geral, em `setores.N.itens.M.motivo`).
- [ ] `resposta_itens` ganha a coluna `motivo` (texto, nula). A classificação continua só pelas notas: o motivo não muda nada nela.
- [ ] `GET /respostas/:id` traz o motivo de cada item, e a lista (`GET /respostas`) ganha `temMotivo`, como o `temComentario`.
- [ ] A planilha de respostas (`/exportacoes/respostas.xlsx`) ganha a coluna "Motivo" na aba Itens.
- [ ] O motivo é texto do paciente, como o comentário: nunca vai para a TV, para os logs nem para o PDF do resumo, e só aparece para quem vê as respostas (`respostas:ver`), no escopo de sempre.
- [ ] Os dados de demonstração ganham alguns motivos inventados.
- [ ] O plano registra a regra nova em "Regras de negócio atualizadas", no fluxo da pesquisa (etapa 3) e no modelo de dados.
- [ ] Testes de integração dos dois envios: aceita o motivo até o limite; recusa o motivo em nota acima do limite, em outro tipo de pergunta, vazio ou longo demais. E testes do detalhe, da lista e da planilha.
- [ ] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Sugestões de resposta** no motivo: ticket 28.
- **Motivos no dashboard**, como um bloco com os motivos mais recentes de cada setor: vira outro ticket, se o hospital quiser.
