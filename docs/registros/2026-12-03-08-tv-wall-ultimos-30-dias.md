# TV Wall com os últimos 30 dias

03/12/2026 · Agente (Claude Code)

> Correção sem ticket. A TV abria em dezembro com "Ainda não há respostas neste mês" na visão geral e no NPS por setor, e só os destaques tinham números. O resumo e o NPS por setor contavam o mês corrente, que no começo de cada mês ainda não tem respostas, e os destaques, os últimos 30 dias. Agora os três usam os 30 dias até hoje. O texto da tela muda no front (GabrielPittaBr/fhdod-satisfacao-web, branch `fix/tv-wall-ultimos-30-dias`).

## O que foi feito

- **`tvWallService.indicadores`:** o resumo (`mes`), o `npsPorSetor` e os `destaques` saem do mesmo período, os `DIAS_DOS_INDICADORES` (30) dias até hoje em Brasília, contando hoje, pela data do atendimento. A evolução continua com as 12 semanas. A constante `DIAS_DOS_DESTAQUES` virou `DIAS_DOS_INDICADORES`.
- **Contrato:** os campos não mudaram. As descrições do `mes` e do `npsPorSetor` dizem o período novo. `openapi.json` regenerado.
- **Testes:** em `tv-wall.test.ts`, o teste do mês corrente passou a conferir os 30 dias (de 26/10 a 24/11, com a resposta de 25/10 de fora), comparados com o `/dashboard/resumo` do mesmo período. O teste da virada do mês agora confere a janela andando à meia-noite de Brasília: em 01/12, o dia 01/11 sai, e a resposta de 30/11 continua na TV. Os dois testes falham com o service antigo.
- **Documentação:** o plano ("TV Wall"), o README e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Últimos 30 dias, e não o mês corrente | Com o mês corrente, toda TV fica vazia no dia 1 e mostra o NPS de poucas respostas nos primeiros dias. Os 30 dias deixam a amostra sempre do mesmo tamanho e usam a mesma janela que os destaques já usavam. Quem decidiu foi o dono do projeto, ao relatar o problema |
| O campo continua `mes` | O `AGENTS.md` ("Contrato com o front") não deixa renomear um campo. Só a descrição e o período mudaram |
| O `primeiroDiaDoMes` fica no `calendario.ts` | Não é mais usado pela TV, mas é uma regra de calendário testada e pequena, que o painel pode usar |

## Ferramentas e skills usadas

- Claude Code, com o navegador do app para reproduzir a TV vazia e conferir a correção.

## O que mudou em relação ao plano

- "TV Wall" dizia "NPS e total do mês". Agora diz os últimos 30 dias, com o motivo.

## Pendências e dúvidas

- O PR do front troca o subtítulo "Dezembro de 2026" por "Últimos 30 dias". Até ele entrar, a TV mostra os números dos 30 dias com o nome do mês.
