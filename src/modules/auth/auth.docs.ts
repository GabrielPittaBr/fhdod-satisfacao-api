import type { OpenAPIRegistry, ResponseConfig } from '@asteasolutions/zod-to-openapi'
import {
  MENSAGEM_CONTA_DE_DEMONSTRACAO,
  MENSAGEM_DEMONSTRACAO_DESLIGADA,
  MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO,
} from '../../shared/constants/demonstracao'
import { documentarRota, EXIGE_LOGIN, respostaJson } from '../../shared/http/documentacao'
import { envelope } from '../../shared/http/respond'
import { HORAS_DO_CONVITE, TENTATIVAS_DO_CONVITE } from '../../shared/rules/convite'
import {
  aceitarConvite,
  CAMINHO_DO_COOKIE,
  conferirConvite,
  contasDeDemonstracaoSchema,
  conviteConferidoSchema,
  COOKIE_DO_REFRESH,
  entrarNaDemonstracao,
  login,
  MENSAGEM_CONVITE_NAO_VALE,
  MENSAGEM_LOGIN_INVALIDO,
  MENSAGEM_SENHA_ATUAL_ERRADA,
  mensagemDoCodigoErrado,
  sessaoSchema,
  tokenDeAcessoSchema,
  trocarSenha,
  type ContaDeDemonstracao,
  type Sessao,
} from './auth.schemas'

const ESQUEMA_DO_COOKIE = 'cookieDeRefresh'
const TAGS = ['Autenticação']

const TOKEN_DE_EXEMPLO = { tokenAcesso: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxIn0.assinatura' }

const SESSAO_DE_EXEMPLO: Sessao = {
  usuario: {
    id: 2,
    nome: 'Ana Souza',
    email: 'ana.souza@hospital.com.br',
    perfil: 'GESTOR',
    trocarSenha: false,
  },
  permissoes: [
    'perguntas:gerenciar',
    'dashboard:ver',
    'respostas:ver',
    'comentarios:ver',
    'exportacao:resumo',
    'exportacao:detalhada',
    'escalas:gerenciar',
  ],
  setores: [{ id: 3, nome: 'Pronto Atendimento' }],
  todosSetores: false,
}

const CONTAS_DE_EXEMPLO: ContaDeDemonstracao[] = [
  { perfil: 'SUPER_ADMIN', nome: 'Paulo Klein', email: 'admin@fhdod.example', setores: [] },
  {
    perfil: 'GESTOR',
    nome: 'Marta Schneider',
    email: 'marta@fhdod.example',
    setores: [
      { id: 2, nome: 'Internação' },
      { id: 1, nome: 'Pronto Atendimento' },
    ],
  },
]

const DEMONSTRACAO_DESLIGADA = {
  codigo: 'NAO_ENCONTRADO',
  quando: 'a entrada de demonstração não está ligada no servidor (DEMO_LOGIN_ENABLED).',
  mensagem: MENSAGEM_DEMONSTRACAO_DESLIGADA,
} as const

const COOKIE_GRAVADO: NonNullable<ResponseConfig['headers']> = {
  'Set-Cookie': {
    description: `O refresh token novo, no cookie \`${COOKIE_DO_REFRESH}\`. O banco guarda só o hash dele.`,
    schema: {
      type: 'string',
      example: `${COOKIE_DO_REFRESH}=<token>; Max-Age=604800; Path=${CAMINHO_DO_COOKIE}; HttpOnly; Secure; SameSite=Strict`,
    },
  },
}

/** Resposta com o token de acesso no corpo e o refresh novo no cookie. */
function respostaComToken(descricao: string): ResponseConfig {
  return {
    ...respostaJson(descricao, envelope(tokenDeAcessoSchema), { data: TOKEN_DE_EXEMPLO }),
    headers: COOKIE_GRAVADO,
  }
}

const SESSAO_DO_REFRESH = {
  codigo: 'NAO_AUTENTICADO',
  quando: 'sem o cookie, ou com o refresh vencido, revogado (já usado) ou de usuário inativo.',
} as const

/** Os erros das duas rotas do convite. */
const CONVITE_QUE_NAO_VALE = {
  codigo: 'NAO_ENCONTRADO',
  quando:
    'o token não existe, ou o convite venceu, foi bloqueado, já foi usado, foi trocado por outro ou é de uma conta ' +
    'inativa, sempre com a mesma mensagem.',
  mensagem: MENSAGEM_CONVITE_NAO_VALE,
} as const

const LIMITE_DO_CONVITE = {
  codigo: 'LIMITE_ATINGIDO',
  quando: 'depois de 20 falhas em 15 minutos no mesmo IP, somadas as duas rotas do convite.',
  mensagem: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
} as const

const CODIGO_ERRADO = [{ campo: 'codigoDeAcesso', mensagem: mensagemDoCodigoErrado(3) }]

export function documentarAuth(registry: OpenAPIRegistry) {
  registry.registerComponent('securitySchemes', ESQUEMA_DO_COOKIE, {
    type: 'apiKey',
    in: 'cookie',
    name: COOKIE_DO_REFRESH,
    description:
      `Refresh token de 7 dias, gravado pelo login num cookie HttpOnly, Secure e SameSite=Strict, que o ` +
      `navegador envia só às rotas de \`${CAMINHO_DO_COOKIE}\`. Cada uso troca o token por um novo. Com a ` +
      'senha provisória, vale 30 minutos, e a troca não estica o prazo.',
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/login',
    tags: TAGS,
    summary: 'Entra com e-mail e senha',
    description:
      'Devolve o token de acesso no corpo e grava o refresh no cookie; com a senha provisória, a sessão dura ' +
      '30 minutos, só para criar a senha. Cada login com sucesso vai para a ' +
      'auditoria. Depois de 5 tentativas erradas em 15 minutos para o mesmo IP e e-mail, a próxima recebe ' +
      '429, mesmo com a senha certa, até a janela acabar; o `Retry-After` diz quantos segundos faltam.',
    requisicao: login,
    respostas: { 200: respostaComToken('Login feito.') },
    erros: [
      {
        codigo: 'VALIDACAO',
        detalhes: [{ campo: 'email', mensagem: 'Digite um e-mail válido, como nome@hospital.com.br' }],
      },
      {
        codigo: 'NAO_AUTENTICADO',
        quando: 'e-mail ou senha errados, ou usuário inativo, sempre com a mesma mensagem.',
        mensagem: MENSAGEM_LOGIN_INVALIDO,
      },
      { codigo: 'LIMITE_ATINGIDO', mensagem: 'Muitas tentativas. Espere 15 minutos e tente de novo.' },
    ],
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/auth/demonstracao',
    tags: TAGS,
    summary: 'Contas da entrada de demonstração',
    description:
      'Só na demonstração pública, com o DEMO_LOGIN_ENABLED ligado: as contas em que se entra sem a senha, uma ' +
      'por perfil, na ordem dos perfis, para o login mostrar um botão para cada. Só vêm as que existem, estão ' +
      'ativas e têm o perfil do botão; a lista pode vir vazia, sem os dados de demonstração. Desligada, 404.',
    respostas: {
      200: respostaJson('As contas de demonstração.', envelope(contasDeDemonstracaoSchema), {
        data: CONTAS_DE_EXEMPLO,
      }),
    },
    erros: [DEMONSTRACAO_DESLIGADA],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/demonstracao',
    tags: TAGS,
    summary: 'Entra numa conta de demonstração, sem a senha',
    description:
      'Só na demonstração pública, com o DEMO_LOGIN_ENABLED ligado: entra na conta de demonstração do perfil ' +
      'e abre a sessão como o login, com o token de acesso no corpo, o refresh no cookie e a linha `login` na ' +
      'auditoria. Com a entrada ligada, as contas de demonstração não mudam (409 na edição, nos setores, na ' +
      'situação, na senha redefinida e na troca da senha), e sair encerra só a sessão de quem saiu. Até 100 ' +
      'entradas a cada 15 minutos por IP; a seguinte recebe 429.',
    requisicao: entrarNaDemonstracao,
    respostas: { 200: respostaComToken('Entrou na conta de demonstração.') },
    erros: [
      { codigo: 'VALIDACAO', detalhes: [{ campo: 'perfil', mensagem: 'Escolha um perfil' }] },
      {
        codigo: 'NAO_ENCONTRADO',
        quando:
          'a entrada de demonstração não está ligada, ou a conta do perfil não está disponível (não existe, ' +
          'foi desativada, mudou de perfil ou está com a senha provisória).',
        mensagem: MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO,
      },
      {
        codigo: 'LIMITE_ATINGIDO',
        mensagem: 'Muitas entradas de demonstração desta rede. Espere alguns minutos e tente de novo.',
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/refresh',
    tags: TAGS,
    summary: 'Renova a sessão',
    description:
      'Troca o refresh do cookie por um novo (o antigo é revogado) e devolve outro token de acesso. O front ' +
      'chama esta rota ao recarregar a página e ao receber um 401, uma única vez.',
    security: [{ [ESQUEMA_DO_COOKIE]: [] }],
    respostas: { 200: respostaComToken('Sessão renovada.') },
    erros: [SESSAO_DO_REFRESH],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/logout',
    tags: TAGS,
    summary: 'Sai e encerra todas as sessões',
    description:
      'Revoga todos os refresh tokens da pessoa e apaga o cookie. A pessoa é a do token de acesso ou, se ' +
      'ele já venceu, a do cookie de refresh. Responde 204 mesmo sem sessão válida. Com a entrada de ' +
      'demonstração ligada, a conta de demonstração encerra só a sessão do cookie, porque a mesma conta está ' +
      'aberta para todos que testam o perfil.',
    security: [...EXIGE_LOGIN, { [ESQUEMA_DO_COOKIE]: [] }, {}],
    respostas: { 204: { description: 'Sessões encerradas e cookie apagado.' } },
  })

  documentarRota(registry, {
    method: 'get',
    path: '/api/v1/auth/me',
    tags: TAGS,
    summary: 'Quem está logado',
    description:
      'Usuário, permissões do perfil e setores que a pessoa enxerga, lidos do banco a cada chamada. Funciona ' +
      'também com a senha provisória, para o front saber que precisa pedir a troca (`trocarSenha`).',
    security: EXIGE_LOGIN,
    respostas: {
      200: respostaJson('A sessão de quem está logado.', envelope(sessaoSchema), { data: SESSAO_DE_EXEMPLO }),
    },
    erros: ['NAO_AUTENTICADO'],
  })

  documentarRota(registry, {
    method: 'patch',
    path: '/api/v1/auth/senha',
    tags: TAGS,
    summary: 'Troca a própria senha',
    description:
      'Obrigatória no primeiro acesso, com a senha provisória. Enquanto a conta está com a senha provisória ' +
      '(`trocarSenha: true`), o `senhaAtual` pode faltar: a pessoa acabou de digitá-la no login, e a sessão ' +
      'aberta com ela dura 30 minutos, sem a renovação esticar o prazo. Nas outras contas, o `senhaAtual` é ' +
      'obrigatório. Encerra as outras sessões e grava um refresh novo, de duração normal, no cookie, para ' +
      'quem trocou continuar logado. Senha atual errada ou faltando volta em `senhaAtual`, e senha nova fora ' +
      'da regra ou igual à gravada, em `novaSenha`.',
    security: EXIGE_LOGIN,
    requisicao: trocarSenha,
    respostas: { 204: { description: 'Senha trocada.', headers: COOKIE_GRAVADO } },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'senha atual errada, ou faltando numa conta sem a senha provisória (em `senhaAtual`), ou senha nova ' +
          'fora da regra ou igual à atual ou à provisória (em `novaSenha`).',
        detalhes: [{ campo: 'senhaAtual', mensagem: MENSAGEM_SENHA_ATUAL_ERRADA }],
      },
      'NAO_AUTENTICADO',
      {
        codigo: 'CONFLITO',
        quando: 'a conta é uma das da entrada de demonstração, com ela ligada no servidor.',
        mensagem: MENSAGEM_CONTA_DE_DEMONSTRACAO,
      },
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/convite/conferir',
    tags: TAGS,
    summary: 'Confere o convite, sem gastá-lo',
    description:
      'Rota pública, para a tela de criar a senha: com o token do link e o código certos, devolve de quem é o ' +
      `convite. Pode ser chamada várias vezes. O convite vale ${HORAS_DO_CONVITE} horas, e ` +
      `${TENTATIVAS_DO_CONVITE} códigos errados, somados os das duas rotas, o bloqueiam. Nenhum dado da conta sai ` +
      'antes do código certo.',
    requisicao: conferirConvite,
    respostas: {
      200: respostaJson('O convite vale.', envelope(conviteConferidoSchema), {
        data: {
          nome: 'Ana Souza',
          email: 'ana.souza@hospital.com.br',
          expiraEm: '2026-11-23T11:42:05.120Z',
        },
      }),
    },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'código errado, com as tentativas que restam, ou fora do formato, que não conta como tentativa.',
        detalhes: CODIGO_ERRADO,
      },
      CONVITE_QUE_NAO_VALE,
      LIMITE_DO_CONVITE,
    ],
  })

  documentarRota(registry, {
    method: 'post',
    path: '/api/v1/auth/convite/aceitar',
    tags: TAGS,
    summary: 'Cria a senha pelo convite e entra',
    description:
      'Rota pública. Confere o token e o código de novo, grava a primeira senha da pessoa e abre a sessão como o ' +
      'login, com o token de acesso no corpo e o refresh no cookie. O convite é gasto aqui, e só aqui. O aceite vai ' +
      'para a auditoria, com a própria pessoa como autora.',
    requisicao: aceitarConvite,
    respostas: { 200: respostaComToken('Senha criada e sessão aberta.') },
    erros: [
      {
        codigo: 'VALIDACAO',
        quando:
          'código errado, com as tentativas que restam (em `codigoDeAcesso`), ou senha fora da regra (em ' +
          '`novaSenha`), que não gasta o convite nem conta como tentativa.',
        detalhes: CODIGO_ERRADO,
      },
      CONVITE_QUE_NAO_VALE,
      LIMITE_DO_CONVITE,
    ],
  })
}
