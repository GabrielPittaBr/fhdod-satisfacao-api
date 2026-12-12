import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { condicoesDoPainel } from '../../database/filtros-do-painel'
import { prisma } from '../../database/prisma'
import { Prisma } from '../../generated/prisma/client'
import type { AcaoDaAuditoria } from '../../shared/constants/acoes-da-auditoria'
import type {
  DesfechoDoRetorno,
  EventoDoRetorno,
  ResultadoDaLigacao,
  StatusRetorno,
} from '../../shared/constants/status-de-retorno'
import type { TipoComentario } from '../../shared/constants/tipos-de-comentario'
import type { FiltrosDoPainel } from '../../shared/http/filtros-do-painel'
import { paginar, type Paginacao } from '../../shared/http/pagination'
import type { Classificacao } from '../../shared/rules/classificar-nota'

const ENTIDADE = 'contatos_retorno'

/** Um pedido de retorno como a lista o lê: só os 4 últimos dígitos do telefone, nunca o cifrado. */
export interface PedidoDoBanco {
  id: number
  respostaId: number
  setorId: number
  setor: string
  /** `AAAA-MM-DD`. */
  dataAtendimento: string
  nps: number
  classificacao: Classificacao
  comentarioTipo: TipoComentario | null
  comentarioTexto: string | null
  telefoneFinal: string
  consentimentoEm: Date
  status: StatusRetorno
  responsavelId: number | null
  responsavelNome: string | null
  assumidoEm: Date | null
  ligacoes: number
  ultimaLigacaoResultado: ResultadoDaLigacao | null
  ultimaLigacaoEm: Date | null
  desfecho: DesfechoDoRetorno | null
  mensagem: string | null
  resolvidoEm: Date | null
}

/** Os filtros só dos pedidos de retorno, além dos do painel. */
export interface FiltrosDosPedidos {
  /** Vazio ou ausente: todos. */
  status?: readonly StatusRetorno[]
  /** Só os pedidos em atendimento com esta pessoa. */
  comResponsavelId?: number
}

/** A situação de um pedido, para o service decidir se a ação pode: quem está com ele e o setor da avaliação. */
export interface SituacaoDoPedido {
  id: number
  respostaId: number
  setorId: number
  status: StatusRetorno
  responsavel: { id: number; nome: string } | null
}

/** O que a revelação do telefone precisa: a situação do pedido e o número cifrado. */
export interface TelefoneDoPedido extends SituacaoDoPedido {
  telefoneCifrado: string
}

/** As ligações registradas num pedido, de qualquer pessoa, também as de antes de uma devolução. */
export interface LigacoesDoPedido {
  total: number
  atendidas: number
}

/** Um passo do atendimento: o que muda no pedido e as linhas do histórico e da auditoria. */
export interface Passo {
  evento: EventoDoRetorno
  acao: AcaoDaAuditoria
  statusNovo: StatusRetorno
  /** As outras colunas do pedido que mudam, além do status. */
  pedido?: Pick<
    Prisma.ContatoRetornoUncheckedUpdateManyInput,
    'responsavelId' | 'assumidoEm' | 'desfecho' | 'observacoes' | 'resolvidoEm'
  >
  resultado?: ResultadoDaLigacao
  /** Vai só para o histórico: a auditoria fica sem os textos, que são dados do paciente. */
  observacao?: string
  desfecho?: DesfechoDoRetorno
}

/**
 * Um pedido `cr` com a resposta `r`, o setor `s`, o comentário `co`, o responsável `u` e a última ligação `ul`, que
 * traz também quantas foram. O ID diz a ordem do histórico: as linhas de um pedido entram uma de cada vez, com a
 * linha do pedido travada.
 */
const PEDIDOS_COM_AS_PARTES = Prisma.sql`
  FROM contatos_retorno cr
  JOIN respostas r ON r.id = cr.resposta_id
  JOIN setores s ON s.id = r.setor_id
  LEFT JOIN comentarios co ON co.resposta_id = r.id
  LEFT JOIN usuarios u ON u.id = cr.responsavel_id
  LEFT JOIN LATERAL (
    SELECT h.resultado, h.criado_em, count(*) OVER ()::int AS total
    FROM contato_historico h
    WHERE h.contato_id = cr.id AND h.evento = 'LIGACAO'
    ORDER BY h.id DESC
    LIMIT 1
  ) ul ON true`

const COLUNAS_DO_PEDIDO = Prisma.sql`
  cr.id, cr.resposta_id AS "respostaId", r.setor_id AS "setorId", s.nome AS setor,
  to_char(r.data_atendimento, 'YYYY-MM-DD') AS "dataAtendimento", r.nps::int AS nps,
  r.classificacao::text AS classificacao, co.tipo::text AS "comentarioTipo",
  co.texto AS "comentarioTexto", cr.telefone_final AS "telefoneFinal",
  cr.consentimento_em AS "consentimentoEm", cr.status::text AS status,
  cr.responsavel_id AS "responsavelId", u.nome AS "responsavelNome", cr.assumido_em AS "assumidoEm",
  coalesce(ul.total, 0) AS ligacoes, ul.resultado::text AS "ultimaLigacaoResultado",
  ul.criado_em AS "ultimaLigacaoEm", cr.desfecho::text AS desfecho, cr.observacoes AS mensagem,
  cr.resolvido_em AS "resolvidoEm"`

function condicoesDaLista(
  filtros: FiltrosDoPainel,
  { status, comResponsavelId }: FiltrosDosPedidos,
  setorIds: readonly number[] | null,
): Prisma.Sql {
  const condicoes = [condicoesDoPainel(filtros, setorIds)]
  if (status?.length) condicoes.push(Prisma.sql`cr.status = ANY(${[...status]}::status_retorno[])`)
  if (comResponsavelId !== undefined) {
    // O encerrado guarda quem o encerrou, mas não está mais com ninguém.
    condicoes.push(Prisma.sql`cr.responsavel_id = ${comResponsavelId} AND cr.status = 'EM_ATENDIMENTO'`)
  }
  return Prisma.join(condicoes, ' AND ')
}

/** Um pedido pelo ID, com as colunas da lista, na transação de quem chama. */
async function lerPedido(tx: Prisma.TransactionClient, id: number): Promise<PedidoDoBanco | undefined> {
  const [pedido] = await tx.$queryRaw<PedidoDoBanco[]>`
    SELECT ${COLUNAS_DO_PEDIDO}
    ${PEDIDOS_COM_AS_PARTES}
    WHERE cr.id = ${id}`
  return pedido
}

const CAMPOS_DA_SITUACAO = {
  id: true,
  respostaId: true,
  status: true,
  responsavel: { select: { id: true, nome: true } },
  resposta: { select: { setorId: true } },
} satisfies Prisma.ContatoRetornoSelect

/**
 * Muda o pedido só se ele ainda está no status e com o responsável que o service leu, na mesma instrução: de dois
 * pedidos ao mesmo tempo, um muda, e o outro não acha a linha. A linha fica travada até o fim da transação.
 */
async function mudarSeIgual(
  tx: Prisma.TransactionClient,
  { id, status, responsavel }: SituacaoDoPedido,
  data: Prisma.ContatoRetornoUncheckedUpdateManyInput,
): Promise<boolean> {
  const { count } = await tx.contatoRetorno.updateMany({
    where: { id, status, responsavelId: responsavel?.id ?? null },
    data,
  })
  return count > 0
}

/** Grava a linha do histórico e a da auditoria de um passo, e devolve o pedido como ficou. */
async function registrarPasso(
  tx: Prisma.TransactionClient,
  { id, respostaId, setorId, status: statusAnterior }: SituacaoDoPedido,
  autor: Autor,
  agora: Date,
  { evento, acao, statusNovo, resultado, observacao, desfecho }: Passo,
): Promise<PedidoDoBanco> {
  await tx.contatoHistorico.create({
    data: {
      contatoId: id,
      evento,
      statusAnterior,
      statusNovo,
      resultado,
      observacao,
      usuarioId: autor.usuarioId,
      criadoEm: agora,
    },
  })
  await tx.auditoria.create({
    data: linhaDeAuditoria(autor, {
      acao,
      entidade: ENTIDADE,
      entidadeId: id,
      setores: [setorId],
      dados: {
        respostaId,
        setorId,
        statusAnterior,
        statusNovo,
        ...(resultado && { resultado }),
        ...(desfecho && { desfecho }),
      },
    }),
  })
  return (await lerPedido(tx, id))!
}

export const contatosRepository = {
  /**
   * Os pedidos de retorno das respostas dos filtros e do escopo, do consentimento mais recente para o mais
   * antigo, na página pedida, e o total de todas as páginas, numa transação só.
   */
  async listar(
    filtros: FiltrosDoPainel,
    filtrosDosPedidos: FiltrosDosPedidos,
    paginacao: Paginacao,
    setorIds: readonly number[] | null,
  ): Promise<{ pedidos: PedidoDoBanco[]; total: number }> {
    const { skip, take } = paginar(paginacao)
    const condicoes = condicoesDaLista(filtros, filtrosDosPedidos, setorIds)
    const [pedidos, [contagem]] = await prisma.$transaction([
      prisma.$queryRaw<PedidoDoBanco[]>`
        SELECT ${COLUNAS_DO_PEDIDO}
        ${PEDIDOS_COM_AS_PARTES}
        WHERE ${condicoes}
        ORDER BY cr.consentimento_em DESC, cr.id DESC
        LIMIT ${take} OFFSET ${skip}`,
      prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total
        FROM contatos_retorno cr
        JOIN respostas r ON r.id = cr.resposta_id
        WHERE ${condicoes}`,
    ])
    return { pedidos, total: contagem?.total ?? 0 }
  },

  /** Um pedido, com as colunas da lista; `undefined` se não existir. */
  buscar(id: number): Promise<PedidoDoBanco | undefined> {
    return lerPedido(prisma, id)
  },

  /** Os passos do atendimento de um pedido, do mais antigo para o mais recente, com o nome de quem fez cada um. */
  historico(contatoId: number) {
    return prisma.contatoHistorico.findMany({
      where: { contatoId },
      orderBy: { id: 'asc' },
      select: {
        evento: true,
        statusAnterior: true,
        statusNovo: true,
        resultado: true,
        observacao: true,
        usuario: { select: { id: true, nome: true } },
        criadoEm: true,
      },
    })
  },

  /** A situação de um pedido, com o setor da avaliação; `null` se ele não existir. */
  async buscarSituacao(id: number): Promise<SituacaoDoPedido | null> {
    const pedido = await prisma.contatoRetorno.findUnique({ where: { id }, select: CAMPOS_DA_SITUACAO })
    if (!pedido) return null
    const { resposta, ...situacao } = pedido
    return { ...situacao, setorId: resposta.setorId }
  },

  /** A situação de um pedido com o telefone cifrado; `null` se ele não existir. */
  async buscarTelefone(id: number): Promise<TelefoneDoPedido | null> {
    const pedido = await prisma.contatoRetorno.findUnique({
      where: { id },
      select: { ...CAMPOS_DA_SITUACAO, telefoneCifrado: true },
    })
    if (!pedido) return null
    const { resposta, ...telefone } = pedido
    return { ...telefone, setorId: resposta.setorId }
  },

  /**
   * Põe o pedido da fila com quem o assume, num `UPDATE` só, que confere o status e o responsável. Devolve o pedido
   * como ficou, ou `null` se alguém o mudou antes.
   */
  assumir(
    situacao: SituacaoDoPedido,
    autor: Autor,
    agora: Date,
    passo: Passo,
  ): Promise<PedidoDoBanco | null> {
    return prisma.$transaction(async (tx) => {
      const mudou = await mudarSeIgual(tx, situacao, { status: passo.statusNovo, ...passo.pedido })
      return mudou ? registrarPasso(tx, situacao, autor, agora, passo) : null
    })
  },

  /**
   * Dá um passo num pedido em atendimento. O primeiro `UPDATE` não muda nada: confere que o pedido continua como o
   * service o leu e o trava, e assim o `decidir` recebe as ligações sem que outra entre no meio do caminho. O
   * `decidir` pode lançar um erro, e nada é gravado. Devolve o pedido como ficou, ou `null` se alguém o mudou antes.
   */
  avancar(
    situacao: SituacaoDoPedido,
    autor: Autor,
    agora: Date,
    decidir: (ligacoes: LigacoesDoPedido) => Passo,
  ): Promise<PedidoDoBanco | null> {
    return prisma.$transaction(async (tx) => {
      if (!(await mudarSeIgual(tx, situacao, { status: situacao.status }))) return null

      const ligacoes = await tx.contatoHistorico.groupBy({
        by: ['resultado'],
        where: { contatoId: situacao.id, evento: 'LIGACAO' },
        _count: true,
      })
      const passo = decidir({
        total: ligacoes.reduce((total, { _count }) => total + _count, 0),
        atendidas: ligacoes.find(({ resultado }) => resultado === 'ATENDEU')?._count ?? 0,
      })
      await tx.contatoRetorno.update({
        where: { id: situacao.id },
        data: { status: passo.statusNovo, ...passo.pedido },
      })
      return registrarPasso(tx, situacao, autor, agora, passo)
    })
  },

  /** Registra na auditoria quem viu o número completo de um pedido, e quando. O telefone não vai em `dados`. */
  async registrarRevelacao(pedido: TelefoneDoPedido, autor: Autor): Promise<void> {
    await prisma.auditoria.create({
      data: linhaDeAuditoria(autor, {
        acao: 'revelacao_de_telefone',
        entidade: ENTIDADE,
        entidadeId: pedido.id,
        setores: [pedido.setorId],
        dados: { respostaId: pedido.respostaId, setorId: pedido.setorId },
      }),
    })
  },
}
