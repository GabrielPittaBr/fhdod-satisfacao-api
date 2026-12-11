# Configurações: tempos do totem pelo painel

10/12/2026 · Agente (Claude Code) · [Ticket 34](../tickets/34-configuracoes-do-totem.md) · [Issue #76](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/76)

> O Super Admin passa a mudar, pela API, quantos segundos o agradecimento fica no totem e quantos segundos sem toque até o "Ainda está aí?". Antes, só mexendo no banco.

## O que foi feito

- **Módulo `configuracoes`**, com `GET` e `PATCH /configuracoes`, só para quem tem `configuracoes:gerenciar` (o Super Admin). O `GET` devolve cada tempo como `{ valor, padrao, minimo, maximo }`; o `PATCH` recebe só o que muda e responde no mesmo formato.
- **Faixas** em `FAIXAS_DAS_CONFIGURACOES`, ao lado dos padrões: reinício de 10 a 15 s e tempo sem toque de 30 a 300 s. A validação, a mensagem do 400, o `GET` e o contrato saem dali.
- **Auditoria:** ação `edicao_de_configuracoes`, uma linha por pedido, na mesma transação da gravação, com o antes e o depois só do que mudou. No `GET /auditoria`, os campos são `totemReinicioSegundos` e `totemInatividadeSegundos`. Mandar o valor que já vale responde 200, sem gravar nada.
- **Demonstração:** o `pnpm db:demo` volta os dois tempos ao padrão.
- **Contrato:** rotas novas, os schemas `Configuracoes` e `ConfiguracaoNumerica`, a ação e os dois campos novos da auditoria. Nada saiu nem mudou de tipo.
- **Testes:** `configuracoes.test.ts` (16 testes) cobre os acessos, a leitura, as pontas das faixas e logo fora delas, os corpos errados, a auditoria e as duas pesquisas públicas; `demonstracao.test.ts` e `auditoria.leitura.test.ts` ganharam os casos deles. Os 847 testes passam.
- **Conferido com a API rodando:** o build num banco descartável, com o seed e a demonstração. O Super Admin mudou os tempos e as duas pesquisas os mostraram em seguida; o Gestor e o Visualizador levaram 403; 20 mudanças ao mesmo tempo responderam 200; e o `db:demo` voltou tudo ao padrão.
- **Documentos:** plano, requisitos (RF-CFG-01, RN-09 e RN-18), modelo de dados, arquitetura, mapeamento, README e `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Campo desconhecido dá 400 (`strictObject`), ao contrário das outras rotas, que o ignoram | É o critério do ticket. Num `PATCH` em que tudo é opcional, um nome errado responderia 200 sem ter mudado nada |
| Uma mensagem só para cada tempo, qualquer que seja o erro ("Use um número inteiro de segundos, de 10 a 15") | O front a mostra no campo: diz o que fazer, e não qual regra falhou |
| Na auditoria, `dados` usa as chaves da tabela (`totem_reinicio_segundos`), e o `GET /auditoria` as traduz para nomes do contrato com o prefixo `totem` | A linha não tem `entidadeId`: a chave diz qual registro mudou. No registro de ações, "reinício" sozinho não diria de quê |
| O corpo exige a seção `totem` | Hoje é a única. No ticket 35, com outras seções, ela passa a opcional, o que não quebra quem já a manda |
| A faixa fica no código, sem `CHECK` no banco | A coluna `valor` é a mesma para todas as chaves, e o ticket pede uma fonte só. A pesquisa continua lendo o que estiver gravado, mesmo fora da faixa |
| O `db:demo` volta ao padrão tudo o que está em `CHAVES_COM_FAIXA` | Uma configuração nova com faixa entra sem ninguém precisar lembrar do seed |

## Ferramentas e skills usadas

- Claude Code. Depois dos testes, 15 defeitos postos de propósito no código (faixas, permissões, auditoria, transação, campos trocados e seed): os testes acusaram 14, e o que passou não mudava o comportamento. Ele mostrou uma condição mais complicada do que precisava, que foi simplificada e conferida de novo.

## O que mudou em relação ao plano

- As rotas `/configuracoes` saíram da fase 2 para os tempos do totem; o resto continua lá.
- O tempo sem toque não tinha faixa. Agora é de 30 a 300 s, como o ticket define.

## Pendências e dúvidas

- A tela é o ticket 27 do front (GabrielPittaBr/fhdod-satisfacao-web#71), que dependia deste.
- Os limites de nota, o motivo e o tamanho dos textos são o ticket 35 (#77), que precisa de vistoria antes.
- O `db:demo` não volta o texto da pergunta de 0 a 10, que um visitante da demonstração pública também consegue mudar. Já era assim e ficou fora deste ticket.
- Dois Super Admins que mudam o mesmo tempo no mesmo instante: vale o último, e o "antes" da segunda linha da auditoria pode ser o valor de antes dos dois, como nos outros cadastros.
