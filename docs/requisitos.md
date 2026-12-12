# Especificação de Requisitos — Sistema de Satisfação Hospitalar (FHDOD)

| Versão | Data | Autores | O que mudou |
| --- | --- | --- | --- |
| 1.0 | 26/11/2026 | Bernardo Finkler e Gabriel Fernandes Pitta | Primeira versão, reunindo o briefing do hospital, as regras do Plano de Desenvolvimento (29/10, revisado em 20/11 e 26/11) e o que o MVP entrega |

O documento segue a estrutura da IEEE 830 (introdução, descrição geral e requisitos específicos). Os requisitos não funcionais estão organizados pelas características de qualidade da ISO/IEC 25010.

## 1. Introdução

### 1.1 Propósito

Descreve o que o sistema faz, para quem, com que qualidade e com quais limites. Serve ao hospital, para conferir que o pedido dele foi entendido; ao time, como referência do que está pronto e do que falta; e à banca, para ligar cada requisito ao código e ao teste que o comprovam.

### 1.2 Escopo do produto

O **Sistema de Satisfação Hospitalar** substitui a pesquisa em papel e o formulário do Google Forms da Ouvidoria. Pacientes e acompanhantes avaliam o atendimento pelo celular (QR Code ou link) ou pelo totem do setor. A gestão acompanha os indicadores num painel com níveis de acesso por setor, a Ouvidoria recebe os pedidos de retorno, uma TV mostra os números gerais e tudo pode ser exportado em Excel e PDF.

| Entra no MVP | Fica para depois | Fora do projeto |
| --- | --- | --- |
| Pesquisa por setor (celular, computador e totem) e pesquisa geral (`/avaliar`), com NPS obrigatório, comentário e telefone para retorno · Cadastros de setores, categorias, turnos, perguntas e usuários · Login com perfis e escopo por setor · Dashboard · Respostas e pedidos de retorno, com o atendimento de cada pedido (ticket 32) · TV Wall · Exportação em Excel e PDF · Registro de ações (auditoria) · Tempos do totem (ticket 34), limites de nota e tamanho dos textos (ticket 35) ajustáveis pelo Super Admin · Importação das escalas e vínculo da avaliação com a equipe do plantão (ticket 25) | **Fase 2:** alertas por e-mail, notas por equipe no dashboard, tela dos limites de nota e do tamanho dos textos · **Fase 3:** atualização em tempo real (SSE), WhatsApp, taxa de adesão | Leitura da pulseira e dados de prontuário |

### 1.3 Definições e siglas

| Termo | Significado |
| --- | --- |
| NPS | *Net Promoter Score*: a nota de 0 a 10 para "De 0 a 10, qual a probabilidade de você recomendar o hospital a alguém?". O índice é o % de promotores menos o % de detratores, de −100 a +100 |
| Promotor, neutro, detrator | Quem deu 9–10, 7–8 e 0–6 no NPS |
| Avaliação (resposta) | Um envio da pesquisa para um setor: data do atendimento, turno, NPS e as perguntas respondidas |
| Classificação | `NORMAL`, `BAIXA` ou `BAIXISSIMA`: a pior entre o NPS e as notas de 1 a 5 da avaliação (RN-04) |
| Setor | Unidade com pesquisa própria (Pronto Atendimento, Raio-X...), com endereço e QR Code |
| Categoria | Etapa da jornada, comparável entre setores (Recepção, Triagem, Enfermagem, Médico...) |
| Turno | Período do dia (Manhã, Tarde, Noite) |
| Escala e plantão | A escala é a planilha do hospital que diz quem trabalha em cada setor, dia e turno; cada linha dela é um plantão ([`escalas.md`](escalas.md)) |
| Canal | Por onde a avaliação chegou: `WEB` ou `TOTEM` (e `WHATSAPP`, na fase 3) |
| Totem | Aparelho fixo do hospital, em modo quiosque: de um setor ou da pesquisa geral, para todos os setores |
| TV Wall | Tela com os indicadores gerais, para exibição pública |
| Complemento | Comentário e telefone enviados depois do NPS |
| Slug | Identificador do setor no endereço, como `pronto-atendimento` |
| Escopo de setor | Os setores que uma pessoa do painel enxerga |
| LGPD | Lei Geral de Proteção de Dados Pessoais (Lei 13.709/2018) |
| MVP | A primeira versão entregue, até 27/11/2026 |

### 1.4 Referências

- O briefing do hospital: a lista "Funcionalidades solicitadas pelo cliente" e as decisões pedidas à dupla.
- [Plano de Desenvolvimento](Plano%20de%20Desenvolvimento%20-%20FHDOD.md): regras de negócio, endpoints, telas e decisões.
- Personas e pesquisa de UX do projeto: Sônia (paciente), Camila (acompanhante) e Renata (Ouvidoria).
- [`openapi.json`](../openapi.json): o contrato da API.
- IEEE 830-1998 e ISO/IEC 25010.

### 1.5 Como ler este documento

A seção 2 descreve o produto e quem o usa; a 3, os requisitos, cada um com um identificador; a 4 liga cada pedido do briefing aos requisitos, ao código e aos testes; a 5 lista o que ainda depende de confirmação do hospital.

## 2. Descrição geral

### 2.1 Perspectiva do produto

A Ouvidoria fazia a pesquisa em papel: cerca de 3 respostas a cada 500 atendimentos, formulários incompletos e sem data, reclamações escritas no verso e nenhuma forma de saber o setor, o turno ou a equipe. Quem respondia era, em geral, quem estava insatisfeito, os elogios se perdiam e a equipe gastava horas transcrevendo o papel para planilhas. Depois, o hospital passou a divulgar um link do Google Forms.

O sistema é novo e independente: um front web e uma API com banco próprio, sem integração com outros sistemas do hospital.

```mermaid
flowchart LR
    pac["Paciente ou acompanhante<br/>celular, computador"] -->|QR Code ou link| sis
    tot["Totem"] --> sis
    ges["Gestão e Ouvidoria<br/>painel"] --> sis
    tv["TV Wall"] --> sis
    sis["Sistema de Satisfação<br/>Hospitalar"] --> arq["Excel e PDF"]
```

### 2.2 Funções do produto

1. **Pesquisa:** por setor (pelo QR Code ou pelo totem) ou geral (a pessoa escolhe os setores); data e turno do atendimento; perguntas da jornada, todas opcionais, cada resposta gravada na hora; NPS obrigatório para terminar; comentário e telefone para retorno.
2. **Painel:** indicadores com filtros, NPS por setor, evolução, médias por categoria, ranking, comentários, lista de avaliações e pedidos de retorno, que a Ouvidoria assume, atende e encerra.
3. **Cadastros:** setores com links e QR Codes, categorias, turnos, perguntas de cada setor, usuários e telas da TV.
4. **TV Wall:** indicadores gerais em tela cheia, sem dados pessoais.
5. **Exportação:** resumo em Excel e PDF; respostas detalhadas em Excel.

### 2.3 Usuários

| Usuário | Perfil no sistema | Persona | Familiaridade com tecnologia | Canal | O que precisa |
| --- | --- | --- | --- | --- | --- |
| Paciente | Público, sem login | Sônia, 68 anos | Básica | Totem ou tablet no hospital | Responder sem esforço, com botões grandes, sem se identificar |
| Acompanhante | Público, sem login | Camila, 33 anos | Alta | Celular, pelo QR Code ou link | Avaliar o dia certo do atendimento, elogiar e criticar |
| Ouvidoria | `OUVIDORIA` | Renata, 43 anos | Intermediária a alta | Painel no computador | Ver volume, manifestações e pedidos de retorno; exportar sem redigitar |
| Super Admin | `SUPER_ADMIN` | — | — | Painel | Cadastrar setores, usuários, telas da TV |
| Gestor de setor | `GESTOR` | — | — | Painel | Montar as perguntas e acompanhar os seus setores |
| Visualizador | `VISUALIZADOR` | — | — | Painel | Ver os indicadores dos seus setores |

### 2.4 Restrições

- **LGPD:** a pesquisa é anônima; o único dado pessoal é o telefone, opcional e com consentimento.
- **Arquitetura:** dois repositórios (API e front), por exigência da disciplina; API em Node.js, TypeScript e PostgreSQL; front em React.
- **Prazo:** MVP em quatro semanas, até 27/11/2026.
- **Hospedagem:** de preferência em data center no Brasil; tudo em Docker para rodar em qualquer servidor.
- **Aparelhos:** celulares e computadores do público, totens e TVs do hospital (modelos a confirmar, seção 5).

### 2.5 Suposições e dependências

Os valores que o sistema usa enquanto o hospital não confirma estão na seção 5. A publicação depende de um servidor e de um subdomínio do hospital (ticket 20).

### 2.6 Requisitos adiados

| Requisito | Fase | Por quê |
| --- | --- | --- |
| Reabrir um pedido de retorno encerrado, passar um pedido direto para outra pessoa, e prazo e alerta para pedido parado | 2 | O atendimento (status, responsável e histórico) veio antes, no ticket 32; o resto depende do uso da Ouvidoria |
| E-mail em nota baixíssima e recuperação de senha por e-mail | 2 | Precisa do servidor de e-mail do hospital; a classificação já é gravada desde o MVP |
| Notas por plantão, equipe e profissional no dashboard | 2 | Precisa de escalas importadas. A importação e o vínculo da avaliação com a equipe vieram antes, no ticket 25 ([`escalas.md`](escalas.md)); notas por profissional, só com o aval do hospital |
| Tela dos limites de nota, de até qual nota perguntar o motivo e do tamanho dos textos | 2 | Os padrões atendem o MVP, e mudá-los não é recomendado. As rotas vieram no ticket 35; a tela, com o aviso em destaque, é o ticket 28 do front |
| Atualização em tempo real (SSE) | 3 | A consulta a cada 60 s (painel) e 30 s (TV) atende indicadores que mudam devagar |
| Pesquisa pelo WhatsApp | 3 | A API já tem o campo `canal` e as regras nos services |
| Taxa de adesão | 3 | Precisa do número de atendimentos de cada mês |

## 3. Requisitos específicos

### 3.1 Interfaces externas

| Tipo | Descrição |
| --- | --- |
| Usuário | Quatro áreas num só front: pesquisa (`/s/:setor`, `/avaliar`), totem (`/totem/:setor` e, na pesquisa geral, `/totem`, do ticket 26 do front), TV (`/tv#<token>`) e painel (`/login`, `/painel/...`) |
| Software | API REST em `/api/v1`, JSON, documentada em OpenAPI (Swagger em `/api/docs`); erros sempre no formato `{ "erro": { codigo, mensagem, detalhes, requestId } }` |
| Hardware | Totem com tela de toque em modo quiosque; TV em tela cheia (1920 × 1080); celulares, tablets e computadores |
| Comunicação | HTTPS; front e API no mesmo domínio; sessão em cookie `HttpOnly`, `Secure` e `SameSite=Strict` |

### 3.2 Requisitos funcionais

**Prioridade:** E = essencial (o MVP não existe sem ele); D = desejável. **Origem:** item do briefing (`B-NN`, seção 4), levantamento posterior (`L-NN`) ou regra de negócio (`RN-NN`, seção 3.4). Os testes de integração ficam em `tests/integration/` da API; os do front, em `src/features/` do [front](https://github.com/GabrielPittaBr/fhdod-satisfacao-web).

#### Pesquisa do paciente

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-PES-01 | Abrir a pesquisa de um setor pelo endereço. **Aceite:** `/s/<slug>` mostra o nome do setor, as perguntas ativas em ordem e os turnos; setor inexistente ou desativado dá 404, com a mensagem de pesquisa indisponível | E | B-01, RN-06 | `GET /publico/setores/:slug/pesquisa` · `/s/:setor` | `pesquisa.test.ts`; front `pesquisa/api.test.ts` |
| RF-PES-02 | Pesquisa geral, com a escolha de um ou mais setores. **Aceite:** `/avaliar` lista os setores ativos; a pessoa marca um ou mais e responde só as perguntas deles, um setor depois do outro; a avaliação de cada setor nasce na primeira resposta dele, e a nota de 0 a 10 conclui todas numa transação, criando as dos setores sem resposta | E | L-01, RN-07 | `GET /publico/pesquisa`, `POST /publico/respostas` · `/avaliar` | `pesquisa-geral.test.ts`; front `fluxo-geral.test.ts` |
| RF-PES-03 | Informar o dia e o turno do atendimento. **Aceite:** no celular, "Hoje", "Ontem" ou "Outra data" e o turno em botões; no totem, vale o dia de hoje e o turno do horário atual, sem perguntar | E | B-06, persona Camila | Tela de data e turno | Front `fluxo.test.ts` |
| RF-PES-04 | Responder as perguntas do setor, uma por tela, todas opcionais, com cada resposta gravada na hora. **Aceite:** um toque responde e avança; "Pular" sempre visível; pergunta pulada não gera registro; a primeira resposta cria a avaliação, as seguintes vão pelo token dela, trocar a resposta a atualiza e voltar e pular a apaga; só perguntas ativas do setor, com as regras de valor do envio (400) | E | B-03, B-04, RN-02, RN-03 | `POST /publico/setores/:slug/respostas`, `PUT` e `DELETE /publico/respostas/:id/itens/:perguntaId` · Tela de pergunta | Front `fluxo.test.ts`; `pesquisa.test.ts`, `gravacao-de-cada-resposta.test.ts` |
| RF-PES-05 | Dar a nota de 0 a 10 (NPS), a única obrigatória para terminar, que conclui a avaliação. **Aceite:** a nota grava a conclusão e devolve a classificação final; depois dela, as respostas não mudam (409); a mesma nota de novo devolve a avaliação, e outra nota dá 409; a criação sem resposta nenhuma e sem o NPS é recusada (400) | E | B-02, RN-01, RN-02 | `PUT /publico/respostas/:id/nps`, ou a criação com tudo de uma vez | `pesquisa.test.ts`, `gravacao-de-cada-resposta.test.ts` |
| RF-PES-06 | Não duplicar a avaliação. **Aceite:** a mesma chave de idempotência enviada de novo devolve a avaliação já gravada, com um token novo, sem criar outra; com a avaliação ainda aberta, o reenvio com a nota a completa com o que veio nele (o envio com tudo de uma vez) | E | RN-08 | `POST /publico/setores/:slug/respostas` | `pesquisa.test.ts`, `gravacao-de-cada-resposta.test.ts` |
| RF-PES-07 | Classificar a avaliação. **Aceite:** NPS até 6 ou nota de 1 a 5 até 3 é `BAIXA`; NPS até 2 ou nota 1 é `BAIXISSIMA`; a classificação é a pior entre o NPS, se houver, e as notas, refeita a cada gravação, pelos limites com que a avaliação nasceu | E | RN-04, RN-19 | Service e repositório da pesquisa | `src/shared/rules/classificar-nota.test.ts`, `limites-de-nota.test.ts` |
| RF-PES-08 | Deixar um comentário depois do NPS. **Aceite:** "Quer contar o que aconteceu?" na avaliação baixa e "Quer deixar um elogio ou uma sugestão?" nas outras; tipos elogio, reclamação, sugestão ou outro; até o tamanho que a pesquisa recebe da API (500, no padrão); vale só com o token da avaliação, depois da nota (antes dela, 409), uma vez, até 30 minutos depois da última gravação | E | B-05 | `POST /publico/respostas/:id/complemento` | `complemento.test.ts` |
| RF-PES-09 | Pedir retorno do hospital. **Aceite:** telefone e consentimento explícito (desmarcado por padrão); na web, oferecido a todos; no totem, só na avaliação baixa; o telefone é gravado cifrado | E | B-05, RN-05 | Mesma rota | `complemento.test.ts`, `src/shared/rules/telefone.test.ts` |
| RF-PES-10 | Na pesquisa geral com vários setores, escolher o setor do comentário. **Aceite:** "Sobre qual setor?"; o comentário e o telefone vão para a avaliação desse setor | E | L-01, RN-07 | Complemento | `pesquisa-geral.test.ts`; front `fluxo-geral.test.ts` |
| RF-PES-11 | Modo totem. **Aceite:** depois do envio, volta ao início sozinho no tempo configurado (10 a 15 s); com 60 s sem toque no meio da pesquisa, pergunta "Ainda está aí?"; nada fica guardado no navegador; os tempos vêm da API, na pesquisa do setor e na geral | E | RN-09 | `GET /publico/setores/:slug/pesquisa`, `GET /publico/pesquisa` · `/totem/:setor`; o `/totem`, da pesquisa geral, é o ticket 26 do front | `pesquisa.test.ts`, `pesquisa-geral.test.ts`; front `fluxo.test.ts`; os tempos, a conferir no totem na homologação |
| RF-PES-12 | Mostrar o progresso sem dizer quantas perguntas faltam | D | RN-12 | Pesquisa | Inspeção da tela |
| RF-PES-13 | Recusar robôs. **Aceite:** um campo isca preenchido é recusado (400); mais de 30 criações de avaliação em 15 min do mesmo IP recebem 429, menos o IP do hospital; a pesquisa geral conta uma vez, e as gravações pelo token da avaliação não contam | E | Segurança | Rotas públicas | `pesquisa.test.ts`, `pesquisa-geral.test.ts`, `gravacao-de-cada-resposta.test.ts` |
| RF-PES-14 | Contar o motivo da nota ruim. **Aceite:** na escala de 1 a 5, a nota até o limite que a pesquisa recebe da API (2, no padrão) pergunta o motivo, que dá para pular; o motivo vai no item, até o tamanho que a pesquisa recebe da API (500, no padrão); motivo na nota 5 ou noutro tipo de pergunta é recusado (400); o detalhe da resposta e a planilha mostram o motivo | E | RN-20 | `GET /publico/setores/:slug/pesquisa`, os dois envios, `GET /respostas/:id` e a planilha das respostas | `pesquisa.test.ts`, `pesquisa-geral.test.ts`, `respostas.test.ts`, `exportacao.test.ts` |
| RF-PES-15 | Oferecer sugestões de resposta. **Aceite:** as duas pesquisas entregam as sugestões do motivo em cada pergunta de 1 a 5 e as do comentário em cada setor, por tipo; tocar numa sugestão põe a frase na caixa de texto, onde dá para mudá-la; o motivo e o comentário continuam texto livre, sem validação nova | D | RN-21 | `GET /publico/setores/:slug/pesquisa`, `GET /publico/pesquisa` | `pesquisa.test.ts`, `pesquisa-geral.test.ts` |
| RF-PES-16 | Guardar as respostas de quem para no meio. **Aceite:** a avaliação interrompida antes da nota conta nas médias, nas categorias, no ranking e nas notas baixas, e não no NPS; a lista das respostas mostra se a avaliação foi concluída e filtra as interrompidas; a planilha das avaliações tem a coluna "Concluída"; a avaliação que ficou sem resposta nenhuma não aparece | E | RN-02, RN-22 | Dashboard, TV, `GET /respostas` e exportações | `gravacao-de-cada-resposta.test.ts`, `dashboard.test.ts`, `respostas.test.ts`, `exportacao.test.ts` |

#### Acesso ao painel

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-AUT-01 | Entrar com e-mail e senha. **Aceite:** senha certa abre o painel; e-mail ou senha errados, ou conta desativada, dão o mesmo 401, sem dizer qual dos dois errou; 5 erros em 15 min bloqueiam o login (429) | E | B-07 | `POST /auth/login` · `/login` | `auth.test.ts`; front `auth/api.test.ts` |
| RF-AUT-02 | Manter a sessão. **Aceite:** o token de acesso vale 15 min e é renovado uma vez sozinho; recarregar a página não pede a senha de novo por até 7 dias | E | Segurança | `POST /auth/refresh` | `auth.test.ts` |
| RF-AUT-03 | Sair. **Aceite:** o logout revoga a sessão e apaga o cookie | E | Segurança | `POST /auth/logout` | `auth.test.ts` |
| RF-AUT-04 | Saber quem está logado, com perfil, permissões e setores. **Aceite:** o menu mostra só o que o perfil pode usar | E | B-07 | `GET /auth/me` | `auth.test.ts`; front `menu.test.ts` |
| RF-AUT-05 | Trocar a própria senha, obrigatório no primeiro acesso. **Aceite:** mínimo de 10 caracteres, com letras e números; a troca encerra as outras sessões; com a senha provisória, a troca não pede a senha atual, a nova precisa ser diferente da provisória e a sessão provisória dura 30 minutos | E | Segurança | `PATCH /auth/senha` | `auth.test.ts`, `senha.test.ts` |
| RF-AUT-06 | Entrar na demonstração pública sem a senha, escolhendo o perfil. **Aceite:** só com `DEMO_LOGIN_ENABLED=true` (sem ela, 404); um botão por perfil entra na conta de demonstração dele; as contas de demonstração não mudam (409); sair encerra só a sessão de quem saiu; a auditoria não grava o IP | E | Apresentação | `GET` e `POST /auth/demonstracao` · `/login` | `entrada-de-demonstracao.test.ts`; front `auth/api.test.ts` |
| RF-AUT-07 | Criar a primeira senha pelo convite. **Aceite:** com o link e o código certos, a pessoa vê o próprio nome e e-mail, cria a senha e já entra; abrir o link ou conferir o código não gasta o convite, que vale 72 horas e uma vez só; 5 códigos errados o bloqueiam, mesmo enviados ao mesmo tempo; vencido, bloqueado, usado, trocado ou de conta inativa, sempre o mesmo 404; 20 falhas em 15 min no mesmo IP, 429 | E | B-07, Segurança | `POST /auth/convite/conferir` e `/auth/convite/aceitar` · `/convite` (ticket 29 do front) | `convites.test.ts`, `convite.test.ts` |

#### Cadastros

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-SET-01 | Listar os setores visíveis à pessoa | E | B-01 | `GET /setores` · `/painel/setores` | `setores.test.ts` |
| RF-SET-02 | Criar e editar setores (Super Admin). **Aceite:** slug único (409 se repetido) | E | B-01 | `POST /setores`, `PATCH /setores/:id` | `setores.test.ts` |
| RF-SET-03 | Ativar e desativar um setor. **Aceite:** desativado, a pesquisa dele sai do ar e o histórico continua | E | Histórico | `PATCH /setores/:id/status` | `setores.test.ts` |
| RF-SET-04 | Mostrar os links e o QR Code de cada setor e do link geral, prontos para imprimir | E | B-01, L-01 | `/painel/setores` | Front `setores/api.test.ts` |
| RF-CAT-01 | Listar, criar, editar e desativar categorias (Super Admin). **Aceite:** nome único, sem diferença de maiúsculas | E | B-04 | `/categorias` · `/painel/cadastros` | `categorias.test.ts` |
| RF-TUR-01 | Listar, criar e editar turnos (Super Admin). **Aceite:** horários `HH:mm`; o da noite pode passar da meia-noite | E | B-06 | `/turnos` · `/painel/cadastros` | `turnos.test.ts` |
| RF-PER-01 | Criar e editar perguntas de um setor (Super Admin e Gestor do setor). **Aceite:** tipos escala de 1 a 5, sim ou não, múltipla escolha e texto; cada pergunta numa categoria; o tipo de uma pergunta já respondida não muda | E | B-04, RN-10 | `POST /setores/:setorId/perguntas`, `PATCH /perguntas/:id` · `/painel/setores/:id/perguntas` | `perguntas.test.ts` |
| RF-PER-02 | Ordenar as perguntas, na ordem da jornada | E | B-04 | `PUT /setores/:setorId/perguntas/ordem` | `perguntas.test.ts` |
| RF-PER-03 | Ativar e desativar perguntas. **Aceite:** desativada, sai da pesquisa e continua no histórico | E | Histórico | `PATCH /perguntas/:id/status` | `perguntas.test.ts` |
| RF-PER-04 | Avisar, sem bloquear, quando o setor passar de 8 perguntas ativas | D | Risco de abandono | Tela de perguntas | Inspeção da tela |
| RF-PER-05 | Escolher as sugestões de resposta (Super Admin e Gestor do setor; as do comentário, só o Super Admin). **Aceite:** a pergunta de 1 a 5 guarda as sugestões do motivo; as do comentário valem para todos os setores, uma lista por tipo (elogio, reclamação, sugestão e outro); até 5 frases por lista, cada uma com até 80 caracteres, sem frase vazia e sem repetir, nem com maiúsculas diferentes; sugestão em outro tipo de pergunta é recusada (400); a troca fica na auditoria | D | RN-21 | `POST /setores/:setorId/perguntas`, `PATCH /perguntas/:id`, `GET` e `PUT /sugestoes-do-comentario` · `/painel/perguntas` | `perguntas.test.ts`, `auditoria.test.ts` |
| RF-PER-06 | Perguntas gerais, que valem para todos os setores (Super Admin; o Gestor só lê). **Aceite:** a pergunta geral entra na pesquisa de cada setor, e na geral, depois das perguntas do setor, e é respondida como as outras; cria, edita, ordena e desativa como as do setor, com a auditoria sem setor | D | Pedido do hospital | `GET` e `POST /perguntas-gerais`, `PUT /perguntas-gerais/ordem` · `/painel/perguntas` | `perguntas.test.ts`, `pesquisa.test.ts`, `pesquisa-geral.test.ts` |
| RF-USU-01 | Criar usuários com um convite e editar nome e perfil (Super Admin). **Aceite:** e-mail único; a conta nova devolve um link de uso único e um código de 6 números, uma vez só; enquanto a pessoa não criou a senha, dá para gerar outro convite, e o anterior deixa de valer; a lista mostra o convite pendente, vencido ou bloqueado | E | B-07 | `POST /usuarios`, `POST /usuarios/:id/convite`, `GET /usuarios`, `PATCH /usuarios/:id` · `/painel/usuarios` | `usuarios.test.ts`, `convites.test.ts` |
| RF-USU-02 | Definir os setores de cada usuário | E | B-07 | `PUT /usuarios/:id/setores` | `usuarios.test.ts` |
| RF-USU-03 | Ativar e desativar usuários. **Aceite:** desativar revoga as sessões na hora | E | Segurança | `PATCH /usuarios/:id/status` | `usuarios.test.ts` |
| RF-USU-04 | Redefinir a senha de um usuário (nova senha provisória) | E | Senha esquecida no MVP | `POST /usuarios/:id/redefinir-senha` | `usuarios.test.ts` |
| RF-CFG-01 | Mudar os tempos do totem (Super Admin). **Aceite:** o tempo do agradecimento, de 10 a 15 s, e o tempo sem toque, de 30 a 300 s, sempre inteiros; fora da faixa, 400 no campo, com a faixa na mensagem; a mudança vale na abertura seguinte da pesquisa do setor e da geral, sem reiniciar a API, e fica na auditoria com o antes e o depois; mandar o que já vale não grava nada | D | RN-09, RN-18 | `GET` e `PATCH /configuracoes` · `/painel/configuracoes` (ticket 27 do front) | `configuracoes.test.ts`, `auditoria.leitura.test.ts` |
| RF-CFG-02 | Mudar os limites de nota, até qual nota perguntar o motivo e o tamanho dos textos (Super Admin), **o que não é recomendado**. **Aceite:** um aviso em destaque diz isso antes da mudança; cada número é inteiro e fica na faixa dele, e o da baixíssima, abaixo do da baixa, também com duas mudanças ao mesmo tempo; fora disso, 400 no campo, com a explicação; nenhuma avaliação que já existe muda de classificação, nem no detalhe; a começada antes termina com os limites de antes; quem está com a pesquisa aberta consegue terminar; a mudança fica na auditoria | D | RN-04, RN-18, RN-19, RN-20 | `GET` e `PATCH /configuracoes`, `GET /configuracoes/limites-de-nota` · `/painel/configuracoes` (ticket 28 do front) | `configuracoes.test.ts`, `limites-de-nota.test.ts`, `auditoria.leitura.test.ts` |

#### Painel e indicadores

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-DSH-01 | Resumo: NPS, quem deu a nota de 0 a 10, total de avaliações, promotores, neutros, detratores, média das notas e notas baixas | E | B-08 | `GET /dashboard/resumo` · `/painel` | `dashboard.test.ts`, `calcular-nps.test.ts` |
| RF-DSH-02 | NPS e volume de cada setor | E | B-08 | `GET /dashboard/nps-por-setor` | `dashboard.test.ts` |
| RF-DSH-03 | Evolução do NPS por dia, semana ou mês, com os períodos sem resposta | E | B-08 | `GET /dashboard/evolucao` | `dashboard.test.ts` |
| RF-DSH-04 | Média e % de notas 4 e 5 por categoria | E | B-04, B-08 | `GET /dashboard/categorias` | `dashboard.test.ts` |
| RF-DSH-05 | Ranking dos melhores e piores pontos (setor × categoria) | E | B-08 | `GET /dashboard/ranking` | `dashboard.test.ts`, `ranking-de-pontos.test.ts` |
| RF-DSH-06 | Comentários recentes, por tipo | E | B-05 | `GET /dashboard/comentarios` | `dashboard.test.ts` |
| RF-DSH-07 | Filtrar por período, base da data (atendimento ou envio), setor, turno e canal. **Aceite:** os filtros ficam na URL, e a exportação sai com os mesmos filtros | E | B-08 | Todas as rotas do painel | `dashboard.test.ts`; front `filtros.test.ts` |
| RF-DSH-08 | Atualizar os números sozinho a cada 60 s | E | B-08 | `/painel` | Inspeção do código (`refetchInterval`) |
| RF-RES-01 | Listar as avaliações com filtros (classificação, situação, com comentário, com pedido de retorno), ordem e páginas. **Aceite:** cada avaliação diz se foi concluída; a interrompida vem com a nota de 0 a 10 vazia | E | Ouvidoria | `GET /respostas` · `/painel/respostas` | `respostas.test.ts` |
| RF-RES-02 | Ver o detalhe de uma avaliação, com as perguntas que a pessoa leu e o telefone mascarado; na interrompida, só as perguntas respondidas até ali e a nota vazia | E | Ouvidoria | `GET /respostas/:id` | `respostas.test.ts` |
| RF-CON-01 | Listar os pedidos de retorno (Super Admin e Ouvidoria), com filtros por status e pelos que estão com a pessoa. **Aceite:** cada pedido diz quem está com ele, quantas ligações teve, a última e como foi encerrado | E | B-05 | `GET /contatos` · `/painel/contatos` | `contatos.test.ts` |
| RF-CON-02 | Revelar o telefone completo de um pedido. **Aceite:** só com `contatos:ver` e com o pedido assumido por quem revela (o Super Admin, em qualquer pedido), e cada revelação vai para a auditoria | E | B-05, LGPD | `POST /contatos/:id/revelar-telefone` | `contatos.test.ts` |
| RF-CON-03 | Assumir um pedido da fila e devolvê-lo. **Aceite:** de dois cliques ao mesmo tempo, só um assume; o devolvido volta como `PENDENTE` se já teve ligação e `NOVO` se não teve; o Super Admin devolve o de outra pessoa | E | B-05, RN-23 | `POST /contatos/:id/assumir`, `POST /contatos/:id/devolver` | `contatos.test.ts` |
| RF-CON-04 | Registrar cada ligação, com o resultado e como foi a conversa. **Aceite:** só o responsável; a conversa é obrigatória quando a pessoa atendeu | E | B-05, RN-23 | `POST /contatos/:id/ligacoes` | `contatos.test.ts` |
| RF-CON-05 | Encerrar um pedido com o desfecho e a mensagem. **Aceite:** só o responsável; o desfecho é conferido com as ligações registradas; encerrado, o pedido não aceita mais nenhuma ação | E | B-05, RN-23 | `POST /contatos/:id/encerrar` | `contatos.test.ts` |
| RF-CON-06 | Ver o histórico de um pedido, com quem fez cada passo e quando. **Aceite:** os textos só aparecem para quem tem `contatos:ver`, e nunca na auditoria, nos logs, na TV ou nos arquivos | E | B-05, LGPD | `GET /contatos/:id` | `contatos.test.ts` |

#### TV Wall

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-TV-01 | Cadastrar telas da TV (Super Admin). **Aceite:** o link com o token e um código de ativação aparecem uma única vez, ao criar; a lista mostra só até quando o código vale | E | B-09 | `POST /tv-telas`, `GET /tv-telas` · `/painel/tv` | `tv-wall.test.ts`, `codigo-da-tela.test.ts` |
| RF-TV-02 | Desativar uma tela. **Aceite:** o link para de funcionar na hora | E | B-09 | `PATCH /tv-telas/:id/status` | `tv-wall.test.ts` |
| RF-TV-03 | Mostrar os indicadores gerais em tela cheia, legíveis de longe, alternando as visões sozinha. **Aceite:** nenhum comentário, reclamação ou dado pessoal; o endpoint nem devolve esses campos | E | B-09, RN-15 | `GET /tv/indicadores` · `/tv#<token>` | `tv-wall.test.ts`; front `tv-wall/visoes.test.ts` |
| RF-TV-04 | Atualizar a cada 30 s e, se a rede cair, manter os últimos números com a hora da última atualização | E | B-09 | `/tv` | Front `tv-wall/api.test.ts`; a queda de rede, a conferir na homologação |
| RF-TV-06 | Pôr a tela no ar com um código de 6 números (ticket 37). **Aceite:** o Super Admin gera o código (ao criar a tela ou depois), que vale 1 hora e uma vez só; a TV o digita e recebe um token novo, só dela, e o anterior para; gerar não derruba ninguém; código errado, vencido, usado ou de tela desativada dá sempre a mesma mensagem; tela desativada não gera código | D | B-09 | `POST /tv-telas/:id/codigo`, `POST /tv/ativacao` · `/tv` (ticket 31 do front) | `codigo-da-tela.test.ts` |
| RF-TV-05 | Excluir uma tela, ativa ou desativada (Super Admin). **Aceite:** ela sai da lista, o link para na consulta seguinte da TV e a exclusão fica na auditoria, com o nome da tela | D | B-09 | `DELETE /tv-telas/:id` · `/painel/tv` (ticket 17 do front) | `tv-wall.test.ts`, `auditoria.test.ts` |

#### Exportação e auditoria

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-EXP-01 | Exportar o resumo dos indicadores em Excel, com os filtros aplicados | E | B-10 | `GET /exportacoes/resumo.xlsx` | `exportacao.test.ts` |
| RF-EXP-02 | Exportar as avaliações detalhadas em Excel (avaliações, itens e comentários). **Aceite:** telefones só para quem tem `contatos:ver`; as interrompidas saem com a nota vazia e "Não" na coluna "Concluída" | E | B-10 | `GET /exportacoes/respostas.xlsx` | `exportacao.test.ts` |
| RF-EXP-03 | Exportar o resumo em PDF | D | RN-14 | `GET /exportacoes/resumo.pdf` | `exportacao-pdf.test.ts` |
| RF-AUD-01 | Registrar ações sensíveis: login, convite gerado e aceito, troca e redefinição de senha, mudanças em usuários, perguntas (com as sugestões do motivo), sugestões do comentário, setores, categorias, turnos, telas de TV e configurações, exportações, telefones revelados e a importação e a confirmação das escalas. **Aceite:** a linha entra na mesma transação da mudança, com o antes e o depois nas edições, e guarda os setores da ação e os de quem fez | E | Segurança, LGPD | `src/database/auditoria.ts` | `auth.test.ts`, `usuarios.test.ts`, `perguntas.test.ts`, `contatos.test.ts`, `exportacao.test.ts`, `auditoria.test.ts` |
| RF-AUD-02 | Consultar o registro de ações: quem fez, o quê, sobre o quê, o que mudou e quando, com filtros por período, pessoa, ação e setor. **Aceite:** o Super Admin vê tudo, com o IP; o Gestor, as ações das pessoas dos seus setores, sem setor de fora e sem o IP; a Ouvidoria e o Visualizador, nada. Nenhuma rota edita ou apaga uma linha | E | Segurança, ticket 23 | `GET /auditoria`, `GET /auditoria/pessoas` | `auditoria.test.ts`, `auditoria.leitura.test.ts` |

#### Escalas

As regras estão em [`escalas.md`](escalas.md). A tela é o ticket 23 do front.

| ID | Requisito e critério de aceite | Prior. | Origem | Rota da API / tela | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-ESC-01 | Importar a planilha de escala que o hospital já mantém e ver a prévia antes de gravar (Super Admin e Gestor, nos seus setores). **Aceite:** colunas achadas pelo nome, com os sinônimos; horário como texto ou hora do Excel; os problemas de cada linha, com o número dela; nada muda até a confirmação; 400 para o arquivo que não é `.xlsx`, passa de 5 MB ou não tem as colunas obrigatórias | E | B-06 | `POST /escalas/importar` · `/painel/escalas` | `escalas.test.ts`, `escalas.leitura.test.ts` |
| RF-ESC-02 | Os turnos e os setores acompanham a planilha. **Aceite:** só o Super Admin recebe as propostas (ajustar ou criar um turno; criar, juntar ou deixar de fora um setor novo; desativar o setor fora da planilha) e escolhe o que aplicar; o Gestor importa só as linhas dos seus setores; cada mudança vai para o registro de ações | E | B-06 | `POST /escalas/:id/confirmar` | `escalas.test.ts`, `escalas.planejamento.test.ts` |
| RF-ESC-03 | Confirmar a escala. **Aceite:** tudo numa transação só; as linhas com problema ficam de fora; a semanal vale da data de início em diante, e a com datas, nos dias dela; vale a confirmada mais recente; só quem importou confirma; 409 se os turnos ou os setores mudaram depois da prévia | E | B-06 | `POST /escalas/:id/confirmar` · `/painel/escalas` | `escalas.test.ts` |
| RF-ESC-04 | Ligar cada avaliação à equipe do plantão. **Aceite:** `VINCULADA_EQUIPE`, um vínculo por plantão do setor, do dia e do turno, ou `NAO_VINCULADA`; a avaliação da noite pega também o plantão da véspera; a que chega depois já entra ligada; o detalhe da avaliação mostra quem estava no plantão, e a TV, a pesquisa, o PDF do resumo e o log nunca mostram nomes | E | B-06, RN-15 | `GET /respostas/:id` · Detalhe da avaliação | `escalas.test.ts` |
| RF-ESC-05 | Listar as escalas importadas e baixar o modelo básico da planilha. **Aceite:** as confirmadas dos setores da pessoa e os rascunhos dela | D | B-06 | `GET /escalas`, `GET /escalas/modelo.xlsx` · `/painel/escalas` | `escalas.test.ts` |

#### Acessibilidade e ajuda

| ID | Requisito e critério de aceite | Prior. | Origem | Onde | Teste |
| --- | --- | --- | --- | --- | --- |
| RF-ACE-01 | Ajustar o tamanho do texto e ligar o VLibras pelo menu de acessibilidade | D | Persona Sônia | Front | Front `stores/acessibilidade.test.ts`, `lib/vlibras.test.ts` |
| RF-AJU-01 | Ajuda em cada tela do painel e o passo a passo para colocar a TV no ar | D | Ouvidoria | Front | Front `ajuda/secoes.test.ts` (em revisão, no PR #27 do front) |

### 3.3 Requisitos não funcionais (ISO/IEC 25010)

| ID | Característica | Requisito | Como se verifica |
| --- | --- | --- | --- |
| RNF-ADE-01 | Adequação funcional | Todo pedido do briefing tem requisito, implementação e teste, ou está registrado como adiado com o motivo | Matriz da seção 4 |
| RNF-DES-01 | Eficiência de desempenho | Quem abre a pesquisa não baixa o código do painel nem dos gráficos: cada área é carregada só quando acessada | `lazy()` em `src/app/router.tsx` do front |
| RNF-DES-02 | Eficiência de desempenho | Os indicadores são contados no banco, numa consulta por indicador, com índices nos filtros do painel | [`mapeamento-classes-e-consultas.md`](mapeamento-classes-e-consultas.md) |
| RNF-DES-03 | Eficiência de desempenho | A exportação lê as avaliações em lotes de 500, sem a memória crescer com o período | `exportacao.service.ts`, `exportacao.test.ts` |
| RNF-COM-01 | Compatibilidade | A mesma interface atende celular, tablet, computador, totem e TV | Teste nos aparelhos (homologação, ticket 20) |
| RNF-COM-02 | Compatibilidade | Front e API conversam por um contrato OpenAPI versionado; uma mudança que quebre o contrato impede a compilação do front | `tests/contrato.test.ts`; `pnpm api:tipos` no front |
| RNF-USA-01 | Usabilidade | Botões de pelo menos 48 px; texto da pesquisa de pelo menos 18 px | Inspeção da tela |
| RNF-USA-02 | Usabilidade | Contraste no nível AA da WCAG; a nota nunca depende só da cor (cada rostinho tem texto, de "Muito ruim" a "Muito bom") | Verificação de contraste; inspeção |
| RNF-USA-03 | Usabilidade | Uma pergunta por tela, "Pular" sempre visível, sem login para o paciente | Front `fluxo.test.ts` |
| RNF-USA-04 | Usabilidade | Navegação por teclado e rótulos para leitor de tela | Componentes Radix (shadcn/ui); inspeção |
| RNF-CON-01 | Confiabilidade | Envio idempotente: rede instável ou clique duplo não duplicam a avaliação | `pesquisa.test.ts` |
| RNF-CON-02 | Confiabilidade | `GET /api/health` responde se a API e o banco estão no ar | `health.test.ts` |
| RNF-CON-03 | Confiabilidade | Backup diário do banco às 3h, com 7 cópias diárias e 4 semanais e uma cópia fora do servidor | `infra/backup/`, `tests/producao.test.ts` |
| RNF-CON-04 | Confiabilidade | A TV mantém os últimos números se a rede cair | Homologação |
| RNF-SEG-01 | Segurança | Senhas com argon2id; nunca gravadas nem registradas em log | `password.test.ts` |
| RNF-SEG-02 | Segurança | Token de acesso de 15 min; refresh de 7 dias, trocado a cada uso, em cookie `HttpOnly`, `Secure` e `SameSite=Strict`, revogável | `auth.test.ts`, `tokens.test.ts` |
| RNF-SEG-03 | Segurança | Login limitado a 5 erros em 15 min por IP e e-mail; convite, a 5 códigos errados por convite e 20 falhas em 15 min por IP; ativação da TV por código, a 10 falhas em 15 min por IP; pesquisa limitada a 30 envios em 15 min por IP | `auth.test.ts`, `convites.test.ts`, `codigo-da-tela.test.ts`, `pesquisa.test.ts` |
| RNF-SEG-04 | Segurança | Permissão e escopo de setor conferidos no backend em toda rota; listagens nunca devolvem outro setor | `permissoes.test.ts` e os testes de cada módulo |
| RNF-SEG-05 | Segurança | Telefone cifrado com AES-256-GCM, mascarado nas telas, revelado só com permissão e sempre auditado | `crypto.test.ts`, `contatos.test.ts` |
| RNF-SEG-06 | Segurança | Toda entrada validada (Zod); SQL sempre parametrizado | `middlewares.test.ts`, `injecao.test.ts` |
| RNF-SEG-07 | Segurança | Logs em JSON sem senha, token, cookie nem telefone | `src/config/logger.ts`, `middlewares.test.ts` |
| RNF-SEG-08 | Segurança | HTTPS em produção; cabeçalhos de segurança (`helmet`) | Infra; `middlewares.test.ts` |
| RNF-MAN-01 | Manutenibilidade | Código em camadas (rotas, controller, service, repository), TypeScript `strict`, lint e formatação automáticos | CI |
| RNF-MAN-02 | Manutenibilidade | Testes automatizados nos dois repositórios, rodando no CI em todo PR; cobertura da API acima de 90% das instruções | [`plano-e-relatorio-de-testes.md`](plano-e-relatorio-de-testes.md) |
| RNF-POR-01 | Portabilidade | A aplicação roda em Docker, com a mesma configuração numa VPS, no servidor do hospital ou numa plataforma gerenciada | `infra/docker-compose.prod.yml`, `tests/producao.test.ts` |
| RNF-POR-02 | Portabilidade | As variáveis de ambiente são validadas ao iniciar; sem uma delas, a API não sobe | `src/config/env.test.ts` |
| RNF-PRI-01 | Segurança (privacidade) | A pesquisa não pede nome, documento nem prontuário, e o IP do paciente não é gravado | Modelo de dados |

A ISO/IEC 25010 ganhou uma revisão em 2023, que renomeia algumas características (por exemplo, "usabilidade" passa a "capacidade de interação"). Os requisitos acima continuam os mesmos em qualquer uma das versões.

### 3.4 Regras de negócio

| ID | Regra | Decisão |
| --- | --- | --- |
| RN-01 | Pergunta obrigatória | NPS de 0 a 10, obrigatório para terminar a pesquisa; não é uma pergunta editável pelos gestores |
| RN-02 | Ordem | A pesquisa fecha com o NPS. Cada resposta é gravada na hora em que é dada: a avaliação nasce na primeira resposta, e a nota de 0 a 10 a conclui. O comentário e o telefone chegam depois da nota, como complemento |
| RN-03 | Demais perguntas | Todas podem ser puladas; pergunta pulada não gera registro, e voltar e pular uma pergunta apaga a resposta dada. Avaliação sem resposta nenhuma não existe |
| RN-04 | Notas baixas | Escala de 1 a 5: 3 ou menos é baixa, 1 é baixíssima. NPS: 0 a 6 é baixa, 0 a 2 é baixíssima. Os limites ficam no banco e são ajustáveis, o que não é recomendado; cada avaliação guarda os de quando nasceu |
| RN-05 | Retorno ao paciente | Telefone opcional, com consentimento: na web, oferecido a todos no fim; no totem, só na avaliação baixa |
| RN-06 | Setor | Definido pelo endereço (`/s/:setor`, `/totem/:setor`), cada setor com o seu totem, ou escolhido na pesquisa geral (`/avaliar` e, no aparelho do hospital que atende todos, `/totem`) |
| RN-07 | Vários setores | Na pesquisa geral, uma nota de 0 a 10 vale para todos os setores escolhidos; uma avaliação por setor, cada uma classificada pelas notas do próprio setor; comentário e telefone vão para o setor que a pessoa indicar |
| RN-08 | Envio repetido | A mesma chave de idempotência devolve a avaliação já gravada, com um token novo |
| RN-09 | Totem | Reinicia sozinho de 10 a 15 s depois do envio, limpando tudo. Sem toque no meio da pesquisa, de 30 a 300 s, pergunta se a pessoa ainda está lá. O Super Admin escolhe os dois tempos (RN-18), os mesmos em todos os aparelhos. Nos aparelhos do hospital abre-se sempre um link de totem, e nunca o `/avaliar`, que não tem limite de tempo |
| RN-10 | Cadastros | O Super Admin cria setores; os gestores criam e editam as perguntas dos seus setores |
| RN-11 | Dispositivos | Celular, computador, tablet e totem; a mesma tela atende todos |
| RN-12 | Progresso | Barra discreta, sem mostrar quantas perguntas existem |
| RN-13 | E-mail | Gestor, Ouvidoria e Super Admin recebem e-mail em nota baixíssima (fase 2) |
| RN-14 | Exportação | Excel (principal) e PDF, gerados no backend, com filtros e permissões |
| RN-15 | TV Wall | Só avaliações gerais, sem comentários nem reclamações |
| RN-16 | WhatsApp | A API fica preparada (fase 3) |
| RN-17 | Pulseira | Fora do projeto |
| RN-18 | Configurações | `nps_limite_baixa` 6, `nps_limite_baixissima` 2, `escala_limite_baixa` 3, `escala_limite_baixissima` 1, `escala_motivo_ate_nota` 2, `totem_reinicio_segundos` 15, `totem_inatividade_segundos` 60, `texto_limite_caracteres` 500 e o texto do NPS. O Super Admin muda o texto do NPS em Perguntas e as outras em `/configuracoes`, cada uma na sua faixa: reinício do totem de 10 a 15 s, tempo sem toque de 30 a 300 s, `nps_limite_baixa` de 1 a 8, `nps_limite_baixissima` de 0 a 7, `escala_limite_baixa` de 2 a 4, `escala_limite_baixissima` de 1 a 3, `escala_motivo_ate_nota` de 1 a 4 e `texto_limite_caracteres` de 200 a 1.000. O limite da baixíssima fica sempre abaixo do da baixa. Mudar os limites de nota, o do motivo ou o dos textos não é recomendado, e a tela avisa em destaque |
| RN-19 | Classificação | A classificação da avaliação é a pior entre o NPS, se houver, e as notas de 1 a 5, refeita a cada gravação e calculada só pela API, sempre pelos limites que a avaliação guarda desde que nasceu: mudar um limite vale para as avaliações novas e não reclassifica nenhuma das que já existem |
| RN-20 | Motivo da nota ruim | Na escala de 1 a 5, a nota até `escala_motivo_ate_nota` (2) pergunta o motivo, que dá para pular (a API aceita o motivo até a nota 4, para quem está com a pesquisa aberta quando o limite muda); o motivo fica no item, não muda a classificação e só aparece para quem vê as respostas |
| RN-21 | Sugestões de resposta | O motivo da nota ruim e o comentário podem oferecer frases prontas, que a pessoa toca e pode mudar antes de enviar; até 5 por lista, escolhidas por quem cuida das perguntas do setor. O motivo e o comentário continuam texto livre |
| RN-22 | Avaliação interrompida | Quem para antes da nota de 0 a 10 deixa as respostas que deu: elas contam nas médias, nas categorias, no ranking e nas notas baixas. O NPS, os promotores, os neutros e os detratores contam só as avaliações com a nota, e o número ao lado do NPS é o de quem deu a nota |
| RN-23 | Atendimento do pedido de retorno | O pedido fica na fila (`NOVO` ou `PENDENTE`) até alguém o assumir (`EM_ATENDIMENTO`); só o responsável vê o telefone, registra ligações e encerra (`RESOLVIDO`), e o Super Admin pode devolver o de qualquer pessoa e ver qualquer telefone. `CONTATO_FEITO` exige uma ligação atendida; os outros desfechos, pelo menos uma ligação. Cada passo fica no histórico, com quem fez e quando |

### 3.5 Requisitos de dados

As entidades, os atributos, as chaves e as restrições estão em [`modelo-de-dados-e-requisitos.md`](modelo-de-dados-e-requisitos.md).

### 3.6 Privacidade e LGPD

- Coleta mínima: a pesquisa é anônima; o único dado pessoal é o telefone, opcional e com consentimento explícito.
- O telefone é cifrado no banco, mascarado nas telas e revelado só com permissão, a quem assumiu o pedido (ou ao Super Admin), sempre com registro na auditoria.
- O que foi conversado com o paciente num pedido de retorno tem a mesma proteção do telefone: só aparece para quem pode ver os pedidos.
- Nenhum dado pessoal vai para os logs, para a TV ou para as exportações de quem não tem permissão.
- O texto da pesquisa evita prometer anonimato absoluto ("Você pode responder sem informar nome ou telefone"), porque um comentário livre pode identificar alguém.
- O prazo de retenção das respostas e dos telefones depende do hospital (seção 5).

## 4. Rastreabilidade do briefing

### 4.1 Funcionalidades pedidas pelo hospital

| Briefing | Pedido do hospital | Regras | Requisitos | Implementação | Situação | Observação |
| --- | --- | --- | --- | --- | --- | --- |
| B-01 | Pesquisa por setor, cada um com endereço e QR Code próprios | RN-06 | RF-PES-01, RF-SET-01..04 | `/s/:setor`, `/totem/:setor`; QR Code em Setores | ✅ MVP | |
| B-02 | Apenas uma pergunta obrigatória (a classificação geral); as demais opcionais | RN-01, RN-02, RN-03 | RF-PES-04, RF-PES-05 | `respostas.nps` vazio só na avaliação interrompida, amarrado a `concluida_em` | ✅ MVP | **Mudança registrada:** no levantamento de setembro, a classificação geral era de 1 a 5; o plano de 29/10 adotou o NPS de 0 a 10 como a única nota obrigatória, e as notas de 1 a 5 ficaram nas perguntas de cada etapa. Em 03/12/2026 (ticket 30), a pedido do professor, cada resposta passou a ser gravada na hora: a nota de 0 a 10 continua obrigatória para terminar, mas a avaliação existe sem ela. A confirmação do hospital está na seção 5 |
| B-03 | Só toques: rostinhos, botões grandes, etapas curtas, no celular e no tablet | RN-11 | RF-PES-04, RNF-USA-01..03 | Escala de rostinhos com texto, uma pergunta por tela | ✅ MVP | |
| B-04 | Perguntas pela jornada do paciente (Recepção, Triagem, Enfermagem, Médico), exibidas só quando fizerem sentido | RN-03, RN-10 | RF-PER-01..03, RF-CAT-01, RF-DSH-04 | Categorias comuns e perguntas próprias de cada setor, na ordem da jornada | 🟡 MVP | "Quando fizer sentido" foi resolvido **por setor**: cada setor só tem as perguntas que se aplicam a ele. Não há pergunta condicional dentro do mesmo setor; o modelo comporta isso no futuro |
| B-05 | Espaço para elogio, reclamação ou sugestão, sem identificação ou com telefone para retorno da Ouvidoria | RN-05, RN-23 | RF-PES-08..10, RF-CON-01..06 | Complemento depois do NPS; pedidos de retorno no painel, com o atendimento de cada um (ticket 32) | ✅ MVP | O elogio é convidado também nas avaliações boas |
| B-06 | Cruzar a avaliação com a escala mensal (setor + data + turno) para saber a equipe envolvida | — | RF-PES-03, RF-TUR-01, RF-ESC-01..05 | A importação das escalas (`/escalas`) liga cada avaliação aos plantões do setor, do dia e do turno; o detalhe da avaliação mostra a equipe | ✅ Ticket 25 | O formato da planilha e as regras do vínculo estão em [`escalas.md`](escalas.md). A tela é o ticket 23 do front, e as notas por equipe no dashboard ficam para a fase 2. O cruzamento não atribui nota a um profissional sem evidência |
| B-07 | Perfis: Super Admin, Admin de Setor, Gestão, Ouvidoria e Visualizador | RN-10 | RF-AUT-01..05, RF-AUT-07, RF-USU-01..04 | 4 perfis: `SUPER_ADMIN`, `GESTOR`, `OUVIDORIA`, `VISUALIZADOR` | 🟡 MVP | O plano definiu 4 perfis: as funções de "Admin de Setor" e de "Gestão" ficaram no `GESTOR`, que gerencia as perguntas e vê os indicadores e as avaliações dos seus setores. Permissões extras por usuário, para o que o perfil não cobrir, ficam para a fase 2 |
| B-08 | Dashboard em tempo real, do hospital ao setor, ao turno e à equipe | — | RF-DSH-01..08 | Painel com filtros por setor, turno, canal e período; atualização a cada 60 s | 🟡 MVP | "Tempo real" por consulta a cada 60 s (SSE na fase 3); o nível da equipe vem com as escalas (fase 2) |
| B-09 | TV Wall com indicadores para exibição em tela | RN-15 | RF-TV-01..06 | `/tv#<token>`, só números agregados | ✅ MVP | |
| B-10 | Exportação dos dados em Excel | RN-14 | RF-EXP-01..02 | Excel com abas (resumo, avaliações, itens, comentários) | ✅ MVP | O PDF do resumo (RF-EXP-03) foi além do pedido |
| L-01 | Substituir o link do Google Forms, em que a pessoa escolhia o setor (levantamento de 26/11) | RN-07 | RF-PES-02, RF-PES-10 | `/avaliar` | ✅ MVP | O telefone passou a ser oferecido a todos na web, como no Forms |

**Resumo:** dos 10 pedidos do briefing, 6 estão completos no MVP, 3 estão no MVP com uma adaptação registrada (B-04, B-07 e B-08) e 1 fica para a fase 2 (B-06), com o setor, o dia e o turno já gravados para o cruzamento.

### 4.2 Decisões de produto pedidas no briefing

| Pergunta do briefing | Decisão | Onde está |
| --- | --- | --- |
| A pergunta obrigatória é NPS (0 a 10) ou rostinhos (1 a 5)? No início ou no fim? | NPS, **no fim**: as perguntas da jornada vêm antes, cada resposta é gravada na hora, e a nota de 0 a 10 conclui a avaliação. Os rostinhos ficam nas perguntas de cada etapa | RN-01, RN-02, RN-22 |
| A partir de qual nota encaminhar à Ouvidoria? | NPS até 6 ou nota de 1 a 5 até 3 é avaliação baixa; NPS até 2 ou nota 1 é baixíssima. Os limites são ajustáveis, o que não é recomendado, e uma mudança só vale para as avaliações novas | RN-04, RN-18, RN-19 |
| Como estimular quem teve boa experiência a responder? | Convite neutro, pesquisa curta e só por toques, QR Code em cada setor e espaço para elogio também nas avaliações boas | RF-PES-08, RNF-USA-03 |
| Como vincular à equipe sem responsabilizar injustamente um profissional? | O MVP grava setor, dia e turno; o vínculo com a escala (ticket 25) liga a avaliação à equipe do plantão, ou a deixa "não vinculada", e nunca a um profissional sozinho, que pede uma evidência de quem atendeu. A TV nunca mostra resultado individual | B-06, RN-15 |
| LGPD: que dados guardar, por quanto tempo, quem vê o telefone? | Só o telefone, opcional, cifrado; visto pela Ouvidoria e pelo Super Admin, com auditoria. Prazo de retenção a definir com o hospital | RNF-SEG-05, RNF-PRI-01, seção 5 |
| O que a TV pública pode mostrar? | Só números agregados: NPS, volume, NPS por setor, evolução e destaques positivos. Nada de comentários, reclamações ou dados pessoais | RF-TV-03, RN-15 |
| Totem, tablet ou celular: qual priorizar? | Os dois, com a mesma tela: o celular (QR Code) alcança quem responde depois, em casa; o totem alcança quem tem menos familiaridade com tecnologia | RN-06, RN-11 |

## 5. Validação com o hospital

O que ainda depende da confirmação do hospital, com o valor que o sistema usa até lá.

| Item | Valor provisório no sistema | Confirmação do hospital |
| --- | --- | --- |
| Turnos oficiais e horários | Manhã (07:00–13:00), Tarde (13:00–19:00), Noite (19:00–07:00) | Decidido pelo time em 03/12/2026 (ticket 24): os da planilha de escala, que a importação ajusta se a oficial trouxer outros. Falta a planilha oficial |
| Formato da planilha de escala | O da planilha simulada, em [`escalas.md`](escalas.md) | Decidido pelo time em 03/12/2026 (ticket 24): a importação lê a planilha que o hospital já mantém. Falta a planilha oficial e quem a mantém em cada setor |
| Texto final da pergunta do NPS | "De 0 a 10, qual a probabilidade de você recomendar o hospital a alguém?" | Pendente |
| NPS de 0 a 10 como a única nota obrigatória (B-02) | NPS | Pendente |
| Quem pode ver os telefones | Ouvidoria e Super Admin | Pendente |
| Prazo de retenção das respostas e dos telefones | Sem prazo (nada é apagado) | Pendente |
| Setores, perguntas e gestores do piloto | Dados de demonstração | Pendente |
| Domínio e hospedagem | Indefinidos (ticket 20) | Pendente |
| Modelo dos totens (sistema e navegador) e local das TVs | Indefinidos | Pendente |
| Perguntar se quem responde é paciente ou acompanhante | Não perguntado | Pendente |

Cada confirmação entra aqui com a data e quem confirmou, e o roteiro de aceite das funcionalidades acontece na homologação (ticket 20).
