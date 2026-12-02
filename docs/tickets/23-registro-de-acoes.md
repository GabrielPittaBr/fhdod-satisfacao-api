# 23 — Auditoria: consulta do registro de ações e escopo por setor

**Issue:** [#48](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/48). O número não é o do ticket porque os números de 23 a 47 já eram issues ou pull requests.

**O que construir:** A API já grava na tabela `auditoria` os logins, as trocas e redefinições de senha, as mudanças em perguntas e usuários, as exportações e cada "Revelar telefone". Mas ninguém consegue ler esse registro: o `GET /auditoria` está no plano como fase 2, só para o Super Admin. E as mudanças em setores, categorias, turnos e telas de TV nem chegam a ser gravadas.

Este ticket abre a consulta do registro: quem fez, o quê, sobre o quê, o que mudou e quando. O Super Admin vê tudo; o Gestor de setor vê as ações das pessoas ligadas aos seus setores. O ticket também completa o registro com as ações que faltam. A tela fica no ticket 16 do front (GabrielPittaBr/fhdod-satisfacao-web#30), que começa depois deste.

### Quem vê o quê

| Perfil | O que vê no registro |
| --- | --- |
| Super Admin | Tudo: todas as pessoas, todos os setores e o IP de quem fez |
| Gestor de setor | As ações das pessoas ligadas a pelo menos um dos seus setores, ele incluído, desde que a ação não envolva setor fora dos dele. Sem o IP |
| Ouvidoria e Visualizador | Nada: 403 |

Como a regra do Gestor funciona:

- **Quem está ligado ao setor:** a pessoa que tinha o setor na sua lista (`usuario_setores`) no momento da ação. A linha guarda esse retrato (`setores_do_autor`), para o registro não mudar quando alguém troca de setor: o que a pessoa fez enquanto estava no setor continua aparecendo para o gestor dele; o que ela fizer depois de sair, não. Super Admin e Ouvidoria enxergam todos os setores e não têm setor ligado: ficam com a lista vazia, e as ações deles não aparecem para nenhum gestor.
- **Setores da ação:** cada linha guarda também os setores que a ação envolve (`setores_da_acao`). Ação sem setor, como o login, fica com a lista vazia e aparece para o gestor da pessoa.
- **Nada de outro setor:** se a pessoa é de dois setores e o gestor só gerencia um deles, as ações dela no outro setor não aparecem para ele. É a regra do resto do painel: um gestor nunca recebe dados de outro setor.
- **Sem IP para o gestor:** o IP é dado pessoal de quem usa o painel. Fica só com o Super Admin, que cuida da segurança.

| Ação | Quem pode fazer | Setores da ação |
| --- | --- | --- |
| `login`, `troca_de_senha` | Todos | Nenhum |
| `criacao_de_pergunta`, `edicao_de_pergunta`, `reordenacao_de_perguntas`, `alteracao_de_status_de_pergunta` | Super Admin e Gestor | O setor da pergunta |
| `exportacao_de_resumo`, `exportacao_de_resumo_em_pdf`, `exportacao_de_respostas` | Quem pode exportar | Os setores que o arquivo cobriu |
| `revelacao_de_telefone` | Super Admin e Ouvidoria | O setor da resposta |
| `criacao_de_usuario`, `alteracao_de_perfil`, `alteracao_de_status_de_usuario`, `redefinicao_de_senha` | Super Admin | Nenhum |
| `alteracao_de_setores_do_usuario` | Super Admin | Os de antes e os de depois |
| Novas: `criacao_de_setor`, `edicao_de_setor`, `alteracao_de_status_de_setor` | Super Admin | O setor |
| Novas: `criacao_de_categoria`, `edicao_de_categoria`, `criacao_de_turno`, `edicao_de_turno` | Super Admin | Nenhum |
| Novas: `criacao_de_tela_de_tv`, `alteracao_de_status_de_tela_de_tv` | Super Admin | Nenhum |

Na prática, o gestor do Raio-X vê, da equipe do Raio-X, os logins, as trocas de senha, as mudanças nas perguntas do Raio-X e as exportações do Raio-X. O que é do Super Admin (usuários, setores, cadastros e TVs) e da Ouvidoria (telefones) fica só com o Super Admin.

**Bloqueado por:** Nenhum — pode começar já.

**Status:** in-progress

**Critérios de aceite:**

- [ ] `auditoria:ver` passa a valer para o Super Admin e o Gestor (`src/shared/constants/permissoes.ts` e o teste do mapa). Na tabela "Perfis e permissões" do plano, a coluna do Gestor diz "✓ das pessoas dos seus setores".
- [ ] Migration: `auditoria` ganha `setores_da_acao` e `setores_do_autor` (`int[]`, não nulos, vazios por padrão), com índices para a consulta por data e pelos setores. As linhas que já existem ganham os setores da ação pelo que já guardam em `dados` (o `setorId` das perguntas, dos pedidos de retorno e das exportações com setor) e os setores atuais do autor. A aproximação fica explicada no registro da entrega.
- [ ] `linhaDeAuditoria` (`src/database/auditoria.ts`) recebe os setores do autor (os `setorIds` de `req.usuario`, vazios para quem enxerga todos os setores) e os setores da ação, e todas as chamadas de hoje passam a mandá-los, pela tabela acima.
- [ ] As ações novas da tabela vão para a auditoria na mesma transação da mudança, como as de hoje. As edições guardam o antes e o depois. A edição de usuário passa a gravar também a troca de nome (hoje só a de perfil vai para o registro).
- [ ] `GET /auditoria` (`auditoria:ver`), da ação mais recente para a mais antiga (`criado_em` e `id`), com `pagina` e `porPagina` (`paginacaoSchema`) e os filtros:
  - `inicio` e `fim`, dias no horário de Brasília, como no dashboard;
  - `usuarioId`, quem fez;
  - `acao`, uma das ações da tabela (enum no contrato);
  - `setorId`, as ações que envolvem o setor, com o `setorScope('setorId', 'query')`: fora dos setores do gestor, 403.
- [ ] Cada linha traz `id`, `criadoEm`, `acao`, `autor` (`id`, `nome` e `perfil`), o alvo (o tipo, o ID e um nome para ler: o texto da pergunta, o nome do setor, da pessoa ou da tela), os `setores` (ID e nome) e as `mudancas`, só dos campos que mudaram (`campo`, `antes` e `depois`). Nada de ID cru: a API resolve os nomes de setores, categorias, perguntas e pessoas. Os códigos do contrato (perfil, tipo de pergunta, canal) continuam códigos, que o front traduz pelo `rotulos.ts` dele. As exportações trazem os filtros usados e se o arquivo levou telefones.
- [ ] O `ip` vem só para o Super Admin. Para o Gestor, o campo não vem.
- [ ] `GET /auditoria/pessoas` (`auditoria:ver`): quem aparece nas ações que a pessoa pode ver (ID e nome), em ordem alfabética, para o filtro "Quem fez". O Gestor não tem acesso a `/usuarios`, por isso a lista sai daqui.
- [ ] Gestor sem setor recebe a lista vazia, não 403.
- [ ] Nenhuma rota edita ou apaga uma linha da auditoria, e ler o registro não grava linha nova. O `dados` continua sem senha, token, telefone ou texto escrito pelo paciente.
- [ ] O plano registra a consulta da auditoria: as duas rotas na tabela de endpoints (fora da fase 2), a regra de quem vê o quê e as duas colunas no modelo de dados.
- [ ] Testes de integração:
  - o Super Admin vê tudo, com o IP;
  - o gestor vê as ações da equipe nos seus setores e as sem setor, mas não vê a mesma pessoa agindo noutro setor, nem as ações do Super Admin e da Ouvidoria;
  - o gestor nunca recebe o IP;
  - quem sai do setor continua nas ações antigas e some das novas;
  - `setorId` fora dos setores do gestor dá 403, e a Ouvidoria e o Visualizador recebem 403;
  - os filtros, a paginação e a ordem;
  - cada ação nova grava a sua linha, e a linha não fica quando a mudança falha.
- [ ] `openapi.json` regenerado e registro da entrega.

**Fora deste ticket:**

- **O Gestor ver o que o Super Admin mudou nos setores dele**, como uma pergunta editada pelo Super Admin: pela regra pedida, a ação de quem não está ligado ao setor não aparece. Se o hospital quiser, basta incluir no filtro do gestor as ações do Super Admin com setor dentro dos dele. Muda a consulta, não o banco.
- **Tentativas de login recusadas:** hoje vão só para o log do servidor. Podem entrar no registro depois, só para o Super Admin.
- **Exportar o registro** em Excel.
- **Prazo de retenção** do registro: depende do hospital, como o dos telefones.
