import type { Request, RequestHandler } from 'express'
import { ipKeyGenerator, rateLimit } from 'express-rate-limit'
import { logger } from '../config/logger'
import { AppError } from '../shared/errors/app-error'
import {
  FALHAS_DA_ATIVACAO,
  MENSAGEM_LIMITE_DA_ATIVACAO,
  MINUTOS_DO_LIMITE_DA_ATIVACAO,
} from '../shared/rules/codigo-da-tela'

const QUINZE_MINUTOS_MS = 15 * 60 * 1000

export interface OpcoesDoLimite {
  /** Duração da janela, em milissegundos. */
  janelaMs: number
  /** Tentativas aceitas na janela; a seguinte recebe 429. */
  maximo: number
  /** O que identifica quem tenta, como o IP e o e-mail. */
  chave: (req: Request) => string
  /** Mensagem do 429 `LIMITE_ATINGIDO`, para quem está na tela. */
  mensagem: string
  /** Conta só as tentativas que falharam (resposta com status 400 ou mais). */
  soFalhas?: boolean
  /** Requisições que ficam fora do limite e nem entram na conta. */
  pular?: (req: Request) => boolean
}

/**
 * Limite de tentativas por chave, na memória do processo. Cada chamada cria um contador novo: o app cria o
 * seu ao montar as rotas, e cada app dos testes começa do zero. A API roda num processo só; com mais de um,
 * o contador teria de ir para um lugar comum, como o banco.
 *
 * Passado o limite, responde 429 `LIMITE_ATINGIDO` no formato padrão, com os cabeçalhos `RateLimit` e
 * `Retry-After` (segundos até a janela acabar).
 */
export function limitarTentativas({
  janelaMs,
  maximo,
  chave,
  mensagem,
  soFalhas = false,
  pular = () => false,
}: OpcoesDoLimite): RequestHandler {
  return rateLimit({
    windowMs: janelaMs,
    limit: maximo,
    skipSuccessfulRequests: soFalhas,
    skip: (req) => pular(req),
    keyGenerator: (req) => chave(req),
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, _res, next) => next(AppError.limiteAtingido(mensagem)),
    logger: {
      error: (erro, detalhe) => logger.error({ err: erro }, detalhe ?? 'erro no limite de tentativas'),
      warn: (erro, detalhe) => logger.warn({ err: erro }, detalhe ?? 'aviso do limite de tentativas'),
    },
  })
}

/** O e-mail do corpo, como o login o compara. O limite vem antes da validação, então o corpo ainda é cru. */
function emailDoCorpo(req: Request): string {
  const email: unknown = (req.body as { email?: unknown } | undefined)?.email
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

/**
 * Login: depois de 5 tentativas erradas em 15 minutos para o mesmo IP e e-mail, a próxima recebe 429, mesmo
 * com a senha certa, até a janela acabar ("Segurança", no plano). O login que dá certo não conta.
 */
export function criarLimiteDeLogin(): RequestHandler {
  return limitarTentativas({
    janelaMs: QUINZE_MINUTOS_MS,
    maximo: 5,
    soFalhas: true,
    chave: (req) => `${ipKeyGenerator(req.ip ?? '')} ${emailDoCorpo(req)}`,
    mensagem: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
  })
}

/**
 * Convite: depois de 20 falhas em 15 minutos no mesmo IP, a próxima recebe 429. Conferir e aceitar dividem um
 * contador só, e o que dá certo não conta. É a segunda tranca: os códigos errados de cada convite são contados no
 * banco, porque este contador zera a cada reinício e, na Vercel, não é o mesmo em todas as instâncias.
 */
export function criarLimiteDoConvite(): RequestHandler {
  return limitarTentativas({
    janelaMs: QUINZE_MINUTOS_MS,
    maximo: 20,
    soFalhas: true,
    chave: (req) => ipKeyGenerator(req.ip ?? ''),
    mensagem: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
  })
}

/**
 * Ativação da TV pelo código de 6 números: depois de `FALHAS_DA_ATIVACAO` (10) falhas em 15 minutos no mesmo IP,
 * a próxima recebe 429. A ativação que dá certo não conta. Com o código vencendo em 1 hora e valendo uma vez só,
 * acertar um dos códigos pendentes testando o milhão de combinações fica fora de alcance.
 */
export function criarLimiteDaAtivacao(): RequestHandler {
  return limitarTentativas({
    janelaMs: MINUTOS_DO_LIMITE_DA_ATIVACAO * 60 * 1000,
    maximo: FALHAS_DA_ATIVACAO,
    soFalhas: true,
    chave: (req) => ipKeyGenerator(req.ip ?? ''),
    mensagem: MENSAGEM_LIMITE_DA_ATIVACAO,
  })
}

/**
 * Entrada de demonstração: até 100 entradas a cada 15 minutos por IP; a seguinte recebe 429. Cada entrada grava
 * uma sessão e uma linha na auditoria, e o limite segura um robô sem barrar uma turma que testa o sistema junta,
 * atrás do mesmo IP da escola.
 */
export function criarLimiteDaDemonstracao(): RequestHandler {
  return limitarTentativas({
    janelaMs: QUINZE_MINUTOS_MS,
    maximo: 100,
    chave: (req) => ipKeyGenerator(req.ip ?? ''),
    mensagem: 'Muitas entradas de demonstração desta rede. Espere alguns minutos e tente de novo.',
  })
}

/** O IP como o Express o lê, sem o prefixo `::ffff:` do IPv4 escrito como IPv6. */
function ipSemPrefixo(req: Request): string {
  return (req.ip ?? '').replace(/^::ffff:/, '')
}

/** Um UUID, como o front gera a chave da pesquisa geral. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** A chave da pesquisa geral do corpo, se parecer um UUID. O limite vem antes da validação: o corpo é cru. */
function chaveDaPesquisaGeral(req: Request): string | null {
  const chave: unknown = (req.body as { chaveDaPesquisaGeral?: unknown } | undefined)?.chaveDaPesquisaGeral
  return typeof chave === 'string' && UUID.test(chave) ? chave.toLowerCase() : null
}

export interface OpcoesDoLimiteDeEnvios {
  /**
   * Quantas chamadas com a mesma chave da pesquisa geral passam sem contar, depois da primeira, que conta: uma
   * por setor que a pessoa pode escolher e mais o envio da nota. Passado esse número, elas voltam a contar.
   */
  chamadasDaPesquisaGeral: number
}

/**
 * Pesquisa pública: até 30 criações de avaliação a cada 15 minutos por IP; a seguinte recebe 429 ("Segurança",
 * no plano). Conta toda criação, aceita ou não, para um robô não testar à vontade. Os IPs de `ipsSemLimite` (o
 * RATE_LIMIT_ALLOWLIST, com o IP do hospital, por onde saem os totens) ficam fora do limite.
 *
 * A pesquisa geral conta uma vez, mesmo criando a avaliação de cada setor numa chamada diferente: a primeira
 * chamada com uma chave da pesquisa geral (`chaveDaPesquisaGeral`, no corpo) conta, e o mesmo IP com a mesma
 * chave passa sem contar nas `chamadasDaPesquisaGeral` seguintes, até a janela da primeira acabar. As chaves
 * contadas ficam na memória do processo, como o contador.
 *
 * ponytail: 30 por IP é folgado para uma pessoa e cobre vários celulares atrás do mesmo IP da operadora (CGNAT);
 * se o hospital vir pacientes barrados pela rede móvel, suba o número aqui.
 */
export function criarLimiteDeEnvios(
  ipsSemLimite: readonly string[],
  { chamadasDaPesquisaGeral }: OpcoesDoLimiteDeEnvios,
): RequestHandler {
  const semLimite = new Set(ipsSemLimite)
  const limite = limitarTentativas({
    janelaMs: QUINZE_MINUTOS_MS,
    maximo: 30,
    chave: (req) => ipKeyGenerator(req.ip ?? ''),
    pular: (req) => semLimite.has(ipSemPrefixo(req)),
    mensagem: 'Muitas avaliações enviadas desta rede. Espere alguns minutos e tente de novo.',
  })
  // `IP chave` de cada pesquisa geral já contada: até quando ela vale e quantas chamadas ainda passam sem contar.
  const geraisContadas = new Map<string, { ate: number; restantes: number }>()

  return (req, res, next) => {
    const chave = chaveDaPesquisaGeral(req)
    if (chave === null) return limite(req, res, next)

    const agora = Date.now()
    for (const [contada, { ate }] of geraisContadas) if (ate <= agora) geraisContadas.delete(contada)
    const id = `${ipKeyGenerator(req.ip ?? '')} ${chave}`
    const contada = geraisContadas.get(id)
    if (contada && contada.restantes > 0) {
      contada.restantes--
      return next()
    }
    return limite(req, res, (erro?: unknown) => {
      if (erro === undefined && !contada) {
        geraisContadas.set(id, { ate: agora + QUINZE_MINUTOS_MS, restantes: chamadasDaPesquisaGeral })
      }
      next(erro)
    })
  }
}
