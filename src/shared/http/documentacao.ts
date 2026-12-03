import type { OpenAPIRegistry, ResponseConfig, RouteConfig } from '@asteasolutions/zod-to-openapi'
import type { ZodType } from 'zod'
import type { EsquemasDaRota } from '../../middlewares/validate'
import { AppError, STATUS_DO_CODIGO, type CodigoDeErro, type DetalheErro } from '../errors/app-error'
import { erroSchema, type Erro } from '../errors/erro.schemas'

// Ajudantes para os `<modulo>.docs.ts` registrarem as rotas no documento OpenAPI (Swagger e openapi.json).

const REQUEST_ID_DE_EXEMPLO = '01JC9W2K7QXZ4N5M8R3T6V0B1D'

/** Quando cada erro acontece, para a descrição da resposta, e o erro que a API monta, para o exemplo. */
const ERROS: Record<CodigoDeErro, { quando: string; exemplo: AppError }> = {
  VALIDACAO: {
    quando: 'dados inválidos, com um item em `detalhes` para cada campo errado.',
    exemplo: AppError.validacao([{ campo: 'contato.telefone', mensagem: 'Telefone com DDD, só números' }]),
  },
  NAO_AUTENTICADO: {
    quando: 'sem login, com a sessão expirada ou com o usuário inativo.',
    exemplo: AppError.naoAutenticado(),
  },
  SEM_PERMISSAO: {
    quando: 'logado, mas sem a permissão ou fora dos setores do usuário.',
    exemplo: AppError.semPermissao(),
  },
  NAO_ENCONTRADO: { quando: 'o recurso não existe.', exemplo: AppError.naoEncontrado() },
  CONFLITO: {
    quando: 'conflito com um dado que já existe, como um slug ou um e-mail já usado.',
    exemplo: AppError.conflito('Já existe um setor com este endereço.'),
  },
  LIMITE_ATINGIDO: { quando: 'limite de requisições atingido.', exemplo: AppError.limiteAtingido() },
  ERRO_INTERNO: {
    quando: 'erro inesperado. A mensagem é sempre a mesma, e o detalhe fica só no log.',
    exemplo: AppError.interno(),
  },
}

/** Nome, no documento, do esquema de segurança do token de acesso (`Authorization: Bearer <token>`). */
export const ESQUEMA_DO_TOKEN_DE_ACESSO = 'tokenAcesso'

/** O `security` das rotas que exigem login. */
export const EXIGE_LOGIN = [{ [ESQUEMA_DO_TOKEN_DE_ACESSO]: [] }]

/** O que muda num erro numa rota: quando ele acontece e a mensagem e os detalhes do exemplo. */
interface ErroNestaRota {
  quando?: string
  mensagem?: string
  detalhes?: DetalheErro[]
}

/**
 * Um erro da rota: só o código, com a descrição e o exemplo padrão, ou o código com o que muda nesta rota,
 * como o "E-mail ou senha incorretos." do 401 do login.
 */
export type ErroDaRota = CodigoDeErro | ({ codigo: CodigoDeErro } & ErroNestaRota)

function separarCodigo(erro: ErroDaRota): [CodigoDeErro, ErroNestaRota] {
  return typeof erro === 'string' ? [erro, {}] : [erro.codigo, erro]
}

/** Resposta de erro no formato padrão (o componente `Erro`), com um exemplo do código. */
export function respostaDeErro(
  codigo: CodigoDeErro,
  {
    quando = ERROS[codigo].quando,
    mensagem = ERROS[codigo].exemplo.message,
    detalhes = ERROS[codigo].exemplo.detalhes,
  }: ErroNestaRota = {},
): ResponseConfig {
  const corpo: Erro = { erro: { codigo, mensagem, detalhes, requestId: REQUEST_ID_DE_EXEMPLO } }
  return {
    description: `\`${codigo}\`: ${quando}`,
    content: { 'application/json': { schema: erroSchema, example: corpo } },
  }
}

/** Resposta JSON com o schema do corpo (`envelope` ou `lista`) e, quando ajuda, um exemplo. */
export function respostaJson(descricao: string, schema: ZodType, exemplo?: unknown): ResponseConfig {
  return {
    description: descricao,
    content: { 'application/json': { schema, ...(exemplo !== undefined && { example: exemplo }) } },
  }
}

/**
 * Resposta com um arquivo para baixar, gerado na hora: o corpo é o arquivo, e o nome vem no `Content-Disposition`
 * (o `enviarArquivo`, de `src/shared/http/download.ts`).
 */
export function respostaArquivo(descricao: string, tipo: string, nomeDeExemplo: string): ResponseConfig {
  return {
    description: descricao,
    headers: {
      'Content-Disposition': {
        description: 'O nome com que o arquivo deve ser salvo.',
        schema: { type: 'string', example: `attachment; filename=${nomeDeExemplo}` },
      },
      'Cache-Control': {
        description: 'O arquivo pode ter dados pessoais: não fica guardado em cache.',
        schema: { type: 'string', example: 'no-store' },
      },
    },
    content: { [tipo]: { schema: { type: 'string', format: 'binary' } } },
  }
}

export type RotaDocumentada = Omit<RouteConfig, 'request' | 'responses'> & {
  /** Os mesmos esquemas passados ao `validate` da rota. Com eles, a rota ganha também o 400 `VALIDACAO`. */
  requisicao?: EsquemasDaRota
  /**
   * O arquivo que vai no corpo, no lugar de um JSON, como a planilha da importação das escalas: os `Content-Type`
   * aceitos e o que mandar. A rota ganha também o 400 `VALIDACAO`.
   */
  arquivo?: { tipos: readonly string[]; descricao: string }
  /** Respostas de sucesso e as que fogem do erro padrão, como o 503 do health. */
  respostas: RouteConfig['responses']
  /** Erros que a rota devolve além do 400 de validação e do 500, que entram sozinhos. */
  erros?: ErroDaRota[]
}

/**
 * Registra uma rota no documento do jeito da API: a requisição sai dos mesmos esquemas do `validate`, e
 * as respostas de erro usam o componente `Erro`. Toda rota ganha o 500 `ERRO_INTERNO`; as que validam
 * alguma coisa, também o 400 `VALIDACAO`.
 */
export function documentarRota(
  registry: OpenAPIRegistry,
  { requisicao = {}, arquivo, respostas, erros = [], ...rota }: RotaDocumentada,
) {
  const { params, query, body } = requisicao
  const validaAlgo = Boolean(params || query || body || arquivo)
  const daRota = new Map(erros.map(separarCodigo))
  const codigos = new Set<CodigoDeErro>([
    ...(validaAlgo ? ['VALIDACAO' as const] : []),
    ...daRota.keys(),
    'ERRO_INTERNO',
  ])

  registry.registerPath({
    ...rota,
    ...(validaAlgo && {
      request: {
        params,
        query,
        ...(body && { body: { required: true, content: { 'application/json': { schema: body } } } }),
        ...(arquivo && {
          body: {
            required: true,
            description: arquivo.descricao,
            content: Object.fromEntries(
              arquivo.tipos.map((tipo) => [tipo, { schema: { type: 'string', format: 'binary' } }]),
            ),
          },
        }),
      },
    }),
    responses: {
      ...respostas,
      ...Object.fromEntries(
        [...codigos].map((codigo) => [STATUS_DO_CODIGO[codigo], respostaDeErro(codigo, daRota.get(codigo))]),
      ),
    },
  })
}
