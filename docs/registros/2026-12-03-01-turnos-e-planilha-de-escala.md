# Turnos e planilha de escala do hospital

03/12/2026 · Agente (Claude Code)

> Ticket [24](../tickets/24-turnos-e-planilha-de-escala.md), issue [#49](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/49). O ticket pedia a conversa com o hospital sobre os turnos e a planilha de escala. O hospital ainda não mandou a planilha oficial. O time recebeu uma planilha simulada como referência (a oficial "deve ser algo tipo essa, um pouco mais básica talvez") e decidiu como o sistema a lê: a planilha como o hospital a mantém, com os turnos e os setores do sistema acompanhando a planilha, sempre com aviso antes. Este ticket registra o formato e as regras em [`docs/escalas.md`](../escalas.md). A importação é o ticket 25 (issue [#50](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/50)), revisado com o que foi decidido.

## O que foi feito

- **`docs/escalas.md` (novo).** Tem as decisões e as abas e colunas da planilha, com os nomes de coluna aceitos. Traz as regras dos turnos, dos setores, dos profissionais e do período, e o vínculo da avaliação. Descreve a importação passo a passo, com a prévia e a confirmação, e os modelos. Tem um exemplo com dados inventados e o que muda de um setor para outro e de um mês para outro. Fecha com a privacidade, o que a leitura precisa tratar e as pendências.
- **`docs/modelos/` (novo).** Dois arquivos, só com dados inventados:
  - `escala-medica-simulada.xlsx`: a planilha de referência. As células são as do arquivo recebido; a estrutura foi corrigida para abrir no Excel sem reparo e no `exceljs` (ver "Decisões").
  - `escala-modelo.xlsx`: o modelo básico, para quem não tem planilha. A aba Escala tem as oito colunas mínimas, o cabeçalho fixo, o filtro, as listas dos dias e dos turnos e as 10 linhas do exemplo. A aba Leia-me tem o passo a passo.
- **Turnos.** Os do seed base já eram Manhã (07:00–13:00), Tarde (13:00–19:00) e Noite (19:00–07:00), os mesmos da planilha. Deixaram de ser provisórios. A constante virou `TURNOS_INICIAIS`, e os comentários e o nome do teste do seed dizem de onde eles vêm. Os dados de demonstração usam os turnos do seed base e leem os horários do banco, então não mudaram.
- **Plano.** Entraram:
  - a regra "Escalas" em "Regras de negócio atualizadas";
  - a linha dos turnos;
  - as tabelas `escalas`, `profissionais`, `plantoes` e `resposta_vinculos`, ajustadas ao formato;
  - as rotas de importação e confirmação, a lista da fase 2 e o risco "Escalas em formatos variados";
  - em "Confirmar com o hospital", os turnos e o formato das escalas marcados como decididos pelo time.
- **Documentos da entrega.**
  - `requisitos.md`: o glossário, a fase 2, a nota de B-06 e a seção 5, com uma linha nova para o formato da planilha.
  - `modelo-de-dados-e-requisitos.md`: o povoamento base e as tabelas da fase 2.
  - `AGENTS.md` e o README apontam para `docs/escalas.md`.
- **Ticket 25 revisado** na issue #50, antes de alguém pegá-lo (ver "O que mudou em relação ao plano").

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Ler a planilha como o hospital a mantém, uma só para o hospital inteiro, e não um modelo do sistema | É o pedido do time: "o sistema deve ler a planilha". A de referência é uma só para o hospital. O plano previa um "modelo padrão de planilha validado com o hospital". Ele ficou como o modelo básico, para quem não tem planilha |
| Turnos e setores acompanham a planilha, com prévia e confirmação | O time pediu para adequar os horários dos turnos e ajustar os setores com base na planilha, "sempre avisando antes". O envio só gera a prévia, e nada muda até a confirmação |
| Os turnos são achados pelo nome (sem diferença de maiúsculas e acentos) ou pela inicial, sem campo novo | A planilha de referência escreve `Manhã`, `Tarde` e `Noite`. A sigla que o ticket citava (M, T, N) vale como inicial, sem coluna nova em `turnos` |
| O horário de cada turno é o que mais aparece nas linhas dele, sem os plantões de mais de um turno | Assim uma linha digitada errado não muda o turno do hospital inteiro: ela só ganha um aviso |
| O plantão de 12 horas vale para cada turno que cobre por inteiro | O turno é o que o paciente escolhe na pesquisa. Um turno "Diurno" por cima da Manhã e da Tarde confundiria quem responde e os filtros do painel |
| O setor novo nasce desativado, ou é juntado a um que existe pela unidade da aba Setores | Um setor ativo sem perguntas apareceria vazio na pesquisa geral. Na referência, as sete especialidades do ambulatório são da unidade Ambulatório, que é um setor dos dados de demonstração |
| O setor que falta na planilha ganha um aviso, e só é desativado se a pessoa marcar | Desativar tira o setor da pesquisa dos pacientes. A referência não traz Internação, Raio-X, Laboratório nem Maternidade, que continuam atendendo |
| A linha com problema fica de fora, e o resto pode ser confirmado | O time pediu algo "simples e intuitivo": um erro de digitação não trava a escala do hospital inteiro. A prévia diz quantas linhas ficaram de fora e o que corrigir |
| A escala semanal vale a partir da data escolhida; a escala com datas vale só nos dias dela | A referência é um modelo semanal, que se repete. Com a coluna `Data`, o hospital pode mandar a escala de cada mês, se preferir |
| A avaliação da noite fica ligada aos dois plantões que tocam o dia | A avaliação guarda o dia e o turno, mas não a hora. Uma da madrugada de terça é da noite de segunda; uma das 20h de terça é da noite de terça |
| O cruzamento é só por equipe (`VINCULADA_EQUIPE`) | Segue a B-06: a pesquisa é anônima e não pergunta quem atendeu. Nota por profissional só com o aval do RH ou do jurídico e com uma evidência de quem atendeu |
| Só o Super Admin muda turnos e setores, e o Gestor importa só os setores dele | São as permissões de hoje (`turnos:gerenciar`, `setores:gerenciar` e `escalas:gerenciar` com o escopo), sem permissão nova |
| A cópia da planilha simulada tem a estrutura corrigida e as células iguais | O arquivo recebido pedia reparo no Excel, porque o filtro de cada aba repetia o da tabela. Ele também derrubava o `exceljs` 4.4.0, porque as tabelas tinham caminho absoluto. A cópia corrigida serve de caso de teste. O ticket 25 trata os caminhos absolutos na leitura, com um teste que monta o arquivo como veio |
| As tabelas da fase 2 foram ajustadas (detalhe abaixo) | Uma importação cobre vários setores e uma semana que se repete. O vínculo aponta para o plantão, que já tem o setor e o profissional |

O ajuste das tabelas da fase 2:

- `escalas`: sai o setor e o mês, e entram `vigente_desde`, o status e a prévia;
- `plantoes`: entram o setor e o dia da semana (ou a data), e sai a equipe;
- `resposta_vinculos`: saem a equipe e o profissional.

## Ferramentas e skills usadas

- Claude Code, que leu o ticket, a issue #50, o ticket do front (GabrielPittaBr/fhdod-satisfacao-web#37), o plano, os requisitos e a planilha simulada.
- `exceljs` 4.4.0, o mesmo da API. Leu a planilha, e foi aí que apareceu o erro dos caminhos absolutos. Também gerou o modelo básico, por um script fora do repositório.
- Python (`zipfile` e o XML das abas): leu a planilha sem o `exceljs` e contou os plantões por setor, dia e turno.
- Node com o `jszip`, já instalado pelo `exceljs`: corrigiu a estrutura da cópia, sem tocar nas células.
- Excel 16, pela automação do Windows: conferiu que os dois arquivos abrem sem pedir reparo e que as listas do modelo funcionam.

## Como foi verificado

- **Planilha simulada:** as células da cópia foram comparadas, aba por aba, com as do arquivo recebido, e são iguais. A cópia abre no Excel sem reparo e no `exceljs`.
- **Modelo básico:** foi aberto de volta no `exceljs`, que conferiu as colunas, o exemplo, o cabeçalho fixo, o filtro e as listas. No Excel, as listas dos dias e dos turnos funcionaram.
- **Os números do documento** saíram de um script rodado na cópia, não de conta à mão. São os 60 plantões, os 10 setores e os horários de cada turno. Também os 18, 30, 3 e 9 plantões da prévia e os dias de cada especialidade.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` e `pnpm build` passaram, com 673 testes em 57 arquivos. Nenhum teste novo: o código só mudou de nome e de comentários.

## O que mudou em relação ao plano

- **Não houve conversa com o hospital.** O ticket é `ready-for-human`. Ele pedia a planilha de um mês de dois setores, o nome de quem a mantém e as decisões combinadas com o hospital. O hospital ainda não mandou a planilha oficial, então o time decidiu com a planilha simulada que recebeu como referência. Os critérios foram marcados assim:
  - a planilha recebida é a simulada, de uma semana e dez setores, sem o nome de quem a mantém. A oficial e os nomes ficam pedidos ao hospital na homologação (ticket 20);
  - os turnos, o plantão de 12 horas, a leitura da planilha como ela é e o cruzamento por equipe foram decididos pelo time, e não combinados com o hospital. O plano e os requisitos dizem isso;
  - quando a oficial chegar, ela é conferida contra `docs/escalas.md`, e o que mudar entra nele e no ticket 25.
- **O formato mudou.** O plano previa um modelo padrão validado com o hospital e uma escala mensal por setor, com versão. Ficou a planilha do hospital, uma para todos os setores, semanal ou com datas. O modelo básico é só para quem não tem planilha.
- **Turnos e setores mudam pela importação**, o que o plano não previa. A prévia propõe ajustar horários, criar turnos, criar ou juntar setores e desativar os que faltam, e só o Super Admin aplica.
- **A planilha simulada foi corrigida** na cópia do repositório: a estrutura, não as células.
- **O ticket 25 foi revisado** na issue #50 com:
  - a importação sem setor e mês no envio, com a data de início na confirmação;
  - as mudanças de turnos e setores na prévia e o limite do Gestor;
  - a confirmação com as linhas com problema de fora;
  - os dois plantões da noite;
  - os caminhos absolutos das tabelas, com a planilha simulada como caso de teste;
  - as tabelas ajustadas.

## Pendências e dúvidas

- **A planilha oficial:** falta ela e o nome de quem a mantém em cada setor. Os dois são pedidos ao hospital na homologação (ticket 20). Se a oficial for mensal por setor, ou tiver outro formato, `docs/escalas.md` e o ticket 25 mudam antes da importação.
- **Front:** o ticket 23 do front (GabrielPittaBr/fhdod-satisfacao-web#37) ainda descreve a importação por setor e mês. Ele precisa da mesma revisão antes de alguém pegá-lo: a prévia com as mudanças de turnos e setores, a escolha de cada uma e a data de início.
- **Para o hospital:** se a escala real é semanal, como a de referência, ou se a oficial traz as datas do mês. As duas formas são aceitas.
- **Para o hospital:** notas por profissional, só com o aval do RH ou do jurídico e com uma evidência de quem atendeu.
