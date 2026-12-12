import { AVALIACAO_COM_RESPOSTA, condicoesDoPainel } from '../../database/filtros-do-painel'
import { CAMPOS_DOS_LIMITES } from '../../database/limites-da-avaliacao'
import { prisma } from '../../database/prisma'
import { Prisma } from '../../generated/prisma/client'
import type { Canal } from '../../shared/http/canal'
import type { FiltrosDoPainel } from '../../shared/http/filtros-do-painel'
import { paginar, type Paginacao } from '../../shared/http/pagination'
import type { Classificacao } from '../../shared/rules/classificar-nota'
import type { Ordem, OrdenacaoDasRespostas, SituacaoDaAvaliacao } from './respostas.schemas'

// As consultas das respostas do painel. A lista e o detalhe leem o resumo com as mesmas colunas, e a lista usa
// os filtros do painel (`condicoesDoPainel`), com o escopo de setor dentro da própria consulta.

/** Uma resposta como a lista e o detalhe a mostram, com o instante do envio ainda em `Date`. */
export interface RespostaDoBanco {
  id: number
  setorId: number
  setor: string
  canal: Canal
  /** `AAAA-MM-DD`. */
  dataAtendimento: string
  turno: string
  /** `null` na avaliação que parou antes da nota de 0 a 10. */
  nps: number | null
  classificacao: Classificacao
  /** O instante da primeira resposta. */
  enviadoEm: Date
  concluida: boolean
  temComentario: boolean
  temMotivo: boolean
  pediuRetorno: boolean
}

/** O que a lista filtra além dos filtros do painel. */
export interface FiltrosDasRespostas {
  classificacao?: Classificacao
  situacao?: SituacaoDaAvaliacao
  comComentario?: boolean
  comRetorno?: boolean
}

export interface OrdemDaLista {
  ordenarPor: OrdenacaoDasRespostas
  ordem: Ordem
}

/** A coluna de cada ordenação: a lista só ordena por estas, nunca por um texto que veio no pedido. */
const COLUNAS_DA_ORDEM: Record<OrdenacaoDasRespostas, Prisma.Sql> = {
  dataAtendimento: Prisma.sql`r.data_atendimento`,
  enviadoEm: Prisma.sql`r.enviado_em`,
  nps: Prisma.sql`r.nps`,
}

const SENTIDOS: Record<Ordem, Prisma.Sql> = { asc: Prisma.sql`ASC`, desc: Prisma.sql`DESC` }

/**
 * A resposta `r` com o setor `s`, o turno `t`, o comentário `co` e o pedido de retorno `cr`. Cada resposta tem
 * no máximo um comentário e um pedido (os dois são únicos por resposta), então as junções não repetem linhas.
 */
const RESPOSTAS_COM_AS_PARTES = Prisma.sql`
  FROM respostas r
  JOIN setores s ON s.id = r.setor_id
  JOIN turnos t ON t.id = r.turno_id
  LEFT JOIN comentarios co ON co.resposta_id = r.id
  LEFT JOIN contatos_retorno cr ON cr.resposta_id = r.id`

/** As colunas do resumo de cada resposta, no formato da `RespostaDoBanco`. */
const COLUNAS_DO_RESUMO = Prisma.sql`
  r.id, r.setor_id AS "setorId", s.nome AS setor, r.canal::text AS canal,
  to_char(r.data_atendimento, 'YYYY-MM-DD') AS "dataAtendimento", t.nome AS turno, r.nps::int AS nps,
  r.classificacao::text AS classificacao, r.enviado_em AS "enviadoEm",
  (r.concluida_em IS NOT NULL) AS concluida,
  (co.id IS NOT NULL) AS "temComentario",
  EXISTS (SELECT 1 FROM resposta_itens ri WHERE ri.resposta_id = r.id AND ri.motivo IS NOT NULL) AS "temMotivo",
  (cr.id IS NOT NULL) AS "pediuRetorno"`

/** `IS NOT NULL` para `true` e `IS NULL` para `false`: a resposta tem a parte, ou não tem. */
function temAParte(coluna: Prisma.Sql, tem: boolean): Prisma.Sql {
  return tem ? Prisma.sql`${coluna} IS NOT NULL` : Prisma.sql`${coluna} IS NULL`
}

function condicoesDaLista(
  filtros: FiltrosDoPainel,
  { classificacao, situacao, comComentario, comRetorno }: FiltrosDasRespostas,
  setorIds: readonly number[] | null,
): Prisma.Sql {
  const condicoes = [condicoesDoPainel(filtros, setorIds)]
  if (classificacao !== undefined)
    condicoes.push(Prisma.sql`r.classificacao = ${classificacao}::classificacao`)
  if (situacao !== undefined) condicoes.push(temAParte(Prisma.sql`r.concluida_em`, situacao === 'CONCLUIDA'))
  if (comComentario !== undefined) condicoes.push(temAParte(Prisma.sql`co.id`, comComentario))
  if (comRetorno !== undefined) condicoes.push(temAParte(Prisma.sql`cr.id`, comRetorno))
  return Prisma.join(condicoes, ' AND ')
}

/** As partes de uma resposta que só o detalhe mostra. */
const PARTES_DO_DETALHE = {
  // Os limites com que a avaliação nasceu, para classificar cada nota de 1 a 5.
  ...CAMPOS_DOS_LIMITES,
  itens: {
    select: {
      perguntaId: true,
      perguntaTexto: true,
      tipo: true,
      valorNumero: true,
      valorTexto: true,
      motivo: true,
      categoria: { select: { nome: true } },
    },
    // A pesquisa grava os itens na ordem em que o front os mostrou: o ID guarda a ordem que o paciente viu,
    // mesmo que as perguntas mudem de lugar depois.
    orderBy: { id: 'asc' },
  },
  comentario: { select: { tipo: true, texto: true } },
  // Só os 4 últimos dígitos: o telefone cifrado não sai daqui.
  contato: { select: { id: true, telefoneFinal: true, status: true } },
  // Quem estava no plantão: os vínculos com a escala, com o nome e a função de cada profissional.
  vinculos: {
    select: {
      status: true,
      plantao: {
        select: {
          inicio: true,
          fim: true,
          funcao: true,
          diaDaSemana: true,
          data: true,
          profissional: { select: { nome: true } },
        },
      },
    },
    orderBy: { id: 'asc' },
  },
} satisfies Prisma.RespostaSelect

export type PartesDoDetalhe = Prisma.RespostaGetPayload<{ select: typeof PARTES_DO_DETALHE }>

export const respostasRepository = {
  /**
   * As respostas dos filtros e do escopo, na ordem pedida e na página pedida, e o total de todas as páginas,
   * numa transação só. No empate da ordem, a de ID maior primeiro na ordem `desc`, e a de ID menor na `asc`. Na
   * ordem pelo NPS, as avaliações sem a nota vêm no fim, nas duas direções.
   */
  async listar(
    filtros: FiltrosDoPainel,
    filtrosDasRespostas: FiltrosDasRespostas,
    { ordenarPor, ordem }: OrdemDaLista,
    paginacao: Paginacao,
    setorIds: readonly number[] | null,
  ): Promise<{ respostas: RespostaDoBanco[]; total: number }> {
    const { skip, take } = paginar(paginacao)
    const condicoes = condicoesDaLista(filtros, filtrosDasRespostas, setorIds)
    const sentido = SENTIDOS[ordem]
    const [respostas, [contagem]] = await prisma.$transaction([
      prisma.$queryRaw<RespostaDoBanco[]>`
        SELECT ${COLUNAS_DO_RESUMO}
        ${RESPOSTAS_COM_AS_PARTES}
        WHERE ${condicoes}
        ORDER BY ${COLUNAS_DA_ORDEM[ordenarPor]} ${sentido} NULLS LAST, r.id ${sentido}
        LIMIT ${take} OFFSET ${skip}`,
      prisma.$queryRaw<{ total: number }[]>`
        SELECT count(*)::int AS total
        ${RESPOSTAS_COM_AS_PARTES}
        WHERE ${condicoes}`,
    ])
    return { respostas, total: contagem?.total ?? 0 }
  },

  /**
   * O resumo de uma resposta pelo ID, com as mesmas colunas da lista; `undefined` se ela não existir ou não
   * tiver resposta nenhuma, como na lista.
   */
  async buscar(id: number): Promise<RespostaDoBanco | undefined> {
    const [resposta] = await prisma.$queryRaw<RespostaDoBanco[]>`
      SELECT ${COLUNAS_DO_RESUMO}
      ${RESPOSTAS_COM_AS_PARTES}
      WHERE r.id = ${id} AND ${AVALIACAO_COM_RESPOSTA}`
    return resposta
  },

  /**
   * Os limites de nota, os itens, o comentário, o pedido de retorno (sem o telefone cifrado) e os vínculos de uma
   * resposta.
   */
  partesDoDetalhe(id: number): Promise<PartesDoDetalhe | null> {
    return prisma.resposta.findUnique({ where: { id }, select: PARTES_DO_DETALHE })
  },
}
