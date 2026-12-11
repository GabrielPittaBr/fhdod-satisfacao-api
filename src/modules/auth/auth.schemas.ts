import { z } from 'zod'
import { PERFIS } from '../../shared/constants/perfis'
import { PERMISSOES } from '../../shared/constants/permissoes'
import { MENSAGEM_SENHA_FRACA, SENHA_MINIMO, temLetrasENumeros } from '../../shared/rules/senha'

/**
 * Cookie do refresh token: HttpOnly, Secure e SameSite=Strict, enviado pelo navegador só às rotas de
 * `/api/v1/auth`. Faz parte do contrato: o front nunca o lê, mas depende do nome e do caminho.
 */
export const COOKIE_DO_REFRESH = 'refresh_token'
export const CAMINHO_DO_COOKIE = '/api/v1/auth'

export const MENSAGEM_LOGIN_INVALIDO = 'E-mail ou senha incorretos.'
export const MENSAGEM_SENHA_ATUAL_ERRADA = 'A senha atual não confere.'
export const MENSAGEM_SENHA_ATUAL_FALTANDO = 'Digite a senha atual'
export const MENSAGEM_SENHA_IGUAL_A_ATUAL = 'A nova senha precisa ser diferente da atual.'
export const MENSAGEM_SENHA_IGUAL_A_PROVISORIA = 'A nova senha precisa ser diferente da provisória.'
export const MENSAGEM_CONVITE_NAO_VALE = 'Este convite não vale mais. Peça outro a quem enviou.'

/** O erro do código do convite, com as tentativas que ainda restam; sem nenhuma, o convite acabou de ser bloqueado. */
export function mensagemDoCodigoErrado(restantes: number): string {
  if (restantes === 0) return 'Código incorreto. O convite foi bloqueado: peça outro a quem enviou.'
  return `Código incorreto. ${restantes === 1 ? 'Resta 1 tentativa.' : `Restam ${restantes} tentativas.`}`
}

/**
 * A sessão aberta com a senha provisória dura 30 minutos, e a renovação não estica o prazo: ela só serve para
 * criar a senha logo depois do login, que não pede a senha atual de novo.
 */
export const VALIDADE_DA_SESSAO_PROVISORIA_MS = 30 * 60 * 1000

export const perfilSchema = z
  .enum(PERFIS, { error: 'Escolha um perfil' })
  .meta({ id: 'Perfil', description: 'Perfil de acesso ao painel.' })

export const permissaoSchema = z.enum(PERMISSOES).meta({
  id: 'Permissao',
  description:
    'O que a pessoa pode fazer no painel. O mapa de cada perfil existe só na API; o front usa a lista do ' +
    '`/auth/me` para esconder menus.',
})

// ---------- POST /auth/login ----------

const loginBody = z.object({
  email: z
    .email('Digite um e-mail válido, como nome@hospital.com.br')
    .meta({ description: 'Vale com qualquer combinação de maiúsculas.', example: 'nome@hospital.com.br' }),
  senha: z.string().min(1, 'Digite a senha'),
})

export const login = { body: loginBody }

export type DadosDeLogin = z.output<typeof loginBody>

export const tokenDeAcessoSchema = z.object({
  tokenAcesso: z.string().meta({
    description:
      'JWT de 15 minutos. O front o guarda só em memória e o envia em `Authorization: Bearer <token>`.',
  }),
})

// ---------- GET /auth/me ----------

export const sessaoSchema = z
  .object({
    usuario: z.object({
      id: z.number().int(),
      nome: z.string(),
      email: z.string(),
      perfil: perfilSchema,
      trocarSenha: z.boolean().meta({
        description:
          'Ainda com a senha provisória: o painel só abre depois da troca, em `PATCH /auth/senha`.',
      }),
    }),
    permissoes: z.array(permissaoSchema),
    setores: z.array(z.object({ id: z.number().int(), nome: z.string() })).meta({
      description: 'Setores que a pessoa enxerga, em ordem alfabética. Vazio quando enxerga todos.',
    }),
    todosSetores: z.boolean().meta({ description: 'Enxerga todos os setores (Super Admin e Ouvidoria).' }),
  })
  .meta({ id: 'Sessao', description: 'Quem está logado, o que o perfil permite e quais setores enxerga.' })

export type Sessao = z.output<typeof sessaoSchema>

// ---------- PATCH /auth/senha ----------

const novaSenhaSchema = z
  .string()
  .min(SENHA_MINIMO, MENSAGEM_SENHA_FRACA)
  .refine(temLetrasENumeros, MENSAGEM_SENHA_FRACA)

const trocarSenhaBody = z
  .object({
    senhaAtual: z
      .string()
      .min(1, MENSAGEM_SENHA_ATUAL_FALTANDO)
      .optional()
      .meta({
        description:
          'A senha de agora. Pode faltar só enquanto a conta está com a senha provisória (`trocarSenha: true` ' +
          'no `/auth/me`), no primeiro acesso ou depois de "Redefinir senha": a pessoa acabou de digitá-la no ' +
          'login. Se vier, é conferida. Nas outras contas é obrigatória.',
      }),
    novaSenha: novaSenhaSchema.meta({
      description:
        `Pelo menos ${SENHA_MINIMO} caracteres, com letras e números, e diferente da atual. A API a confere ` +
        'contra a senha gravada, também quando a senha atual não vem.',
    }),
  })
  .refine(({ senhaAtual, novaSenha }) => novaSenha !== senhaAtual, {
    path: ['novaSenha'],
    message: MENSAGEM_SENHA_IGUAL_A_ATUAL,
  })

export const trocarSenha = { body: trocarSenhaBody }

export type DadosDaTrocaDeSenha = z.output<typeof trocarSenhaBody>

// ---------- POST /auth/convite/conferir e /auth/convite/aceitar ----------

const conferirConviteBody = z.object({
  token: z.string().meta({
    description:
      'O que vem depois do `#` no link do convite. Um que não existe, mesmo fora do formato, dá o mesmo 404.',
    example: '3f9a1c7e5b2d8046f1e3a5c7092b4d6e8f0a1b3c5d7e9f2041638597a0b2c4d6',
  }),
  codigoDeAcesso: z
    .string()
    .regex(/^\d{6}$/, 'Digite os 6 números do código')
    .meta({
      description: 'Os 6 números que vieram separados do link. Fora do formato, não conta como tentativa.',
      example: '048213',
    }),
})

export const conferirConvite = { body: conferirConviteBody }

export type CredenciaisDoConvite = z.output<typeof conferirConviteBody>

export const conviteConferidoSchema = z
  .object({
    nome: z.string(),
    email: z.string().meta({ description: 'O login da pessoa.' }),
    expiraEm: z.iso.datetime().meta({ description: 'Até quando o convite vale, em UTC.' }),
  })
  .meta({ id: 'ConviteConferido', description: 'De quem é o convite, depois do código certo.' })

export type ConviteConferido = z.output<typeof conviteConferidoSchema>

const aceitarConviteBody = conferirConviteBody.extend({
  novaSenha: novaSenhaSchema.meta({
    description: `A primeira senha da pessoa: pelo menos ${SENHA_MINIMO} caracteres, com letras e números.`,
  }),
})

export const aceitarConvite = { body: aceitarConviteBody }

export type DadosDoAceiteDoConvite = z.output<typeof aceitarConviteBody>

// ---------- GET e POST /auth/demonstracao ----------

const entrarNaDemonstracaoBody = z.object({
  perfil: perfilSchema.meta({ description: 'O perfil da conta de demonstração em que a pessoa entra.' }),
})

export const entrarNaDemonstracao = { body: entrarNaDemonstracaoBody }

export type DadosDaEntradaNaDemonstracao = z.output<typeof entrarNaDemonstracaoBody>

export const contaDeDemonstracaoSchema = z
  .object({
    perfil: perfilSchema,
    nome: z.string(),
    email: z.string(),
    setores: z.array(z.object({ id: z.number().int(), nome: z.string() })).meta({
      description: 'Setores da conta, em ordem alfabética. Vazio quando ela enxerga todos.',
    }),
  })
  .meta({
    id: 'ContaDeDemonstracao',
    description: 'Uma conta da entrada de demonstração: a de um perfil, em que se entra sem a senha.',
  })

export const contasDeDemonstracaoSchema = z.array(contaDeDemonstracaoSchema)

export type ContaDeDemonstracao = z.output<typeof contaDeDemonstracaoSchema>
