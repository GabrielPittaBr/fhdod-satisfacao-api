# 36 — Convite de usuário: link de uso único com código no lugar da senha provisória

**Issue:** [#78](https://github.com/GabrielPittaBr/fhdod-satisfacao-api/issues/78). O número não é o do ticket porque os números de 34 a 75 já eram issues ou pull requests.

**O que construir:** Hoje, para chamar alguém para o painel, o Super Admin manda o link do site, o e-mail e a senha provisória. Com o convite, ele cria a conta e a API devolve um link de uso único e um código de 6 números. A pessoa abre o link, digita o código, cria a própria senha e já entra no painel, sem senha provisória.

Nada é enviado pelo sistema: quem criou a conta copia a mensagem pronta e manda pelo WhatsApp. As telas são o ticket 29 do front (GabrielPittaBr/fhdod-satisfacao-web#73), e o card do link, o ticket 30 (GabrielPittaBr/fhdod-satisfacao-web#74).

**A ideia é segura?** Sim, e é mais segura que o fluxo de hoje. A senha provisória vai inteira numa mensagem, junto com o e-mail, e **não vence**: quem achar a conversa meses depois entra, se a pessoa nunca tiver entrado. O convite vence, vale uma vez só e pode ser trocado por outro. Para isso valer de verdade, estas regras são obrigatórias:

| Risco | Regra |
| --- | --- |
| O WhatsApp abre o link sozinho para montar o card e gastaria o convite | Abrir o link não faz nada. O convite só é usado ao criar a senha, por `POST` |
| O token aparece em logs, no histórico do servidor ou para o robô do card | O token vai depois do `#` (`/convite#<token>`), como o da TV: o navegador não manda essa parte ao servidor |
| A mensagem é encaminhada, ou vai para o número errado | O link não basta: falta o código, que a tela manda passar separado. Vence em 72 horas e vale uma vez só |
| Alguém com o link tenta adivinhar o código | 5 códigos errados bloqueiam o convite. A contagem fica no banco, porque o contador em memória zera a cada reinício e, na Vercel, não é o mesmo em todas as instâncias |
| O banco vaza | Só hashes. O do código é calculado junto com o token: sem o token, testar os 1 milhão de códigos não leva a nada |
| Um link antigo vira porta dos fundos | O convite só cria a **primeira** senha. Aceito, trocado, conta desativada ou senha redefinida: ele deixa de existir |

**Bloqueado por:** Nenhum — pode começar já.

**Status:** done

**Critérios de aceite:**

**Dados**

- [x] Migration nova: tabela `convites`, com **uma linha por conta** (`usuario_id` único, apagada junto com a conta), `token_hash` único, `codigo_hash`, `tentativas` (começa em 0), `expira_em` e `criado_em`. Gerar outro convite substitui a linha; aceitar, desativar a conta ou redefinir a senha a apaga, na mesma transação da mudança.
- [x] Token de 32 bytes aleatórios só com letras e números (hexadecimal, por exemplo), e não o base64url do `gerarTokenOpaco()`: o `_` e o `-` podem ser lidos como formatação ou cortados do fim do link no WhatsApp. Código de 6 algarismos sorteado com o `randomInt` do `node:crypto`, com os zeros da esquerda.
- [x] No banco, o `hashDoToken` do token e o SHA-256 do token com o código. Validade em constante: 72 horas, para um convite de sexta valer até segunda.

**Super Admin (`usuarios:gerenciar`)**

- [x] `POST /usuarios` devolve 201 com `{ usuario, convite: { token, codigoDeAcesso, expiraEm } }`, no lugar da `senhaProvisoria`. A conta nasce com o hash de um segredo aleatório que ninguém conhece e com `trocarSenha: true`: até o convite ser aceito, o login dela dá o mesmo 401 de sempre. A conta e o convite são gravados na mesma transação.
- [x] `POST /usuarios/:id/convite` gera outro convite e devolve `{ convite }`, no mesmo formato. Só para conta ativa que ainda não criou a própria senha (`trocarSenha: true`); nas outras, 409 com a explicação. O convite anterior e a senha provisória, se houver, deixam de valer, e as sessões abertas caem. As contas de demonstração continuam protegidas (`protegerContaDeDemonstracao`).
- [x] `GET /usuarios` ganha `convite`: `null` ou `{ situacao, expiraEm }`, com `situacao` `PENDENTE`, `VENCIDO` ou `BLOQUEADO`. Nunca o token nem o código, que só aparecem na resposta que os cria, com `Cache-Control: no-store`.

**Quem recebe o convite (rotas públicas, no módulo `auth`)**

- [x] `POST /auth/convite/conferir` recebe `{ token, codigoDeAcesso }` e devolve `{ nome, email, expiraEm }`, sem gastar o convite. É o que abre a tela de criar a senha.
- [x] `POST /auth/convite/aceitar` recebe `{ token, codigoDeAcesso, novaSenha }`, confere tudo de novo, grava a senha, passa `trocarSenha` para `false`, apaga o convite, grava o último login e abre a sessão normal: o token de acesso no corpo e o refresh no cookie, como o login. Tudo ou nada. Senha fora da regra dá 400 em `novaSenha`, sem gastar o convite nem contar tentativa.
- [x] Código errado: 400 em `codigoDeAcesso`, dizendo quantas tentativas restam. Nenhum dado da conta sai antes do código certo.
- [x] Token que não existe, vencido, bloqueado, já usado ou de conta inativa: sempre o mesmo 404, "Este convite não vale mais. Peça outro a quem enviou.".
- [x] A conferência e a contagem acontecem com a linha travada: vinte códigos errados ao mesmo tempo não passam de 5 tentativas, e dois aceites ao mesmo tempo criam uma senha só. A tentativa errada fica gravada mesmo com a resposta de erro (o erro lançado dentro da transação a desfaria).
- [x] Limite por IP nas duas rotas, dividido entre elas e contando só as falhas: 20 a cada 15 minutos, depois 429.

**Registro, logs e demonstração**

- [x] Auditoria: ações novas `geracao_de_convite` (só a do convite novo; a da conta nova já é `criacao_de_usuario`) e `aceite_de_convite` (o autor é a própria pessoa), em `ACOES_DA_AUDITORIA`, no `auditoria.leitura.ts` e na tabela do plano. Nenhuma leva o token ou o código.
- [x] O logger passa a ocultar `codigoDeAcesso`. O campo não se chama só `codigo` porque esse é o nome do código de erro da API (`AppError`), que precisa continuar legível no log. `token` e `novaSenha` já são ocultados, e um teste confere os três.
- [x] O `pnpm db:demo` apaga os convites das contas de demonstração, para a conta do primeiro acesso voltar a entrar com a senha dela.

**Testes e documentos**

- [x] Testes de integração: o caminho inteiro, da criação ao `GET /auth/me` com a sessão nova; `conferir` várias vezes sem gastar; uso repetido; vencido; bloqueado na quinta tentativa; os dois casos simultâneos; convite antigo depois de gerar outro, desativar e redefinir a senha; 409 para quem já tem senha; login da conta com convite pendente; 403 dos outros perfis; 429; e nenhum token ou código na auditoria, no log ou no `GET /usuarios`.
- [x] Plano ("Senhas e contas", a tabela de credenciais, "Segurança" e os endpoints), requisitos (RF-USU-01 e um RF novo em "Acesso ao painel"), modelo de dados, documento de segurança e `AGENTS.md` atualizados.
- [x] `openapi.json` regenerado e registro da entrega. O `POST /usuarios` muda de formato: a API e o front deste assunto vão juntos para a `main`.

**Fora deste ticket:**

- **Envio automático** por e-mail ou WhatsApp. O convite já serve para o e-mail da fase 2: muda só quem entrega o link.
- **"Redefinir senha"** continua com a senha provisória de hoje, e o primeiro Super Admin, com a do seed. Usar o convite também para a senha esquecida fica para outro ticket.
- **Guardar o telefone do funcionário.**
