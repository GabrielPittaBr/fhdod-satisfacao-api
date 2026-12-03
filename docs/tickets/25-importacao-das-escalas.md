# 25 — Importação das escalas e quem estava no plantão

**Issue:** [#50](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/50). O número não é o do ticket porque os números de 25 a 49 já eram issues ou pull requests.

**O que construir:** O formato foi decidido no ticket 24 e está em [`docs/escalas.md`](../escalas.md). Com ele, a API lê a planilha de escala que o hospital já mantém, uma só para o hospital inteiro, e liga cada avaliação aos plantões do mesmo setor, dia e turno. É a "importação de escalas e vínculo com equipes" da fase 2. As tabelas são `escalas`, `profissionais`, `plantoes` e `resposta_vinculos`, como o plano as deixou no ticket 24. Importam o Super Admin e o Gestor, nos seus setores (`escalas:gerenciar`, que já está no mapa de permissões).

A importação tem duas etapas e nunca muda nada sem avisar. O envio devolve uma prévia, e só a confirmação ajusta os turnos e os setores e grava a escala. Os turnos e os setores do sistema acompanham a planilha. A prévia pode propor ajustar o horário de um turno ou criar um turno; criar um setor, ou juntá-lo a um que já existe; e desativar o setor que não aparece na planilha. Quem importa escolhe o que aplicar.

O hospital ainda não mandou a planilha oficial. O formato é o da planilha simulada de [`docs/modelos/`](../modelos/). Se a oficial chegar antes deste ticket e for diferente, `docs/escalas.md` e este ticket mudam primeiro.

A pesquisa é anônima e não pergunta quem atendeu. Por isso a avaliação fica ligada à equipe do plantão, nunca a um profissional sozinho (regra B-06 dos requisitos). A tela fica no ticket 23 do front (GabrielPittaBr/fhdod-satisfacao-web#37), que precisa da mesma revisão.

**Fora deste ticket:**

- **Notas por plantão, equipe e profissional no dashboard** (`GET /dashboard/equipes`, no plano): vira outro ticket, depois que houver escalas importadas.
- **`VINCULADA_PROFISSIONAL`:** só com uma evidência de quem atendeu, como uma pergunta "Quem atendeu você?", que a pesquisa não tem.
- **Trocas, folgas e faltas:** não estão na planilha, e o vínculo diz quem estava escalado.

**Bloqueado por:** [#49](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/49) Turnos oficiais e planilha de escala do hospital (ticket 24, concluído).

**Status:** in-progress

**Critérios de aceite:**

- [ ] Migration com as tabelas do plano, como o ticket 24 as ajustou: `escalas` com `vigente_desde`, a situação (`RASCUNHO` até a confirmação) e a prévia em JSONB; `plantoes` com o setor, o turno e o dia da semana (1 a 7) ou a data; `resposta_vinculos` com a resposta, o plantão e o status. Os turnos não ganham campo novo: são achados pelo nome ou pela inicial.
- [ ] `GET /escalas/modelo.xlsx` (`escalas:gerenciar`): o modelo básico de `docs/modelos/escala-modelo.xlsx`, sem as linhas do exemplo.
- [ ] `POST /escalas/importar` (`escalas:gerenciar`) recebe o `.xlsx` e devolve a prévia, como na seção 8 de `docs/escalas.md`:
  - lê com o `exceljs` depois de trocar o caminho absoluto das tabelas pelo relativo. A planilha simulada veio assim, e o `exceljs` 4.4.0 não a abre;
  - acha a aba da escala e as colunas pelo nome da primeira linha, sem diferença de maiúsculas, acentos e espaços. Aceita os sinônimos da seção 2 (`Médico responsável` ou `Profissional`, `Especialidade` ou `Função`, `Término` ou `Fim`). Lê as abas Médicos e Setores, se existirem;
  - aceita o horário como texto (`07:00`) ou como hora do Excel;
  - devolve os plantões por setor e turno, os profissionais novos e os que já existem, as mudanças propostas nos turnos e nos setores e os problemas de cada linha, com o número da linha;
  - guarda a prévia como rascunho, que não vale para nada até ser confirmado;
  - dá 400 para um arquivo que não é `.xlsx`, que passa do tamanho máximo ou que não tem as colunas obrigatórias.
- [ ] Turnos na prévia (seção 3): o horário de cada turno é o que mais aparece nas linhas dele, e, se for diferente do sistema, a prévia propõe o ajuste; o plantão de mais de um turno vale para cada turno que cobre por inteiro (das 07:00 às 19:00, Manhã e Tarde); o turno que o sistema não tem vale pelo horário, ou vira a proposta de um turno novo.
- [ ] Setores na prévia (seção 4): o setor da planilha que o sistema não tem vira uma proposta, de criá-lo desativado ou juntá-lo a um setor que existe, sugerido pela unidade da aba Setores; o setor do sistema que não está na planilha ganha um aviso e a opção de desativar, que não vem marcada.
- [ ] Só o Super Admin recebe as propostas de turnos e setores. A prévia do Gestor tem só as linhas dos setores dele, e as outras ficam de fora, com um aviso.
- [ ] `POST /escalas/:id/confirmar` (`escalas:gerenciar` + escopo) recebe as mudanças escolhidas e, na escala semanal, a data de início (o padrão é hoje). Aplica tudo numa transação só: turnos, setores, profissionais, plantões e vínculos. As linhas com problema ficam de fora, e o resto é gravado. Importar de novo cria outra escala, sem apagar a anterior. Para cada setor, dia e turno, vale a confirmada mais recente que cobre aquele dia.
- [ ] `GET /escalas` (`escalas:gerenciar` + escopo): as escalas importadas, com a data de início, os setores, quem importou e quando, e a situação.
- [ ] Cada avaliação fica ligada aos plantões do setor, do dia e do turno dela: `VINCULADA_EQUIPE`, com um vínculo por plantão, ou `NAO_VINCULADA`, quando não há plantão. A avaliação da noite fica ligada ao plantão da noite da véspera e ao do próprio dia (seção 6). O vínculo vale também para a avaliação que chega depois, e é refeito quando outra escala passa a valer naqueles dias.
- [ ] `GET /respostas/:id` traz quem estava no plantão (nome e função de cada profissional) quando há escala, no escopo de sempre. A TV, a pesquisa, o PDF do resumo e o log nunca mostram nomes de profissionais.
- [ ] Auditoria: a importação e a confirmação entram no enum da consulta (`ACOES_DA_AUDITORIA`, do ticket 23), com os setores da escala como setores da ação e com a data de início. O ajuste e a criação de turnos e setores gravam, na mesma transação, as ações que já existem: `edicao_de_turno`, `criacao_de_turno`, `criacao_de_setor` e `alteracao_de_status_de_setor`.
- [ ] Os dados de demonstração ganham uma escala inventada, como o exemplo da seção 10 (Internação e Pronto Atendimento).
- [ ] Testes de integração: a importação do modelo básico e da planilha simulada, também com os caminhos absolutos, como ela veio, e os sinônimos das colunas; as propostas da prévia (turno com outro horário, turno novo, setor novo e setor que falta); os problemas das linhas e a confirmação sem elas, e o plantão de 12 horas; a escala nova que passa a valer; os vínculos (com plantão, sem plantão, a noite e a avaliação que chega depois); o escopo do Gestor e o 403 de quem não tem `escalas:gerenciar`.
- [ ] Plano atualizado com as rotas de escalas fora da fase 2 e a regra do vínculo, e `docs/escalas.md` conferido contra o que foi construído. `openapi.json` regenerado e registro da entrega.
