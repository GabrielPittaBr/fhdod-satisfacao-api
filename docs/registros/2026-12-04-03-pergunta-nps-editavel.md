# Pergunta de 0 a 10: o texto muda pelo painel

04/12/2026 · Agente (Claude Code)

> Mudança sem ticket, pedida direto pelo time. Nas perguntas gerais do painel, a lista vazia dizia que não havia nenhuma pergunta, mas a nota de 0 a 10 vale para todos os setores. Agora ela aparece ali, e o texto dela muda pelo painel: só pelo Super Admin.

## O que foi feito

- **`GET /pergunta-nps`** (`perguntas:gerenciar`): o texto da pergunta de 0 a 10, lido com o `lerConfiguracoes()` (sem a linha, o padrão).
- **`PUT /pergunta-nps`**: troca o texto, com as regras do texto das perguntas (de 5 a 140 caracteres, sem os espaços das pontas). Só quem enxerga todos os setores muda (o `exigirTodosOsSetores` das gerais); o Gestor recebe 403. Grava a chave `nps_texto` das `configuracoes`, que as pesquisas já liam (`npsTexto`).
- **Auditoria:** a ação `edicao_da_pergunta_nps`, na entidade `configuracoes`, sem setor, com o texto de antes e o de depois; no registro de ações, uma troca do campo `texto`. O pedido que não muda nada não grava.
- `openapi.json` (schema `PerguntaNps`), testes em `tests/integration/perguntas.test.ts` e `AGENTS.md`.

## Decisões e por quê

| Decisão | Por quê |
| --- | --- |
| Rotas no módulo das perguntas, como as das sugestões do comentário | É o mesmo caso: uma configuração que vale para todos os setores e aparece na página de Perguntas. O padrão já existia |
| O texto segue as regras do texto das perguntas | É uma pergunta da pesquisa como as outras; o mesmo `textoSchema` evita outra regra |
| Só o texto muda | A nota de 0 a 10 é a única obrigatória, sempre a última, e entra no NPS: não sai da pesquisa nem muda de lugar |

## Ferramentas e skills usadas

- Claude Code, a partir das rotas das sugestões do comentário.

## O que mudou em relação ao plano

- O texto do NPS estava só nas configurações, sem rota. Agora o Super Admin o muda pelo painel.

## Pendências e dúvidas

- Nenhuma.
