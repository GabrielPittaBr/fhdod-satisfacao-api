# Tempos do totem na pesquisa geral

10/12/2026 · Agente (Claude Code) · [Ticket 33](../tickets/33-tempos-do-totem-na-pesquisa-geral.md) · [Issue #73](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/73)

> O front vai ganhar o totem da pesquisa geral (`/totem`), para o aparelho que atende todos os setores. A API passa a dizer os tempos do totem também na pesquisa geral, como já dizia na do setor.

## O que foi feito

- **`GET /publico/pesquisa`** traz `totem: { reinicioSegundos, inatividadeSegundos }`, das configurações `totem_reinicio_segundos` e `totem_inatividade_segundos`; sem a linha no banco, vale o padrão (15 e 60). Sem setores ativos, o campo vem do mesmo jeito.
- **Um schema e uma função só** para as duas pesquisas: `temposDoTotemSchema`, em `pesquisa.schemas.ts`, e `temposDoTotem`, em `pesquisa.service.ts`.
- **Contrato:** a descrição do `Canal` diz que o `TOTEM` é o aparelho do hospital, de um setor ou da pesquisa geral. O `openapi.json` foi regenerado; para quem já usa a API, o campo novo só se soma aos outros.
- **Testes de integração:** os tempos padrão, os gravados nas configurações (iguais aos da pesquisa do setor) e os de um hospital sem setores ativos, em `pesquisa-geral.test.ts`; e, em `gravacao-de-cada-resposta.test.ts`, uma pesquisa geral com `canal: 'TOTEM'`, com dois setores gravados aos poucos e um criado pela nota, os três com o canal `TOTEM`.
- **Plano:** o `/totem` entra na tabela de telas, no fluxo da pesquisa, no modo totem e nos links de Setores, com a regra de qual link abrir em cada aparelho. O `docs/requisitos.md` (o que é o totem, RF-PES-11, RN-06 e RN-09), o diagrama do `docs/arquitetura-backend.md` e o `AGENTS.md` acompanham.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| As mesmas duas configurações, sem tempos próprios para o totem geral | É o que o ticket pede, e o comportamento do aparelho é o mesmo; tempos diferentes pediriam uma decisão do hospital |
| `totem` opcional no contrato da pesquisa geral, embora a API sempre o mande | Regra do `AGENTS.md`: campo novo entra como opcional, para gerar os tipos de novo no front não quebrar o que ele já tem. Os campos de dentro são os mesmos da pesquisa do setor |
| O schema dos tempos continua sem nome próprio no contrato | Dar um nome trocaria o tipo da pesquisa do setor, que o front já usa, sem ganho para ele |
| Nada mudou no envio nem nas gravações | Já aceitavam `canal: 'TOTEM'`. O teste novo do canal passou antes da mudança no código: ele protege o que já funcionava |

## Ferramentas e skills usadas

- Claude Code, com os testes da abertura escritos antes do código.

## O que mudou em relação ao plano

- O plano só tinha o totem de um setor (`/totem/:setor`). Agora registra também o da pesquisa geral e diz que, nos aparelhos do hospital, se abre sempre um link de totem, e nunca o `/avaliar`, que não tem limite de tempo.

## Pendências e dúvidas

- A tela `/totem` é o ticket 26 do front (GabrielPittaBr/fhdod-satisfacao-web#68), que dependia deste. Até ela entrar, o endereço não existe.
