# Atendimento dos pedidos de retorno: assumir, registrar as ligações e encerrar

09/12/2026 · Agente (Claude Code)

> Ticket [32](../tickets/32-atendimento-dos-pedidos-de-retorno.md), issue [#72](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/72). A lista de pedidos de retorno só mostrava quem pediu o contato. Agora quem vai ligar assume o pedido, registra cada ligação e o encerra com um desfecho e uma mensagem, e cada passo fica no histórico. O telefone completo só aparece para quem assumiu o pedido. A tela é o ticket 25 do front (GabrielPittaBr/fhdod-satisfacao-web#67), que começa depois deste PR.

## O que foi feito

- **Migration `20261209220000_atendimento_dos_pedidos_de_retorno`:** a tabela `contato_historico`, os tipos `evento_retorno`, `resultado_ligacao` e `desfecho_retorno`, e `assumido_em` e `desfecho` em `contatos_retorno`. Três CHECKs, no fim, amarram o status ao responsável (só o assumido e o encerrado têm um), o encerramento ao `RESOLVIDO` (desfecho, mensagem e hora, os três ou nenhum) e o resultado à ligação. Índices em `contato_historico(contato_id)` e em `contatos_retorno(responsavel_id)`, que o filtro `meus` usa.
- **`POST /contatos/:id/assumir`:** o pedido `NOVO` ou `PENDENTE` fica `EM_ATENDIMENTO`, com quem assumiu e a hora. O `UPDATE` confere o status e o responsável na mesma instrução: de dois cliques ao mesmo tempo, um grava, e o outro recebe 409 com "Maria Souza já assumiu este pedido.". Assumir o que já é seu devolve 200 sem gravar nada, também em cliques repetidos.
- **`POST /contatos/:id/ligacoes`:** só o responsável, com o resultado e como foi a conversa, obrigatória quando a pessoa atendeu.
- **`POST /contatos/:id/devolver`:** o responsável, ou o Super Admin no pedido de qualquer pessoa. Volta a `PENDENTE` se já teve ligação e a `NOVO` se não teve. O corpo pode nem vir.
- **`POST /contatos/:id/encerrar`:** só o responsável, com o desfecho e a mensagem. `CONTATO_FEITO` exige uma ligação atendida, e os outros, pelo menos uma ligação; fora disso, 400 em `desfecho`. Depois, nenhuma ação passa (409).
- **`GET /contatos/:id`:** o pedido, no formato da lista, com o `historico`.
- **`GET /contatos`:** `responsavel`, `assumidoEm`, `ligacoes`, `ultimaLigacao` e `encerramento` em cada pedido, e os filtros `status` (um ou mais, separados por vírgula) e `meus`.
- **`POST /contatos/:id/revelar-telefone`:** só para quem assumiu o pedido; o Super Admin continua revelando qualquer um. Para os outros, 409.
- **Auditoria:** `assumiu_pedido_de_retorno`, `registrou_ligacao`, `devolveu_pedido_de_retorno` e `encerrou_pedido_de_retorno`, com o pedido, o setor, os status e o resultado ou o desfecho, sem os textos. No registro de ações, o alvo é a resposta do pedido, como na revelação do telefone. Cada ação grava o pedido, o histórico e a auditoria numa transação só.
- **Textos do atendimento:** só nas rotas dos contatos. O logger oculta `observacao`, `observacoes` e `mensagem`, e a conta só de leitura da banca (`infra/banco/leitura-da-banca.sql`) lê o histórico e os pedidos sem os textos.
- **Dados de demonstração:** cada pedido segue um roteiro inventado (`prisma/seeds/demonstracao/atendimentos.ts`), em dias úteis e horário comercial, com as regras da API. Num banco novo: 27 pedidos, 5 na fila (3 `NOVO` e 2 `PENDENTE`), 2 em atendimento e 20 encerrados.
- **Contrato:** `openapi.json` regenerado, com as cinco rotas novas e os schemas `PedidoRetornoDetalhe`, `PassoDoRetorno`, `PessoaDoRetorno`, `NovaLigacao`, `DevolucaoDoRetorno`, `NovoEncerramento`, `EventoDoRetorno`, `ResultadoDaLigacao` e `DesfechoDoRetorno`. Os campos novos do `PedidoRetorno` são opcionais no contrato, e a API sempre os manda.
- **Documentação:** o plano (a regra "Atendimento do pedido de retorno", o modelo de dados, as rotas, as permissões, a LGPD e a fase 2), os requisitos (RN-23 e RF-CON-03 a 06), o modelo de dados, o mapeamento das consultas, a arquitetura, a segurança, o `AGENTS.md` e o README.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Toda ação começa por um `UPDATE` que confere o status e o responsável lidos antes | É o que o ticket pede para assumir, e o mesmo risco existe nas outras: o Super Admin pode devolver o pedido enquanto o responsável registra a ligação. O `UPDATE` trava a linha, e as ligações são contadas depois dele, então o status da devolução e a regra do desfecho não usam uma contagem velha |
| Quem perde a corrida lê o pedido de novo, até 3 vezes, antes de responder | A segunda leitura dá a mensagem certa, com o nome de quem assumiu. Ela também faz os cliques repetidos da mesma pessoa darem 200 |
| `meus=true` traz só os pedidos em atendimento | O ticket diz "os que estão com quem pergunta". O pedido encerrado guarda quem o encerrou, mas não está mais com ninguém, e a aba "Comigo" do front usa só este filtro |
| Na revelação, "Assuma o pedido para ver o telefone." só no pedido da fila; com outra pessoa, "Este pedido está com Maria Souza."; encerrado, "Este pedido já foi encerrado." | Quem lê "assuma o pedido" num pedido que está com outra pessoa, ou que já terminou, tenta algo que não dá certo |
| Devolver o pedido de outra pessoa, para a Ouvidoria, dá 409, e não 403 | A pessoa tem a permissão; quem impede é a situação do pedido, como na ligação e no encerramento |
| A mensagem do encerramento vai em `observacoes` e também na linha `ENCERROU` do histórico | O ticket pede a mensagem em `observacoes`. Com ela também no histórico, ele fica completo sozinho, e reabrir um pedido, se vier um dia, não apaga o que foi dito antes |
| CHECKs no banco, além das regras do service | Um pedido em atendimento sem responsável, ou encerrado sem mensagem, quebraria a tela e a fila. É o padrão da casa para regras entre colunas, como a da nota com a conclusão |
| No registro de ações, as ações novas não mostram a mudança de status | Um campo novo em `mudancas` sairia sem nome no front de hoje, que tem uma lista fechada de campos. O histórico do pedido já mostra o passo a passo a quem pode vê-lo |
| Os campos que podem ser `null` têm a própria descrição no schema | Sem ela, o gerador do OpenAPI põe o `null` no componente dividido, e `usuario` e `por` sairiam como opcionais nos tipos do front |

## Ferramentas e skills usadas

- Claude Code, lendo a issue, a do front (GabrielPittaBr/fhdod-satisfacao-web#67), o plano, o `AGENTS.md` e os módulos dos contatos, da pesquisa e da auditoria.
- PostgreSQL 18 do `docker-compose.yml`, para os testes, e bancos descartáveis no mesmo container para a migration, a conta da banca e o teste de ponta a ponta.

## Como foi verificado

- **Testes:** 828 em 62 arquivos, todos passando; `pnpm lint`, `pnpm typecheck`, `pnpm build` e `pnpm openapi:exportar` também.
- **Mutações:** 29, e 28 pegas na primeira rodada, entre elas o `UPDATE` sem conferir o pedido, cada regra de quem pode agir, a regra do desfecho, a revelação, o escopo, os textos na auditoria e os filtros. Escapou a da demonstração com um passo no futuro: nos testes, nenhum pedido era tão recente. Entrou um teste com pedidos de minutos atrás, e ela passou a ser pega.
- **Migration sobre dados antigos:** num banco com as migrations anteriores e um pedido gravado, a nova passou, o pedido continuou `NOVO`, e o CHECK recusou um pedido em atendimento sem responsável.
- **Conta da banca:** o script rodou num banco com a migration; a conta leu o status e o histórico e foi recusada nos textos, no telefone cifrado e num `DELETE`.
- **Ponta a ponta:** o build num banco novo, com a demonstração: a corrida entre a Ouvidoria e o Super Admin (um 200 e um 409), a revelação antes e depois de assumir, os 400 da ligação e do desfecho, a devolução, o encerramento por outra pessoa e o registro de ações. Nenhum texto apareceu no log.

## O que mudou em relação ao plano

- A gestão dos pedidos de retorno, que era da fase 2, veio antes. O `PATCH /contatos/:id/status` deu lugar a uma rota por ação, porque cada uma tem dados e regras próprias.
- O módulo `ouvidoria/`, previsto para a fase 2, não foi criado: o atendimento ficou no `contatos/`, com o resto dos pedidos.

## Pendências e dúvidas

- **Entre este PR e o do front,** a Ouvidoria não consegue revelar telefones pela tela: a de hoje não tem o botão de assumir, e a API responde 409 com "Assuma o pedido para ver o telefone.". O Super Admin continua conseguindo. Vale publicar os dois juntos.
- **Exportação detalhada:** quem tem `contatos:ver` continua recebendo todos os telefones na planilha das respostas, sem assumir nada. O ticket não fala dela. Se a ideia é que só quem vai ligar veja o número, falta decidir o que fazer com essa coluna.
- **Rótulos no front:** as quatro ações novas do registro de ações precisam de nome no `rotulos.ts` e nos filtros de lá. Até lá, aparecem com o código.
- **Conta `banca_leitura` já criada:** rode `REVOKE SELECT (observacoes) ON contatos_retorno FROM banca_leitura;` (está no comentário do script).
- **Demonstração pública:** a migration e os dados novos entram com o `pnpm db:deploy` e o `pnpm db:demo` contra o Supabase (README, "Demonstração pública na Vercel"), e a tabela `contato_historico` precisa do RLS ligado, como as outras.
