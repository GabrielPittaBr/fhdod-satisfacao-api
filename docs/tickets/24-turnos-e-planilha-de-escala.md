# 24 — Turnos oficiais e planilha de escala do hospital

**Issue:** [#49](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/49). O número não é o do ticket porque os números de 24 a 48 já eram issues ou pull requests.

**O que construir:** O hospital já tem uma planilha de escala que diz quem trabalhou em cada setor, em cada dia e turno. Cada avaliação já grava o setor, o dia e o turno do atendimento. Com as escalas no sistema, dá para cruzar os dois e saber quem estava atendendo quando o paciente foi atendido. Para isso, os turnos do sistema precisam ser os mesmos da planilha. Hoje o seed usa Manhã, Tarde e Noite como provisório, e o plano deixa em "Confirmar com o hospital" os turnos oficiais e o formato das planilhas de escala.

Este ticket precisa de alguém do time: é a conversa com o hospital e o registro do que for decidido. Ele destrava a importação das escalas (ticket 25) e a tela delas (ticket 23 do front, GabrielPittaBr/fhdod-satisfacao-web#37).

Nada de dado real no repositório: a planilha de verdade tem nomes de profissionais. Os exemplos em `docs/` usam só nomes inventados, e a planilha original não vai para o Git, para issues nem para PRs.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

- [x] Planilha de escala de um mês recebida do hospital, de pelo menos dois setores, e o nome de quem a mantém em cada setor. *Adaptado: o hospital ainda não mandou a planilha oficial. O time recebeu uma planilha simulada, de uma semana e dez setores, e decidiu com ela ([`escala-medica-simulada.xlsx`](../modelos/escala-medica-simulada.xlsx)). A oficial e quem a mantém em cada setor ficam pedidos ao hospital na homologação (ticket 20).*
- [x] Turnos oficiais combinados com o hospital: nome, início, fim e a sigla de cada um na planilha (como M, T e N), e o que fazer com o plantão que não bate com um turno, como o de 12 horas, das 7h às 19h, que cobre a manhã e a tarde. *Adaptado: decididos pelo time, com a planilha de referência: Manhã (07:00–13:00), Tarde (13:00–19:00) e Noite (19:00–07:00). Eles são achados pelo nome ou pela inicial (M, T, N). O plantão de 12 horas vale para cada turno que cobre por inteiro, e a importação propõe o ajuste se a planilha oficial trouxer outros horários.*
- [x] `docs/escalas.md` descreve o formato: as colunas; como aparecem o setor, o mês, o dia, o turno e o profissional (nome, função e registro no conselho, se houver); e o que muda de um setor para outro e de um mês para outro. Com um exemplo de dados inventados.
- [x] Decidido com o hospital se a importação lê a planilha como ela já é ou se o hospital passa a preencher um modelo padrão do sistema, como o plano prevê ("modelo padrão de planilha validado com o hospital"). O modelo, com dados inventados, fica em `docs/`. *Adaptado: decidido pelo time: a importação lê a planilha como o hospital a mantém. O modelo básico, para quem não tem planilha, é o [`escala-modelo.xlsx`](../modelos/escala-modelo.xlsx).*
- [x] Decidido com o hospital como o cruzamento vai ser usado: por equipe do plantão, o padrão, porque a pesquisa é anônima e não pergunta quem atendeu; ou também por profissional, o que pode precisar do aval do RH ou do jurídico do hospital. A regra B-06 dos requisitos continua valendo: o cruzamento não atribui nota a um profissional sem evidência. *Adaptado: decidido pelo time: por equipe do plantão. Notas por profissional ficam fora destes tickets e só com o aval do RH ou do jurídico do hospital.*
- [x] Os turnos do seed base e dos dados de demonstração passam a ser os oficiais. Se os turnos precisarem de um campo novo, como a sigla da planilha, ele entra no ticket 25. *Os horários do seed já eram os da planilha, e ele deixou de chamá-los de provisórios. A demonstração usa os turnos do seed. Não entra campo novo: o nome é a ligação com a planilha.*
- [x] Plano atualizado: em "Confirmar com o hospital", os turnos e o formato das escalas marcados; e as tabelas `escalas`, `profissionais`, `plantoes` e `resposta_vinculos` ajustadas ao formato, se ele pedir.
- [x] Ticket 25 revisado com o que foi decidido, antes de alguém pegá-lo. *Na issue [#50](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/50).*
