# Importação das escalas e quem estava no plantão

03/12/2026 · Agente (Claude Code)

> Ticket [25](../tickets/25-importacao-das-escalas.md), issue [#50](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/50). A API lê a planilha de escala que o hospital já mantém, mostra uma prévia e, na confirmação, ajusta os turnos e os setores escolhidos, grava a escala e liga cada avaliação à equipe do plantão do mesmo setor, dia e turno. O formato e as regras são os de [`docs/escalas.md`](../escalas.md), do ticket 24. A tela é o ticket 23 do front (GabrielPittaBr/fhdod-satisfacao-web#37).

## O que foi feito

- **Migration `20261203210000_escalas`:** as tabelas `escalas`, `profissionais`, `plantoes` e `resposta_vinculos`, os tipos `tipo_escala`, `status_escala` e `status_vinculo`, os `CHECK` (a confirmada tem data de início e de confirmação; o dia da semana de 1 a 7 ou a data, nunca os dois; o horário `HH:mm`; o vínculo com plantão só no `VINCULADA_EQUIPE`) e a única (`resposta_id`, `plantao_id`) com `NULLS NOT DISTINCT`, que deixa um `NAO_VINCULADA` por avaliação, no máximo.
- **Módulo `src/modules/escalas/`**, com quatro rotas, todas com `escalas:gerenciar` (Super Admin e Gestor):
  - `GET /escalas`: as confirmadas que têm algum setor da pessoa, só com esses setores, e os rascunhos dela;
  - `GET /escalas/modelo.xlsx`: o modelo básico, gerado pelo `escalas.modelo.ts`, sem as linhas do exemplo;
  - `POST /escalas/importar`: o `.xlsx` no corpo e o nome em `?arquivo=`; devolve a prévia e a grava como rascunho;
  - `POST /escalas/:id/confirmar`: as escolhas e, na semanal, `vigenteDesde` (o padrão é hoje).
- **Leitura** (`escalas.leitura.ts`): antes do `exceljs`, o `corrigirCaminhos` troca, com o `jszip`, os caminhos absolutos das ligações do zip pelos relativos, como a planilha simulada veio. A aba e as colunas são achadas pelo nome normalizado (`escalas.texto.ts`), com os sinônimos; o horário vale como texto ou como hora do Excel, e a data, como data, texto ou número de série. Cada linha volta com os seus problemas e o número dela. Limites: 5 MB de arquivo, 50 MB descompactado e 10.000 linhas.
- **Planejamento** (`escalas.planejamento.ts`), uma função pura: o horário de cada turno é o que mais aparece nas linhas dele; o plantão de 12 horas vira um plantão em cada turno que cobre por inteiro; o turno com outro horário ou que falta vira proposta; o setor que falta vira a proposta de criá-lo desativado, juntá-lo a um que existe (sugerido pela aba Setores) ou deixá-lo de fora; o setor fora da planilha ganha a opção de desativar, desmarcada. Só o Super Admin recebe as propostas; o Gestor fica com as linhas dos setores dele, e as outras viram um aviso.
- **Confirmação:** planeja de novo sobre os turnos e os setores de agora e compara a assinatura das propostas com a do rascunho (409 se mudou). Tudo numa transação só: turnos, setores, profissionais (achados pelo registro ou pelo nome), plantões e vínculos. As linhas com problema ficam de fora. Só quem importou confirma (404 para os outros), e confirmar de novo dá 409.
- **Vínculo** (`src/database/vinculos.ts`): o `refazerVinculos` apaga e refaz os vínculos das avaliações pedidas. Vale, para cada dia que o atendimento toca (o próprio e, na noite, a véspera), a escala confirmada mais recente que tem plantão no setor naquele dia. Com plantão no turno, `VINCULADA_EQUIPE`, um por plantão; sem, `NAO_VINCULADA`; sem escala, nenhuma linha. A confirmação refaz os vínculos dos setores da escala desde a data de início, e a pesquisa liga cada avaliação nova na mesma transação em que a grava, também na pesquisa geral.
- **Detalhe da avaliação:** `GET /respostas/:id` traz `equipe`: `null` sem escala; senão a situação e os profissionais, com o nome, a função, o horário e se o plantão é da noite da véspera. A lista, a TV, a pesquisa, o PDF do resumo e o log continuam sem nomes.
- **Auditoria:** `importacao_de_escala` e `confirmacao_de_escala` no enum da consulta, com os setores da escala como setores da ação. O ajuste e a criação de turnos e a criação e a desativação de setores gravam as ações que já existiam, na mesma transação.
- **Dados de demonstração:** uma escala semanal confirmada da Internação e do Pronto Atendimento, desde o primeiro dia do histórico, com os profissionais inventados do exemplo da seção 10 de `docs/escalas.md`, estendida à semana inteira (43 plantões). Rodar de novo refaz a escala do zero, e os profissionais ficam com os mesmos IDs.
- **Contrato:** `openapi.json` regenerado: as quatro rotas, os schemas da prévia e da escala, `equipe` no `RespostaDetalhe` (schema `EquipeDoPlantao`) e as duas ações no `AcaoDaAuditoria`.
- **Dependência nova:** `jszip`, para o `corrigirCaminhos`. O `exceljs` já estava no projeto, por causa das exportações.
- **Testes:** 43 novos. Leitura (11, sem banco): as colunas e os sinônimos, a escala com datas, os problemas das linhas, as abas Médicos e Setores, os arquivos que não servem e a planilha simulada como veio, que o `exceljs` sozinho recusa. Planejamento (14, sem banco): turnos, setores, escopo do Gestor, pessoas e a assinatura. Integração (18): o acesso, o modelo, as duas prévias, a importação do modelo básico e da simulada, os 400 (inclusive o arquivo de mais de 5 MB), a confirmação com as sugestões e com as escolhas, os 404 e 409, a lista, o escopo do Gestor e os vínculos (manhã, tarde sem plantão, noite e véspera, o plantão de 12 horas, a avaliação de antes do início, a que chega depois pela pesquisa e a escala nova que passa a valer). Os testes do modelo de dados e do detalhe da avaliação acompanharam as tabelas e o `equipe`.
- **Documentação:** `docs/escalas.md` (seções 13 e 14 novas e as regras conferidas com o que foi construído), o plano, os requisitos (RF-ESC-01 a 05 e B-06), o modelo de dados, a arquitetura, o README e o `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| O arquivo vai no corpo (`express.raw`), com o nome em `?arquivo=`, e não em `multipart/form-data` | Uma planilha só, de até 5 MB: o corpo cru dispensa o `multer` e o front manda o próprio `File` no `fetch`. O arquivo fica só na memória e nunca é gravado |
| O arquivo grande demais dá 400 no campo `arquivo`, e não 413 | É mais um motivo para a planilha não servir, como não ser `.xlsx` ou não ter as colunas. O front mostra todos no mesmo lugar |
| O `jszip` corrige os caminhos antes do `exceljs` | O `exceljs` 4.4.0 não abre a planilha simulada, gravada com os caminhos absolutos das tabelas. A correção mexe só nas ligações (`.rels`) e devolve o arquivo igual quando não há o que corrigir |
| O planejamento é uma função pura, chamada de novo na confirmação | A prévia e a confirmação fazem a mesma conta, e ela é testada sem banco. Refazer a conta sobre o sistema de agora pega a prévia que envelheceu, e a assinatura das propostas diz se o que a pessoa viu ainda vale (409 se não) |
| O rascunho guarda as linhas lidas em JSONB, e não o arquivo | A confirmação precisa só delas. O arquivo pode ter dados que o sistema não usa, e não fica guardado |
| Só quem importou confirma, e os outros recebem 404 | O rascunho é da pessoa, como a prévia que ela viu. O 404 não diz que o rascunho existe |
| A troca de `RASCUNHO` para `CONFIRMADA` num `updateMany`, dentro da transação | É a trava contra duas confirmações ao mesmo tempo: a segunda não acha o rascunho e dá 409 |
| O vínculo apaga e refaz, em vez de comparar | É a mesma consulta para a avaliação nova, a confirmação e os dados de demonstração, e o resultado depende só das escalas confirmadas |
| Vale a escala confirmada mais recente que tem plantão no setor naquele dia | Importar de novo não apaga a anterior. A escala nova de um setor não muda o vínculo dos outros, e as avaliações de antes dela continuam com a equipe de antes |
| Sem escala, nenhuma linha de vínculo, e o detalhe traz `equipe: null` | `NAO_VINCULADA` quer dizer que a escala cobre o dia e o turno não tinha ninguém. Sem escala, o sistema não sabe nada, e o front não mostra "ninguém no plantão" |
| `equipe` opcional no contrato, embora a API sempre o mande, e sem `.meta()` próprio | Regra do `AGENTS.md`: campo novo entra como opcional, e o teste do front monta um `RespostaDetalhe` inteiro, que quebraria ao gerar os tipos. Sem a descrição no campo, o gerador usa o `$ref` e o front ganha o tipo `EquipeDoPlantao`; a explicação do `null` foi para a descrição do componente |
| O vínculo fica em `src/database/`, fora do módulo | A pesquisa também o usa, ao gravar, e os dados de demonstração, ao montar a escala. Num lugar comum, a pesquisa não depende do módulo das escalas |
| Os setores criados pela importação nascem desativados | O setor novo não tem perguntas: ativo, ele apareceria na pesquisa vazio. Quem importou ativa depois de montar as perguntas |
| A desativação de um setor fora da planilha só acontece se vier marcada | Desativar tira o setor da pesquisa. A planilha pode ter esquecido um setor, e o sistema não decide isso sozinho |
| As chaves estrangeiras das escalas com `RESTRICT` | A escala confirmada é histórico: as avaliações continuam ligadas a ela depois que outra passa a valer. Não há rota que apague turnos, setores ou usuários |
| A migration com o horário `20261203210000` | A branch foi atualizada depois que a `develop` recebeu a `20261203201457_sugestoes_de_resposta`; com o horário de antes, a das escalas ficaria antes dela na ordem |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, o ticket 24, `docs/escalas.md`, a planilha simulada e o modelo de `docs/modelos/`, o plano, o `AGENTS.md` e os módulos da pesquisa, das respostas, dos turnos, dos setores e da auditoria.
- PostgreSQL 18 do `docker-compose.yml`, para a migration e os testes de integração, e um banco descartável no container de teste para a checagem de ponta a ponta.

## Como foi verificado

- **Testes:** 747 em 60 arquivos, todos passando.
- **Ponta a ponta:** o build (`node dist/server.js`) num banco novo, com o seed base e os dados de demonstração. A lista com a escala da demonstração; o 403 do Visualizador; o modelo baixado; o detalhe de uma avaliação da Internação com a equipe do plantão; a importação da planilha simulada pela Gestora da demonstração (só as 18 linhas do Pronto Atendimento, sem propostas e com o aviso das outras) e pelo Super Admin (as 60 linhas, com as propostas dos setores); o 404 da Gestora no rascunho do Super Admin; a confirmação com as sugestões (60 plantões, dois setores criados e as avaliações do dia ligadas); o 409 de confirmar de novo; a lista com as duas escalas; e as ações no registro. Depois, o banco foi apagado.
- `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` e `pnpm openapi:exportar` passaram.

## O que mudou em relação ao plano

- A importação das escalas e o vínculo saíram da fase 2: as rotas, as tabelas e a regra do vínculo estão no plano como ticket 25. As notas por equipe no dashboard (`GET /dashboard/equipes`) continuam na fase 2.
- O vínculo liga a avaliação à equipe do plantão e nunca a um profissional sozinho: `VINCULADA_PROFISSIONAL` não entrou, porque a pesquisa não pergunta quem atendeu.

## Pendências e dúvidas

- **Tela:** o ticket 23 do front (GabrielPittaBr/fhdod-satisfacao-web#37) começa depois que este PR entrar na `develop`. Gerar os tipos de novo faz o `pnpm typecheck` do front pedir o nome de `importacao_de_escala` e `confirmacao_de_escala` no registro de ações, e o detalhe da avaliação ganha o `equipe`.
- **A planilha oficial:** o hospital ainda não mandou. Quando chegar, é conferida contra `docs/escalas.md`, e o que mudar vira um ticket novo.
- **Notas por equipe no dashboard:** outro ticket, depois que houver escalas importadas. Notas por profissional, só com o aval do hospital e com uma evidência de quem atendeu.
