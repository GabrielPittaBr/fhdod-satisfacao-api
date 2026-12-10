# 32 — Atendimento dos pedidos de retorno: assumir, registrar as ligações e encerrar

**Issue:** [#72](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/72). O número não é o do ticket porque os números de 32 a 71 já eram issues ou pull requests.

**O que construir:** Hoje a lista de pedidos de retorno só mostra quem pediu o contato e deixa revelar o telefone. Não dá para saber se alguém já ligou, o que a pessoa disse nem se o caso terminou, e duas pessoas da Ouvidoria podem ligar para o mesmo paciente. Este ticket traz a gestão dos retornos que o plano deixou para a fase 2:

- quem vai ligar **assume** o pedido, que sai da fila das outras pessoas;
- depois de cada tentativa, **registra a ligação**: se a pessoa atendeu e como foi a conversa;
- no fim, **encerra** o pedido com um desfecho e uma mensagem, como "Paciente atendido. Explicamos o horário de visitas e ele agradeceu o retorno."

Cada passo fica no histórico do pedido, com quem fez e quando. O front (ticket 25 de lá, GabrielPittaBr/fhdod-satisfacao-web#67) liga isso à tela de pedidos de retorno.

**O ciclo de um pedido:**

| Status | Quando | Quem age |
| --- | --- | --- |
| `NOVO` | O paciente deixou o telefone e ninguém pegou o pedido ainda | Qualquer pessoa com `contatos:gerenciar` assume |
| `EM_ATENDIMENTO` | Alguém assumiu e está tentando o contato | Só o responsável registra ligações, devolve ou encerra; o Super Admin pode devolver |
| `PENDENTE` | Já teve ligação, mas o responsável devolveu o pedido para a fila | Qualquer um assume de novo, vendo as tentativas anteriores |
| `RESOLVIDO` | Encerrado, com o desfecho e a mensagem | Ninguém: fica só para consulta |

Os quatro status já existem no banco (`status_retorno`), no contrato e nos rótulos do front; até aqui, todo pedido ficava `NOVO`. A permissão `contatos:gerenciar` também já existe, com o Super Admin e a Ouvidoria, e só falta ser usada.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

- [x] Tabela `contato_historico`, a do plano, ampliada: `id`, `contato_id`, `evento` (`ASSUMIU`, `LIGACAO`, `DEVOLVEU`, `ENCERROU`), `status_anterior`, `status_novo`, `resultado` (só na ligação: `ATENDEU`, `NAO_ATENDEU`, `CAIXA_POSTAL` ou `NUMERO_ERRADO`), `observacao` (texto, nula), `usuario_id` e `criado_em`, com índice em `contato_id`. `contatos_retorno` ganha `assumido_em` e `desfecho` (`CONTATO_FEITO`, `SEM_CONTATO` ou `NUMERO_ERRADO`, nulo até o encerramento). A mensagem do encerramento vai em `observacoes` e a hora em `resolvido_em`, colunas que já existem.
- [x] `POST /contatos/:id/assumir` (`contatos:gerenciar`): o pedido `NOVO` ou `PENDENTE` passa a `EM_ATENDIMENTO`, com quem assumiu em `responsavel_id` e a hora em `assumido_em`. A troca é um `UPDATE` só, que confere o status e o responsável na mesma instrução, como o complemento da pesquisa faz com o token: dois cliques ao mesmo tempo gravam um só, e o outro recebe 409 com "Maria Souza já assumiu este pedido.". Pedido com outra pessoa ou `RESOLVIDO` também dá 409. Assumir de novo um pedido que já é seu devolve 200 sem mudar nada.
- [x] `POST /contatos/:id/ligacoes` (`contatos:gerenciar`, só o responsável): `{ resultado, observacao }`. A observação ("como foi a conversa") é obrigatória quando o resultado é `ATENDEU` e opcional nos outros; sem os espaços das pontas, não vazia quando vier e até 2.000 caracteres (constante em `src/shared/constants/`). O status continua `EM_ATENDIMENTO`, e a hora é a do servidor. Pedido na fila dá 409 com "Assuma o pedido antes de registrar a ligação."; com outra pessoa ou encerrado, 409 também.
- [x] `POST /contatos/:id/devolver` (o responsável, ou o Super Admin em qualquer pedido `EM_ATENDIMENTO`): `{ observacao? }`, com os mesmos limites. O pedido volta para a fila sem responsável: `PENDENTE` se já teve ligação registrada e `NOVO` se não teve, para quem assumiu por engano. O Super Admin devolve o pedido de outra pessoa quando ela sai de férias ou deixa o hospital; a Ouvidoria só devolve os seus.
- [x] `POST /contatos/:id/encerrar` (só o responsável): `{ desfecho, mensagem }`. A mensagem é obrigatória, sem os espaços das pontas, não vazia e até 2.000 caracteres. `CONTATO_FEITO` exige pelo menos uma ligação `ATENDEU`; `SEM_CONTATO` e `NUMERO_ERRADO` exigem pelo menos uma ligação registrada. Fora disso, 400 em `desfecho`, com a explicação. O pedido vai a `RESOLVIDO`, e a partir daí não aceita mais nenhuma ação (409).
- [x] Todas as ações respondem com o pedido atualizado, no formato da lista, respeitam o escopo de setor como a revelação já faz (404 se o pedido não existe, 403 fora do setor; Gestor e Visualizador, 403 pela permissão) e gravam a troca de status, a linha do histórico e a da auditoria numa transação só.
- [x] A auditoria registra cada ação (`assumiu_pedido_de_retorno`, `registrou_ligacao`, `devolveu_pedido_de_retorno` e `encerrou_pedido_de_retorno`) com o pedido, o setor, os status e o resultado ou desfecho, **sem os textos**: o que foi conversado com o paciente fica só no histórico do pedido.
- [x] Os textos das ligações, das devoluções e do encerramento são dados do paciente, como o telefone: só quem tem `contatos:ver` os vê, no escopo de sempre, e eles nunca vão para os logs, para a TV, para o PDF nem para as planilhas.
- [x] `GET /contatos` ganha, em cada pedido, `responsavel` (`{ id, nome }` ou `null`), `assumidoEm`, `ligacoes` (quantas foram registradas), `ultimaLigacao` (`{ resultado, em }` ou `null`) e `encerramento` (`{ desfecho, mensagem, em, por: { id, nome } }`, ou `null` se o pedido não foi encerrado). E ganha os filtros `status` (um ou mais, separados por vírgula) e `meus` (`true`: só os que estão com quem pergunta). Sem filtros, a lista continua igual à de hoje.
- [x] `GET /contatos/:id` (`contatos:ver`, com escopo): o pedido, no formato da lista, com o `historico` do mais antigo para o mais recente, cada linha como `{ evento, statusAnterior, statusNovo, resultado, observacao, usuario: { id, nome }, em }`.
- [x] A revelação do telefone (`POST /contatos/:id/revelar-telefone`) passa a exigir o pedido assumido por quem revela: quem vê o número é quem vai ligar, e a auditoria fica ligada ao atendimento. O Super Admin continua podendo revelar qualquer pedido. Pedido na fila, com outra pessoa ou encerrado dá 409 com a explicação ("Assuma o pedido para ver o telefone.").
- [x] Os dados de demonstração ganham pedidos nos quatro status, com ligações, devoluções e encerramentos inventados, para a demonstração pública mostrar o ciclo inteiro.
- [x] O plano registra o ciclo em "Regras de negócio atualizadas", troca o `PATCH /contatos/:id/status` da tabela de rotas pelas rotas novas, tira `contato_historico` e `contatos:gerenciar` da fase 2 e atualiza o modelo de dados e o item "Gestão da ouvidoria" da fase 2. Os comentários do enum `StatusRetorno`, no schema, e de `src/shared/constants/status-de-retorno.ts` deixam de dizer que todo pedido fica `NOVO`.
- [x] Testes de integração: **assumir** (dos dois status de origem; dois pedidos ao mesmo tempo, com um 200 e um 409; pedido com outra pessoa; encerrado; o próprio de novo); **ligação** (só o responsável; observação obrigatória quando atendeu; limites do texto); **devolver** (volta a `NOVO` ou a `PENDENTE`; o Super Admin devolve o de outra pessoa e a Ouvidoria não); **encerrar** (mensagem obrigatória; regra do desfecho; depois de encerrado, nada mais passa); **revelação** presa ao responsável e livre para o Super Admin; escopo, Gestor e Visualizador sem acesso; histórico completo e auditoria sem os textos; campos e filtros novos da lista.
- [x] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **Reabrir um pedido encerrado** e **passar um pedido direto para outra pessoa**: por enquanto, quem não vai mais ligar devolve o pedido para a fila, e a outra pessoa assume.
- **Prazo e alerta** para pedido parado na fila ou com alguém há muito tempo, e o número de pedidos na fila no menu ou no dashboard.
- **Situação do retorno na planilha de respostas** e indicadores de retorno no dashboard.
- **Apagar o telefone depois do encerramento**: o prazo de retenção depende do hospital, como diz o plano.

**Branch:** `feat/32-atendimento-dos-pedidos-de-retorno`, criada a partir da `develop` atualizada. O PR volta para a `develop`.
