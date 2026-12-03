# Escalas: a planilha do hospital e a importação

Como é a planilha de escala do hospital, como o sistema a lê e o que ele faz com ela. Com a escala no sistema, cada avaliação fica ligada à equipe que estava no plantão do setor, no dia e no turno do atendimento (B-06, em [`requisitos.md`](requisitos.md)). As decisões são do [ticket 24](tickets/24-turnos-e-planilha-de-escala.md); a importação é o ticket 25 da API, e a tela, o ticket 23 do front ([fhdod-satisfacao-web#37](https://github.com/GabrielPittaBr/fhdod-satisfacao-web/issues/37)).

> [!IMPORTANT]
> **Situação em 03/12/2026:** o hospital ainda não mandou a planilha oficial. O formato abaixo é o da planilha simulada que o time recebeu como referência: a oficial "deve ser algo assim, talvez mais básica". Quando ela chegar, é conferida contra este documento. A importação foi pensada para aceitar as diferenças mais prováveis (colunas em outra ordem, nomes parecidos, outros horários) e para avisar antes de mudar qualquer coisa.

## 1. O que foi decidido

| Assunto | Decisão | Por quê |
| --- | --- | --- |
| Qual planilha | A importação lê a planilha como o hospital a mantém, uma só para o hospital inteiro. Ninguém é obrigado a usar um modelo do sistema; quem não tem planilha começa pelo modelo básico (seção 9) | O hospital já mantém a escala, e o sistema deve ler a planilha dele, não pedir outra |
| Turnos | Os turnos do sistema seguem os da planilha. Hoje são Manhã (07:00–13:00), Tarde (13:00–19:00) e Noite (19:00–07:00) | São os horários da planilha de referência e os mesmos do seed. Se a planilha do hospital trouxer outros, a importação propõe o ajuste |
| Plantão de 12 horas | Vale para cada turno que ele cobre por inteiro: das 07:00 às 19:00, Manhã e Tarde | O turno continua sendo o que o paciente escolhe na pesquisa. Um turno "Diurno" por cima da Manhã e da Tarde confundiria quem responde |
| Setores | Setor da planilha que o sistema não tem: a prévia propõe criá-lo ou juntá-lo a um setor que já existe. Setor do sistema que não está na planilha: a prévia avisa e deixa desativar | O sistema acompanha a planilha nos dois sentidos, mas nunca sem avisar |
| Avisar antes | O envio não muda nada: a API devolve uma prévia, e só a confirmação ajusta turnos e setores e grava a escala | Uma planilha errada não estraga nada, e quem importa vê cada mudança antes |
| Período | A escala semanal vale a partir da data escolhida na importação, até a próxima. Uma escala com datas vale só nos dias dela | A planilha de referência é um modelo semanal, que se repete toda semana |
| Cruzamento | Por equipe do plantão: a avaliação fica ligada a quem estava escalado no setor, no dia e no turno, e nunca a um profissional sozinho | A pesquisa é anônima e não pergunta quem atendeu (B-06). Notas por profissional só com o aval do RH ou do jurídico do hospital, fora destes tickets |

## 2. A planilha

A planilha de referência ([`modelos/escala-medica-simulada.xlsx`](modelos/escala-medica-simulada.xlsx)) tem quatro abas, cada uma com o cabeçalho na primeira linha:

| Aba | O que tem | A importação |
| --- | --- | --- |
| Escala semanal | Uma linha por profissional, dia da semana, turno e setor: 60 linhas, 10 setores | Lê. É a única aba obrigatória |
| Médicos | Nome, registro no conselho (CRM), especialidade e vínculo de cada médico: 17 médicos | Lê, se existir: completa o registro de quem está na escala |
| Setores | Setor, unidade, descrição e funcionamento previsto | Lê, se existir: a unidade sugere o setor do sistema, e a descrição vai para o setor criado |
| Leia-me | Para que serve a planilha e os horários dos turnos | Ignora |

### Colunas da escala

| Coluna | Obrigatória | Como aparece | O que a importação faz |
| --- | --- | --- | --- |
| Dia da semana | Sim, ou a Data | `Segunda-feira` a `Domingo` | Acha o dia; aceita também `Segunda`, `seg` e sem acento |
| Turno | Sim | `Manhã`, `Tarde` ou `Noite` | Acha o turno do sistema (seção 3) |
| Início e Término | Sim | `07:00`, `13:00`, `19:00` | Confere com o horário do turno. Término antes do início passa da meia-noite |
| Setor | Sim | `Pronto Atendimento`, `UTI Adulto` | Acha o setor do sistema (seção 4) |
| Médico responsável | Sim | `Dra. Helena Martins` | O profissional do plantão (seção 5) |
| Especialidade | Não | `Medicina de emergência` | A função do profissional no plantão |
| Local de atendimento, Sala / posto, Vagas estimadas e Observações | Não | Texto livre; as vagas só no ambulatório, com `—` nos plantões | Ignora |

A importação acha cada coluna pelo nome da primeira linha, sem diferença de maiúsculas, acentos e espaços, em qualquer ordem. Aceita também os nomes do modelo básico (`Profissional`, `Função`, `Registro` e `Fim`), e coluna a mais é ignorada. No lugar do dia da semana pode vir a `Data` (`dd/mm/aaaa`), para uma escala com os dias do mês.

### Abas Médicos e Setores

| Aba | Colunas | Uso |
| --- | --- | --- |
| Médicos | Nome do médico, Registro fictício (`CRM-RS 000001`), Especialidade, Vínculo na escala (`Corpo clínico` ou `Equipe de plantão`) | Ligada à escala pelo nome. O registro vai para o profissional; o vínculo é ignorado |
| Setores | Setor, Unidade (`Ambulatório`, `Centro Cirúrgico`, `Pronto atendimento`, `Unidade de Terapia Intensiva`), Descrição, Funcionamento previsto (`Segunda a sexta`) | A unidade sugere a que setor do sistema o setor da planilha pertence; a descrição vai para o setor criado |

## 3. Turnos

| Turno | Início | Fim | Na planilha de referência |
| --- | --- | --- | --- |
| Manhã | 07:00 | 13:00 | `Manhã`, das `07:00` às `13:00` |
| Tarde | 13:00 | 19:00 | `Tarde`, das `13:00` às `19:00` |
| Noite | 19:00 | 07:00 | `Noite`, das `19:00` às `07:00` do dia seguinte |

- **Pelo nome:** sem diferença de maiúsculas e acentos (`manha` é a Manhã). A inicial também vale (`M`, `T`, `N`), quando só um turno começa com ela. Os turnos não precisam de campo novo: o nome é a ligação com a planilha.
- **Horários pela planilha:** o horário de cada turno é o que mais aparece nas linhas dele, sem contar os plantões que cobrem mais de um turno. Se for diferente do sistema, a prévia avisa ("Na planilha, a Manhã vai das 07:00 às 12:00; no sistema, das 07:00 às 13:00") e propõe ajustar o turno. Uma linha com um horário diferente do resto ganha só um aviso.
- **Plantão de mais de um turno:** a linha vale para cada turno que o horário dela cobre por inteiro, já com os horários ajustados. Das 07:00 às 19:00, Manhã e Tarde; das 19:00 às 07:00, a Noite; das 07:00 às 07:00, os três. Vale qualquer nome no turno da linha, como `Manhã` ou `Plantão 12h`.
- **Turno que o sistema não tem:** a linha vale pelo horário, se ele cobrir um turno inteiro. Se não cobrir, a prévia propõe criar o turno com o nome e o horário da planilha, ou deixar as linhas dele de fora. Um turno novo aparece na pesquisa, para o paciente escolher.
- **Quem ajusta:** só o Super Admin, que tem `turnos:gerenciar`. O ajuste e a criação vão para o registro de ações, como nos cadastros (`edicao_de_turno` e `criacao_de_turno`).

## 4. Setores

- **Pelo nome:** sem diferença de maiúsculas, acentos e espaços (`Pronto atendimento` é o Pronto Atendimento).
- **Setor que o sistema não tem:** a prévia mostra o setor, quantas linhas ele tem e três escolhas: criar o setor, juntar as linhas a um setor que já existe ou deixá-las de fora. Se a aba Setores dá a ele uma unidade com o nome de um setor do sistema (Cardiologia, unidade Ambulatório), a sugestão é juntar a esse setor; senão, criar. O setor criado ganha o nome e a descrição da planilha e o slug tirado do nome, e nasce desativado: entra na pesquisa quando o Super Admin cadastrar as perguntas e ativá-lo.
- **Setor do sistema que não está na planilha:** a prévia avisa ("Raio-X não aparece na planilha"). Ele continua com a escala que já tinha, ou sem escala, e as avaliações dele sem escala ficam sem vínculo. Dá para marcar "desativar" em cada um. O padrão é manter, porque desativar tira o setor da pesquisa dos pacientes; o histórico dele continua.
- **Quem ajusta:** só o Super Admin (`setores:gerenciar`), com cada mudança no registro de ações. O Gestor importa só as linhas dos setores dele: as outras ficam de fora, com um aviso, e a prévia dele não propõe mudanças em setores nem em turnos.

Com os dados de demonstração, a planilha de referência daria esta prévia:

| Setor da planilha | Linhas | Sugestão |
| --- | --- | --- |
| Pronto Atendimento | 18 | Já existe |
| Clínica Médica, Cardiologia, Ortopedia, Pediatria, Ginecologia, Neurologia e Dermatologia (unidade Ambulatório) | 30 | Juntar ao Ambulatório |
| Cirurgia Geral (unidade Centro Cirúrgico) | 3 | Criar, desativado |
| UTI Adulto (unidade Unidade de Terapia Intensiva) | 9 | Criar, desativado |
| Internação, Raio-X e Laboratório | — | Não aparecem na planilha: manter (padrão) ou desativar. A Maternidade, já desativada, e o Ambulatório, que recebe as linhas, não entram no aviso |

## 5. Profissionais

- **De onde vem cada dado:** o nome, da coluna do médico (ou `Profissional`); a função, da especialidade (ou `Função`); o registro, da aba Médicos, pelo nome, ou de uma coluna `Registro`.
- **A mesma pessoa:** numa nova importação, o profissional já cadastrado é achado pelo registro, quando os dois têm, ou pelo nome, sem diferença de maiúsculas e acentos. A prévia separa os novos dos que já existem.
- **Linha sem nome:** problema da linha, que fica de fora.
- **Quem vê os nomes:** só quem tem `escalas:gerenciar` (a tela das escalas) e `respostas:ver` (o detalhe da avaliação, em "Quem estava no plantão"), no escopo de sempre. Nunca a TV, a pesquisa, o PDF do resumo ou o log.

## 6. Período

- **Escala semanal** (coluna Dia da semana, como a de referência): a semana se repete. Na importação, a pessoa escolhe a partir de quando ela vale (o padrão é hoje), e ela vale até outra importação dos mesmos setores.
- **Escala com datas** (coluna Data): cada linha vale só no seu dia.
- **Vale a mais nova:** para cada setor, dia e turno, vale a importação confirmada mais recente que cobre aquele dia. A anterior não se apaga: as avaliações de antes da data de início continuam ligadas a ela.
- **A noite:** o plantão é do dia em que começa (a Noite de segunda vai das 19:00 de segunda às 07:00 de terça). A avaliação guarda o dia e o turno, mas não a hora. Por isso, a avaliação de uma noite fica ligada aos dois plantões que tocam aquele dia: o da véspera, que pega a madrugada, e o do próprio dia.
- **Trocas, folgas e faltas** não estão na planilha: o vínculo diz quem estava escalado, não quem veio trabalhar.

## 7. O vínculo da avaliação

```mermaid
flowchart LR
    av["Avaliação<br/>setor + dia + turno"] --> esc{"Escala que vale<br/>naquele dia"}
    esc -->|"plantões do setor,<br/>do dia e do turno"| eq["VINCULADA_EQUIPE<br/>um vínculo por plantão"]
    esc -->|"nenhum plantão"| nao["NAO_VINCULADA"]
```

- O vínculo é feito na confirmação da escala, para as avaliações que ela cobre, e na hora, para a avaliação que chega depois. Uma importação nova refaz os vínculos dos dias dela.
- Sem escala que cubra o dia (antes da data de início, ou num setor que nenhuma escala tem), a avaliação fica sem vínculo nenhum, e o detalhe dela não mostra a equipe.
- `VINCULADA_PROFISSIONAL` fica de fora: só com uma evidência de quem atendeu, como uma pergunta "Quem atendeu você?", que a pesquisa não tem.

## 8. A importação, passo a passo

```mermaid
flowchart LR
    env["Enviar a planilha<br/>.xlsx"] --> pre["Prévia<br/>nada muda ainda"]
    pre -->|"escolher o que aplicar<br/>e a data de início"| conf["Confirmar"]
    pre -->|"planilha errada"| cor["Corrigir e<br/>enviar de novo"]
    conf --> fim["Turnos e setores ajustados,<br/>escala gravada,<br/>avaliações ligadas"]
```

A prévia diz, em frases curtas:

1. **O resumo:** quantos plantões, por setor e turno, e quantos profissionais são novos e quantos já existem.
2. **As mudanças propostas**, cada uma com a escolha de aplicar ou não: ajustar o horário de um turno, criar um turno, criar um setor (ou juntá-lo a outro) e desativar um setor que não está na planilha.
3. **Os problemas das linhas**, com o número da linha e o que corrigir: sem profissional, dia ou horário que não se lê, setor deixado de fora, turno que não existe e não vai ser criado. A linha com problema fica de fora, a prévia diz quantas são, e o resto pode ser confirmado: um erro de digitação não trava a escala do hospital inteiro.
4. **A data de início**, na escala semanal.

A confirmação aplica as mudanças escolhidas e grava a escala numa transação só: turnos, setores, profissionais, plantões e vínculos. Se algo falhar, nada fica pela metade.

## 9. Modelos

Em [`docs/modelos/`](modelos/), os dois com dados inventados:

| Arquivo | O que é |
| --- | --- |
| [`escala-medica-simulada.xlsx`](modelos/escala-medica-simulada.xlsx) | A planilha de referência, recebida em 03/12/2026: as quatro abas da seção 2, com nomes e registros fictícios. As células são as do arquivo recebido, sem nenhuma mudança; a estrutura foi corrigida para abrir no Excel e no `exceljs` (seção 12). É o caso de teste do formato do hospital |
| [`escala-modelo.xlsx`](modelos/escala-modelo.xlsx) | O modelo básico, para quem não tem planilha: a aba Escala, com as oito colunas mínimas (Dia da semana, Turno, Início, Término, Setor, Profissional, Função e Registro), as listas dos dias e dos turnos e o exemplo da seção 10; e a aba Leia-me, com o passo a passo. O `GET /escalas/modelo.xlsx`, do ticket 25, devolve o mesmo modelo sem as linhas do exemplo |

## 10. Exemplo

Duas semanas de exemplo cabem em poucas linhas, porque a escala semanal se repete. O exemplo do modelo básico, com nomes e registros inventados e os setores dos dados de demonstração:

| Dia da semana | Turno | Início | Término | Setor | Profissional | Função | Registro |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Segunda-feira | Manhã | 07:00 | 13:00 | Internação | Carla Menezes | Enfermeira | COREN-RS 000101 |
| Segunda-feira | Manhã | 07:00 | 13:00 | Internação | Tiago Lemos | Técnico de enfermagem | COREN-RS 000102 |
| Segunda-feira | Tarde | 13:00 | 19:00 | Internação | Paula Rezende | Enfermeira | COREN-RS 000103 |
| Segunda-feira | Noite | 19:00 | 07:00 | Internação | Sérgio Damasceno | Enfermeiro | COREN-RS 000104 |
| Segunda-feira | Manhã | 07:00 | 19:00 | Pronto Atendimento | Rodrigo Pires | Médico plantonista | CRM-RS 000201 |
| Segunda-feira | Noite | 19:00 | 07:00 | Pronto Atendimento | Fernanda Kuhn | Médica plantonista | CRM-RS 000202 |
| Terça-feira | Manhã | 07:00 | 13:00 | Internação | Carla Menezes | Enfermeira | COREN-RS 000101 |
| Terça-feira | Tarde | 13:00 | 19:00 | Internação | Paula Rezende | Enfermeira | COREN-RS 000103 |
| Terça-feira | Manhã | 07:00 | 19:00 | Pronto Atendimento | Bianca Torres | Médica plantonista | CRM-RS 000203 |
| Terça-feira | Noite | 19:00 | 07:00 | Pronto Atendimento | Rodrigo Pires | Médico plantonista | CRM-RS 000201 |

O que a importação entende:

- **O plantão de 12 horas** de Rodrigo Pires, na segunda, das 07:00 às 19:00, vale para a Manhã e a Tarde do Pronto Atendimento.
- **Uma avaliação** do Pronto Atendimento, de uma segunda-feira à tarde, fica ligada ao plantão dele (`VINCULADA_EQUIPE`). Uma da Internação, numa quarta-feira de manhã, fica `NAO_VINCULADA`: a escala cobre o dia, e o turno não tem ninguém.
- **A avaliação de uma terça à noite** no Pronto Atendimento fica ligada a Fernanda Kuhn, da noite de segunda, que pega a madrugada de terça, e a Rodrigo Pires, da noite de terça (seção 6).
- **Rodrigo Pires** aparece duas vezes e é um profissional só, pelo registro.

### O que muda de um setor para outro e de um mês para outro

Na planilha de referência:

- **Ambulatório** (Clínica Médica, Cardiologia, Ortopedia, Pediatria, Ginecologia, Neurologia e Dermatologia): de segunda a sexta, de manhã ou à tarde, um médico por turno, com as vagas estimadas. Cada especialidade tem os seus dias: a Neurologia, segunda, quarta e quinta; a Dermatologia, terça, quarta e sexta.
- **Cirurgia Geral:** de terça a quinta, no centro cirúrgico.
- **Pronto Atendimento e UTI Adulto:** todos os dias, à noite de segunda a sexta e de manhã e à tarde no sábado e no domingo. O Pronto Atendimento tem dois médicos por turno; a UTI, um.
- **Turno vazio:** o Pronto Atendimento não tem ninguém de dia de segunda a sexta. A avaliação desses turnos fica sem vínculo, e isso é esperado.
- **Funcionamento previsto** (aba Setores) nem sempre bate com as linhas: a Neurologia diz "Segunda a quinta" e não tem ninguém na terça. Vale o que está nas linhas.
- **De um mês para outro:** a escala semanal não muda sozinha. Médico novo, outro dia ou outro turno pedem uma nova importação, a partir de uma data. Se o hospital passar a mandar a escala de cada mês com as datas, cada uma vale só nos dias dela.

## 11. Privacidade

- **A planilha real** tem nomes e registros de profissionais. Ela não vai para o Git, para issues, para PRs nem para os registros; os testes e os exemplos usam só nomes inventados.
- **O arquivo enviado não fica guardado:** a API lê a planilha na memória e grava só o que a escala precisa (setor, dia, turno, horários, nome, função e registro), como as exportações, que nunca passam pelo disco do servidor.
- **Os nomes dos profissionais** só aparecem para quem tem `escalas:gerenciar` ou `respostas:ver`, no escopo de sempre; nunca na TV, na pesquisa, no PDF do resumo ou no log.

## 12. O que a leitura precisa tratar (ticket 25)

- **Planilha gravada por outro programa:** o arquivo recebido foi gravado pelo openpyxl (uma biblioteca de Python) e tinha dois problemas de estrutura, corrigidos na cópia de `docs/modelos/` sem mexer nas células:
  - **o Excel pedia para reparar o arquivo**, porque as abas com tabela tinham também o filtro da própria aba, no mesmo intervalo do filtro da tabela. A cópia ficou só com o filtro das tabelas;
  - **o `exceljs` 4.4.0 não abria o arquivo** e parava com "Cannot read properties of undefined (reading 'name')", porque as tabelas eram apontadas com caminho absoluto (`/xl/tables/table1.xml`), e o `exceljs` só segue o relativo (`../tables/table1.xml`), o que o Excel grava. A cópia usa o relativo.

  Uma planilha salva pelo próprio Excel não tem nenhum dos dois. Mas a escala do hospital pode sair de outro programa, então a leitura corrige os caminhos das tabelas antes de passar o arquivo ao `exceljs`. O teste disso monta, a partir da cópia, um arquivo com os caminhos absolutos.
- **Horário como texto ou como hora:** na planilha de referência, `07:00` é texto. Numa planilha digitada no Excel, costuma ser uma hora de verdade, que o `exceljs` lê como data de 1899.
- **Traço no lugar do número**, como o `—` das vagas: as colunas ignoradas não dão problema.
- **Cabeçalho na primeira linha:** abas e colunas a mais são ignoradas; a aba da escala é a que tem as colunas obrigatórias, qualquer que seja o nome dela.

## 13. Na API (ticket 25)

Todas as rotas pedem `escalas:gerenciar`, do Super Admin e do Gestor. O contrato completo está no Swagger (`/api/docs`).

| Rota | O que faz |
| --- | --- |
| `GET /escalas` | As escalas confirmadas que têm algum setor da pessoa, só com esses setores, e os rascunhos que ela importou, da importação mais recente para a mais antiga |
| `GET /escalas/modelo.xlsx` | O modelo básico (seção 9), sem as linhas do exemplo |
| `POST /escalas/importar` | Recebe o `.xlsx` no corpo, com o `Content-Type` do Excel ou `application/octet-stream`, e o nome do arquivo em `?arquivo=`. Devolve a prévia (seção 8) e a grava como rascunho |
| `POST /escalas/:id/confirmar` | Recebe as escolhas e, na escala semanal, `vigenteDesde`. Grava tudo numa transação só |

- **Limites:** 5 MB de arquivo, 50 MB depois de descompactado e 10.000 linhas na aba da escala. O arquivo que não serve dá 400, com a mensagem também no campo `arquivo`.
- **As escolhas:** cada proposta vai pela `chave` que a prévia deu: `turnos` (`aplicar`), `setoresNovos` (`CRIAR`, `JUNTAR` com o `setorId` ou `DEIXAR_DE_FORA`) e `desativarSetores` (os IDs dos setores fora da planilha). A proposta que não vier segue a sugestão; a desativação, só se vier.
- **A prévia que envelheceu:** a confirmação refaz a conta sobre os turnos e os setores de agora. Se as propostas mudaram (outra importação ajustou um turno, alguém criou o setor), dá 409, e a planilha precisa ser enviada de novo.
- **Quem confirma:** só quem importou. Para os outros, o rascunho dá 404; confirmar de novo dá 409.
- **A escala com datas** vale do primeiro ao último dia das linhas e não leva `vigenteDesde`.
- **O vínculo** é refeito na confirmação, nas avaliações dos setores da escala a partir da data de início (na com datas, até o dia seguinte ao último, por causa da madrugada), e na gravação de cada avaliação nova. A consulta está em `src/database/vinculos.ts`.
- **O detalhe da avaliação** (`GET /respostas/:id`) traz `equipe`: `null` sem escala; senão a situação do vínculo e os profissionais, com a função e o horário, os da noite da véspera primeiro.
- **Registro de ações:** `importacao_de_escala` e `confirmacao_de_escala`, com os setores da escala; o ajuste e a criação de turnos e setores gravam as ações dos cadastros.
- **Dados de demonstração:** uma escala semanal confirmada na Internação e no Pronto Atendimento, com os profissionais do exemplo da seção 10, estendida à semana inteira.

## 14. Pendências

- **A planilha oficial** e o nome de quem a mantém em cada setor: pedidos ao hospital na homologação ([ticket 20](tickets/20-publicacao-em-homologacao.md)). Quando chegar, ela é conferida contra este documento, e o que mudar entra aqui e num ticket novo.
- **Notas por profissional:** só com o aval do RH ou do jurídico do hospital, e com uma evidência de quem atendeu.
