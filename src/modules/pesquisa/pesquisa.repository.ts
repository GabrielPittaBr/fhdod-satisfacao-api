import { lerConfiguracoes } from '../../database/configuracoes'
import { prisma } from '../../database/prisma'
import { refazerVinculos } from '../../database/vinculos'
import type { Prisma } from '../../generated/prisma/client'
import { CHAVE_DAS_SUGESTOES_DO_COMENTARIO } from '../../shared/constants/configuracoes'
import type { Classificacao } from '../../shared/rules/classificar-nota'

/** O que a pesquisa usa de cada pergunta ativa: o que o paciente vê e a categoria que o item copia. */
const CAMPOS_DA_PERGUNTA = {
  id: true,
  categoriaId: true,
  texto: true,
  tipo: true,
  opcoes: true,
  sugestoes: true,
} satisfies Prisma.PerguntaSelect

export type PerguntaDaPesquisa = Prisma.PerguntaGetPayload<{ select: typeof CAMPOS_DA_PERGUNTA }>

/** O que se confere numa avaliação já gravada, ao receber a mesma chave de novo, e o que a gravação devolve. */
const CAMPOS_DA_GRAVADA = {
  id: true,
  setorId: true,
  classificacao: true,
  concluidaEm: true,
} satisfies Prisma.RespostaSelect

export type RespostaGravada = Prisma.RespostaGetPayload<{ select: typeof CAMPOS_DA_GRAVADA }>

/** A avaliação gravada com a chave dela, para casar o reenvio da pesquisa geral com cada setor do pedido. */
const CAMPOS_DA_GRAVADA_COM_CHAVE = {
  ...CAMPOS_DA_GRAVADA,
  chaveIdempotencia: true,
} satisfies Prisma.RespostaSelect

export type RespostaGravadaComChave = Prisma.RespostaGetPayload<{
  select: typeof CAMPOS_DA_GRAVADA_COM_CHAVE
}>

/** A avaliação que um token abre, com o que as gravações pelo token conferem. */
const CAMPOS_DA_AVALIACAO_DO_TOKEN = {
  ...CAMPOS_DA_GRAVADA,
  nps: true,
  tokenComplementoExpiraEm: true,
} satisfies Prisma.RespostaSelect

export type AvaliacaoDoToken = Prisma.RespostaGetPayload<{ select: typeof CAMPOS_DA_AVALIACAO_DO_TOKEN }>

/**
 * A ordem das perguntas na pesquisa: as do setor e depois as gerais (sem setor), cada grupo na ordem dele; no
 * empate, a mais antiga primeiro.
 */
const ORDEM_DAS_PERGUNTAS = [
  { setorId: { sort: 'asc', nulls: 'last' } },
  { ordem: 'asc' },
  { id: 'asc' },
] as const satisfies Prisma.PerguntaOrderByWithRelationInput[]

/** As perguntas ativas destes setores e as gerais, que entram na pesquisa de todos. */
const ativasDosSetores = (setorIds: number[]) =>
  ({
    OR: [{ setorId: { in: setorIds } }, { setorId: null }],
    ativa: true,
  }) satisfies Prisma.PerguntaWhereInput

/** O token novo de uma avaliação já gravada, no reenvio. */
export interface TrocaDeToken {
  id: number
  tokenComplementoHash: string
  tokenComplementoExpiraEm: Date
}

/** Interrompe a transação da troca de tokens quando uma das avaliações já foi complementada. */
class TokenJaUsado extends Error {}

/** O que o complemento grava: o comentário, o pedido de retorno (com o telefone já cifrado) ou os dois. */
export interface NovoComplemento {
  comentario?: Pick<Prisma.ComentarioUncheckedCreateInput, 'tipo' | 'texto'>
  contato?: Pick<
    Prisma.ContatoRetornoUncheckedCreateInput,
    'telefoneCifrado' | 'telefoneFinal' | 'consentimentoEm'
  >
}

/** Um item pronto para gravar, já copiado da pergunta: o texto, o tipo e a categoria de agora. */
export type NovoItem = Prisma.RespostaItemUncheckedCreateWithoutRespostaInput & { perguntaId: number }

/** Uma avaliação nova, pronta para gravar, com os itens já copiados das perguntas. */
export type NovaResposta = Omit<Prisma.RespostaUncheckedCreateInput, 'itens' | 'id'> & {
  itens: NovoItem[]
}

/**
 * A classificação de uma avaliação pelo que ela tem: o NPS, se já houver, e as notas de 1 a 5. O service a
 * passa às gravações, que a refazem dentro da transação; a regra fica em `src/shared/rules/classificar-nota.ts`.
 */
export type Classificar = (nps: number | null, notas: number[]) => Classificacao

/** Uma gravação pelo token numa avaliação ainda sem a nota de 0 a 10. */
export type Mudanca =
  { tipo: 'item'; item: NovoItem } | { tipo: 'apagar'; perguntaId: number } | { tipo: 'nota'; nps: number }

/**
 * O envio com tudo de uma vez numa avaliação que já nasceu e ainda não tem a nota (o reenvio da mesma chave): as
 * respostas, a nota, se veio, e o token novo.
 */
export interface EnvioNaAvaliacaoAberta {
  id: number
  itens: NovoItem[]
  nps: number | null
  tokenComplementoHash: string
  tokenComplementoExpiraEm: Date
}

/** Uma avaliação do envio geral: a criar, do setor sem resposta, ou a concluir, a que já nasceu. */
export type AvaliacaoDoEnvioGeral = { criar: NovaResposta } | { concluir: EnvioNaAvaliacaoAberta }

/** Interrompe a transação do envio geral quando uma das avaliações foi concluída por outro pedido. */
class AvaliacaoJaConcluida extends Error {}

type Transacao = Prisma.TransactionClient

/** Grava a resposta da pergunta, ou a troca pela nova, com o texto, o tipo e a categoria da pergunta de agora. */
function gravarItem(tx: Transacao, respostaId: number, { perguntaId, ...valores }: NovoItem) {
  return tx.respostaItem.upsert({
    where: { respostaId_perguntaId: { respostaId, perguntaId } },
    create: { respostaId, perguntaId, ...valores },
    update: valores,
    select: { id: true },
  })
}

/** Refaz a classificação com o que a avaliação tem agora, na mesma transação da gravação. */
async function reclassificar(tx: Transacao, id: number, classificar: Classificar) {
  const { nps } = await tx.resposta.findUniqueOrThrow({ where: { id }, select: { nps: true } })
  const itens = await tx.respostaItem.findMany({
    where: { respostaId: id, valorNumero: { not: null } },
    select: { valorNumero: true },
  })
  const notas = itens.flatMap(({ valorNumero }) => (valorNumero === null ? [] : [valorNumero]))
  return tx.resposta.update({
    where: { id },
    data: { classificacao: classificar(nps, notas) },
    select: CAMPOS_DA_GRAVADA,
  })
}

/**
 * Conclui, ou completa, uma avaliação aberta com o envio com tudo de uma vez: troca o token, grava as respostas
 * do envio no lugar das da mesma pergunta e, com a nota, conclui a avaliação e tira as respostas que não vieram,
 * porque o envio com a nota é a avaliação inteira. Devolve `null`, sem gravar, se ela já estava concluída.
 */
async function completarNa(
  tx: Transacao,
  { id, itens, nps, ...token }: EnvioNaAvaliacaoAberta,
  agora: Date,
  classificar: Classificar,
): Promise<RespostaGravada | null> {
  const { count } = await tx.resposta.updateMany({
    where: { id, concluidaEm: null },
    data: { ...token, ...(nps !== null && { nps, concluidaEm: agora }) },
  })
  if (count === 0) return null

  if (nps !== null) {
    await tx.respostaItem.deleteMany({
      where: { respostaId: id, perguntaId: { notIn: itens.map(({ perguntaId }) => perguntaId) } },
    })
  }
  for (const item of itens) await gravarItem(tx, id, item)
  return reclassificar(tx, id, classificar)
}

/**
 * As perguntas ativas de cada setor, na ordem da pesquisa, numa consulta só. As gerais vêm por último, então
 * entram no fim da lista de todos os setores.
 */
async function perguntasAtivasDosSetores(setorIds: number[]): Promise<Map<number, PerguntaDaPesquisa[]>> {
  const perguntas = await prisma.pergunta.findMany({
    where: ativasDosSetores(setorIds),
    select: { ...CAMPOS_DA_PERGUNTA, setorId: true },
    orderBy: [...ORDEM_DAS_PERGUNTAS],
  })
  const porSetor = new Map<number, PerguntaDaPesquisa[]>(setorIds.map((id) => [id, []]))
  for (const { setorId, ...pergunta } of perguntas) {
    if (setorId === null) for (const lista of porSetor.values()) lista.push(pergunta)
    else porSetor.get(setorId)?.push(pergunta)
  }
  return porSetor
}

export const pesquisaRepository = {
  /** O setor do endereço. */
  buscarSetor(slug: string) {
    return prisma.setor.findUnique({
      where: { slug },
      select: { id: true, nome: true, slug: true, ativo: true },
    })
  },

  /**
   * As sugestões do comentário como estão gravadas nas configurações, as mesmas em todos os setores; `undefined`
   * sem a linha. Quem confere o formato é o `sugestoesDoComentarioGravadas`.
   */
  async sugestoesDoComentario(): Promise<unknown> {
    const linha = await prisma.configuracao.findUnique({
      where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
      select: { valor: true },
    })
    return linha?.valor
  },

  /**
   * As configurações do banco. Uma chave que falta, ou com valor de outro tipo, vale o padrão: a pesquisa não
   * para por causa de uma configuração errada. A leitura fica em `src/database/configuracoes.ts`, também usada
   * pelo detalhe das respostas.
   */
  lerConfiguracoes,

  /** As perguntas ativas do setor e as gerais, na ordem da pesquisa. */
  perguntasAtivas(setorId: number): Promise<PerguntaDaPesquisa[]> {
    return prisma.pergunta.findMany({
      where: ativasDosSetores([setorId]),
      select: CAMPOS_DA_PERGUNTA,
      orderBy: [...ORDEM_DAS_PERGUNTAS],
    })
  },

  /** Pesquisa geral: os setores ativos, sem ordem, cada um com as perguntas ativas e as gerais, na ordem. */
  async setoresAtivosComPerguntas() {
    const setores = await prisma.setor.findMany({
      where: { ativo: true },
      select: { id: true, nome: true, slug: true, descricao: true },
    })
    const perguntas = await perguntasAtivasDosSetores(setores.map(({ id }) => id))
    return setores.map((setor) => ({ ...setor, perguntas: perguntas.get(setor.id) ?? [] }))
  },

  /** Os setores destes endereços, ativos ou não; o que não existe simplesmente não vem. */
  buscarSetores(slugs: string[]) {
    return prisma.setor.findMany({
      where: { slug: { in: slugs } },
      select: { id: true, nome: true, slug: true, ativo: true },
    })
  },

  /** As perguntas ativas de cada setor, com as gerais no fim, na ordem da pesquisa, numa consulta só. */
  perguntasAtivasDosSetores,

  /** Todos os turnos, na ordem definida, sem a posição. */
  turnos() {
    return prisma.turno.findMany({
      select: { id: true, nome: true, horaInicio: true, horaFim: true },
      orderBy: [{ ordem: 'asc' }, { id: 'asc' }],
    })
  },

  async turnoExiste(id: number): Promise<boolean> {
    return (await prisma.turno.count({ where: { id } })) > 0
  },

  buscarPorChave(chaveIdempotencia: string): Promise<RespostaGravada | null> {
    return prisma.resposta.findUnique({ where: { chaveIdempotencia }, select: CAMPOS_DA_GRAVADA })
  },

  /** Pesquisa geral: as avaliações já gravadas com estas chaves, sem ordem. */
  buscarPorChaves(chaves: string[]): Promise<RespostaGravadaComChave[]> {
    return prisma.resposta.findMany({
      where: { chaveIdempotencia: { in: chaves } },
      select: CAMPOS_DA_GRAVADA_COM_CHAVE,
    })
  },

  /**
   * Grava a avaliação, os itens e o vínculo com a equipe do plantão, se houver escala para o dia (ver
   * `refazerVinculos`). Lança o `P2002` do Prisma se a chave já foi usada.
   */
  async criar(resposta: NovaResposta): Promise<RespostaGravada> {
    const [gravada] = await pesquisaRepository.criarVarias([resposta])
    if (!gravada) throw new Error('A avaliação gravada não voltou da transação')
    return gravada
  },

  /**
   * O reenvio da chave numa avaliação ainda sem a nota: completa-a com o envio, numa transação só (veja o
   * `completarNa`). Devolve `null`, sem gravar, se outro pedido a concluiu antes.
   */
  completar(
    envio: EnvioNaAvaliacaoAberta,
    agora: Date,
    classificar: Classificar,
  ): Promise<RespostaGravada | null> {
    return prisma.$transaction((tx) => completarNa(tx, envio, agora, classificar))
  },

  /**
   * Pesquisa geral, na nota de 0 a 10: conclui as avaliações que já nasceram e cria as dos setores sem
   * resposta, com os vínculos (ver `refazerVinculos`), numa transação só, e as devolve na ordem do pedido. Ou o
   * envio entra inteiro, ou nada entra: uma chave usada por outro pedido ao mesmo tempo lança o `P2002` do Prisma,
   * e uma avaliação concluída por outro pedido no meio do caminho faz a função devolver `null`.
   */
  async concluirGeral(
    avaliacoes: AvaliacaoDoEnvioGeral[],
    agora: Date,
    classificar: Classificar,
  ): Promise<RespostaGravada[] | null> {
    try {
      return await prisma.$transaction(async (tx) => {
        const gravadas: RespostaGravada[] = []
        const criadas: number[] = []
        for (const avaliacao of avaliacoes) {
          if ('criar' in avaliacao) {
            const { itens, ...resposta } = avaliacao.criar
            const criada = await tx.resposta.create({
              data: { ...resposta, itens: { create: itens } },
              select: CAMPOS_DA_GRAVADA,
            })
            criadas.push(criada.id)
            gravadas.push(criada)
            continue
          }
          const concluida = await completarNa(tx, avaliacao.concluir, agora, classificar)
          if (!concluida) throw new AvaliacaoJaConcluida()
          gravadas.push(concluida)
        }
        // As que já nasceram ganharam o vínculo na criação; o setor, o turno e o dia não mudam na conclusão.
        await refazerVinculos(tx, { respostaIds: criadas })
        return gravadas
      })
    } catch (erro) {
      if (erro instanceof AvaliacaoJaConcluida) return null
      throw erro
    }
  },

  /** A avaliação que o token abre: o token tem de ser desta avaliação e estar no prazo. `null` se não vale. */
  buscarPeloToken(id: number, tokenComplementoHash: string, agora: Date): Promise<AvaliacaoDoToken | null> {
    return prisma.resposta.findFirst({
      where: { id, tokenComplementoHash, tokenComplementoExpiraEm: { gt: agora } },
      select: CAMPOS_DA_AVALIACAO_DO_TOKEN,
    })
  },

  /**
   * Grava, pelo token, uma resposta, o apagamento de uma resposta ou a nota de 0 a 10, numa avaliação ainda sem
   * a nota, e estende o prazo do token. Tudo numa transação: o `UPDATE` que confere o token e a conclusão trava
   * a avaliação, e a classificação é refeita com o que ela tem depois da gravação. Devolve `null`, sem gravar
   * nada, se o token não vale mais ou a avaliação foi concluída por outro pedido no meio do caminho.
   */
  mudar(
    id: number,
    tokenComplementoHash: string,
    agora: Date,
    tokenComplementoExpiraEm: Date,
    mudanca: Mudanca,
    classificar: Classificar,
  ): Promise<RespostaGravada | null> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.resposta.updateMany({
        where: { id, tokenComplementoHash, tokenComplementoExpiraEm: { gt: agora }, concluidaEm: null },
        data: {
          tokenComplementoExpiraEm,
          ...(mudanca.tipo === 'nota' && { nps: mudanca.nps, concluidaEm: agora }),
        },
      })
      if (count === 0) return null

      if (mudanca.tipo === 'item') await gravarItem(tx, id, mudanca.item)
      if (mudanca.tipo === 'apagar') {
        await tx.respostaItem.deleteMany({ where: { respostaId: id, perguntaId: mudanca.perguntaId } })
      }
      return reclassificar(tx, id, classificar)
    })
  },

  /**
   * Grava as avaliações, com os itens e os vínculos, numa transação só, e as devolve na mesma ordem (o `criar`
   * usa com uma). Se uma chave já foi usada, o `P2002` desfaz todas: ou o envio entra inteiro, ou nada entra.
   */
  criarVarias(respostas: NovaResposta[]): Promise<RespostaGravada[]> {
    return prisma.$transaction(async (tx) => {
      const gravadas: RespostaGravada[] = []
      for (const { itens, ...resposta } of respostas) {
        gravadas.push(
          await tx.resposta.create({
            data: { ...resposta, itens: { create: itens } },
            select: CAMPOS_DA_GRAVADA,
          }),
        )
      }
      await refazerVinculos(tx, { respostaIds: gravadas.map(({ id }) => id) })
      return gravadas
    })
  },

  /**
   * Pesquisa geral: troca os tokens de complemento de várias avaliações, numa transação só. Se uma delas já foi
   * complementada (o token usado fica sem hash), nenhuma troca vale e a função devolve `false`.
   */
  async trocarTokens(trocas: TrocaDeToken[]): Promise<boolean> {
    try {
      await prisma.$transaction(async (tx) => {
        for (const { id, ...token } of trocas) {
          const { count } = await tx.resposta.updateMany({
            where: { id, tokenComplementoHash: { not: null } },
            data: token,
          })
          if (count === 0) throw new TokenJaUsado()
        }
      })
      return true
    } catch (erro) {
      if (erro instanceof TokenJaUsado) return false
      throw erro
    }
  },

  /**
   * Troca o token de complemento, se o complemento ainda não foi feito: o token usado fica sem hash (ticket
   * 11). Devolve `false` quando não havia token para trocar.
   */
  async trocarToken(
    id: number,
    tokenComplementoHash: string,
    tokenComplementoExpiraEm: Date,
  ): Promise<boolean> {
    const { count } = await prisma.resposta.updateMany({
      where: { id, tokenComplementoHash: { not: null } },
      data: { tokenComplementoHash, tokenComplementoExpiraEm },
    })
    return count > 0
  },

  /**
   * Usa o token e grava o complemento, numa transação só. O token só vale se for desta avaliação e estiver no
   * prazo; usado, perde o hash e a validade. O `updateMany` vira um `UPDATE` só, que confere o hash e o prazo
   * na mesma instrução que os apaga: num segundo uso ao mesmo tempo, o PostgreSQL espera o primeiro terminar,
   * confere de novo e não acha mais o token. O complemento só vale na avaliação concluída. Devolve `false`, sem
   * gravar nada, quando o token não valia ou a avaliação não tinha a nota.
   */
  complementar(
    id: number,
    tokenComplementoHash: string,
    agora: Date,
    { comentario, contato }: NovoComplemento,
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const { count } = await tx.resposta.updateMany({
        where: {
          id,
          tokenComplementoHash,
          tokenComplementoExpiraEm: { gt: agora },
          concluidaEm: { not: null },
        },
        data: { tokenComplementoHash: null, tokenComplementoExpiraEm: null },
      })
      if (count === 0) return false

      if (comentario) await tx.comentario.create({ data: { respostaId: id, ...comentario } })
      if (contato) await tx.contatoRetorno.create({ data: { respostaId: id, ...contato } })
      return true
    })
  },
}
