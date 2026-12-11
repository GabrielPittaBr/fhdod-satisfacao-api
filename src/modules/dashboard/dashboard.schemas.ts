import { z } from 'zod'
import {
  CAMPOS_DOS_FILTROS_DO_DASHBOARD,
  filtrosDoDashboardSchema,
  periodoEmOrdem,
  periodoValido,
} from '../../shared/http/filtros-do-painel'
import { paginacaoSchema } from '../../shared/http/pagination'
import { diaDoCalendario, segundaDaSemana } from '../../shared/rules/calendario'
import { NOTA_BOA_A_PARTIR_DE } from '../../shared/rules/notas-da-escala'
import { MINIMO_DE_NOTAS_DO_PONTO, TAMANHO_DO_RANKING } from '../../shared/rules/ranking-de-pontos'
import { classificacaoSchema, tipoComentarioSchema } from '../pesquisa/pesquisa.schemas'

/** Comentários por página, no dashboard, quando o pedido não diz quantos. */
export const COMENTARIOS_POR_PAGINA = 8

/** Como a evolução agrupa as respostas. A semana começa na segunda, como a do `date_trunc` do PostgreSQL. */
export const GRANULARIDADES = ['DIA', 'SEMANA', 'MES'] as const

export type Granularidade = (typeof GRANULARIDADES)[number]

/**
 * Pontos de uma evolução, no máximo: um ano inteiro por dia. Sem limite, um período de séculos por dia faria o
 * banco gerar e a API devolver milhões de pontos.
 */
export const MAXIMO_DE_PONTOS = 366

export const MENSAGEM_GRANULARIDADE = 'Escolha por dia, por semana ou por mês'

/** O que fazer quando o período tem pontos demais, em cada granularidade. */
export const MENSAGENS_DE_PONTOS_DEMAIS: Record<Granularidade, string> = {
  DIA: `Escolha um período de até ${MAXIMO_DE_PONTOS} dias ou veja por semana ou por mês`,
  SEMANA: `Escolha um período de até ${MAXIMO_DE_PONTOS} semanas ou veja por mês`,
  MES: `Escolha um período de até ${MAXIMO_DE_PONTOS} meses`,
}

// ---------- Respostas ----------

export const npsSchema = z
  .number()
  .int()
  .nullable()
  .meta({
    description:
      '% de promotores (9 e 10) menos % de detratores (0 a 6), arredondado, de -100 a 100, só com as avaliações ' +
      'que chegaram à nota de 0 a 10; `null` sem nenhuma.',
    example: 42,
  })

export const resumoSchema = z
  .object({
    nps: npsSchema,
    total: z
      .number()
      .int()
      .meta({
        description:
          'Avaliações que chegaram à nota de 0 a 10 no período: as que entram no NPS. As que pararam antes são ' +
          '`avaliacoes` menos `total`.',
      }),
    avaliacoes: z
      .number()
      .int()
      .optional()
      .meta({
        description:
          'Todas as avaliações no período, concluídas ou interrompidas antes da nota de 0 a 10. A API sempre o ' +
          'manda; é opcional no contrato só para não quebrar quem já usava o resumo.',
      }),
    promotores: z.number().int().meta({ description: 'Avaliações com NPS 9 ou 10.' }),
    neutros: z.number().int().meta({ description: 'Avaliações com NPS 7 ou 8.' }),
    detratores: z.number().int().meta({ description: 'Avaliações com NPS de 0 a 6.' }),
    notasBaixas: z
      .number()
      .int()
      .meta({
        description:
          'Avaliações com classificação baixa ou baixíssima, concluídas ou não: a pior entre o NPS, se houver, e ' +
          'as notas de 1 a 5, com os limites das configurações de quando cada avaliação nasceu.',
      }),
    baixissimas: z
      .number()
      .int()
      .meta({ description: 'Avaliações com classificação baixíssima, concluídas ou não.' }),
    mediaEscala: z
      .number()
      .nullable()
      .meta({
        description:
          'Média das notas de 1 a 5 de todas as perguntas de escala respondidas, também nas avaliações que ' +
          'pararam antes da nota de 0 a 10, com uma casa decimal; `null` sem nenhuma nota.',
        example: 4.3,
      }),
  })
  .meta({ id: 'Resumo', description: 'Os números principais da pesquisa no período e nos filtros pedidos.' })

export type Resumo = z.output<typeof resumoSchema>

export const npsSetorSchema = z
  .object({
    setorId: z.number().int(),
    setor: z.string().meta({ description: 'O nome do setor, também se ele estiver desativado.' }),
    nps: npsSchema,
    total: z
      .number()
      .int()
      .meta({ description: 'Avaliações do setor no período com a nota de 0 a 10, as que entram no NPS.' }),
  })
  .meta({
    id: 'NpsSetor',
    description: 'O NPS de um setor no período, com o número de avaliações que chegaram à nota de 0 a 10.',
  })

export type NpsSetor = z.output<typeof npsSetorSchema>

export const pontoEvolucaoSchema = z
  .object({
    periodo: z.string().meta({
      description:
        'Primeiro dia do período, em AAAA-MM-DD: o dia, a segunda-feira da semana ou o dia 1 do mês.',
      example: '2026-11-02',
    }),
    nps: npsSchema,
    total: z.number().int().meta({
      description:
        'Avaliações com a nota de 0 a 10 no período, as que entram no NPS; 0 no período sem nenhuma.',
    }),
  })
  .meta({ id: 'PontoEvolucao', description: 'Um ponto da evolução do NPS.' })

export type PontoEvolucao = z.output<typeof pontoEvolucaoSchema>

export const mediaSchema = z.number().meta({
  description: 'Média das notas de 1 a 5, com uma casa decimal.',
  example: 4.3,
})

export const percentual45Schema = z
  .number()
  .int()
  .meta({ description: `% de notas ${NOTA_BOA_A_PARTIR_DE} e 5, arredondado, de 0 a 100.`, example: 82 })

export const indicadorCategoriaSchema = z
  .object({
    categoriaId: z.number().int(),
    categoria: z.string().meta({ description: 'O nome da categoria, também se ela estiver desativada.' }),
    media: mediaSchema.nullable().meta({ description: 'Média das notas de 1 a 5, com uma casa decimal.' }),
    percentual45: percentual45Schema.nullable().meta({
      description: `% de notas ${NOTA_BOA_A_PARTIR_DE} e 5, arredondado, de 0 a 100.`,
    }),
    total: z.number().int().meta({ description: 'Notas de 1 a 5 da categoria no período.' }),
  })
  .meta({
    id: 'IndicadorCategoria',
    description:
      'As notas de 1 a 5 de uma categoria no período, de todos os setores. Só vêm as categorias com notas, ' +
      'então `media` e `percentual45` nunca vêm `null` nesta rota.',
  })

export type IndicadorCategoria = z.output<typeof indicadorCategoriaSchema>

export const itemRankingSchema = z
  .object({
    setorId: z.number().int(),
    setor: z.string(),
    categoriaId: z.number().int(),
    categoria: z.string(),
    media: mediaSchema,
    percentual45: percentual45Schema,
    total: z
      .number()
      .int()
      .meta({
        description: `Notas de 1 a 5 do ponto no período, ${MINIMO_DE_NOTAS_DO_PONTO} ou mais.`,
      }),
  })
  .meta({ id: 'ItemRanking', description: 'Um ponto avaliado: um setor numa categoria.' })

export type ItemRanking = z.output<typeof itemRankingSchema>

export const rankingSchema = z
  .object({
    melhores: z.array(itemRankingSchema).meta({
      description: `Até ${TAMANHO_DO_RANKING} pontos, do mais bem avaliado para baixo.`,
    }),
    piores: z.array(itemRankingSchema).meta({
      description:
        `Até ${TAMANHO_DO_RANKING} pontos, do pior para cima, entre os que não estão em \`melhores\`: com ` +
        'poucos pontos avaliados, a lista fica curta ou vazia.',
    }),
  })
  .meta({ id: 'Ranking', description: 'Onde o hospital está melhor e onde está pior.' })

export type Ranking = z.output<typeof rankingSchema>

export const comentarioRecenteSchema = z
  .object({
    id: z.number().int(),
    respostaId: z.number().int(),
    tipo: tipoComentarioSchema,
    texto: z.string(),
    setor: z.string().meta({ description: 'O nome do setor da avaliação.' }),
    dataAtendimento: z.iso.date().meta({ description: 'O dia do atendimento, em AAAA-MM-DD.' }),
    enviadoEm: z.iso.datetime().meta({ description: 'O instante do envio da avaliação, em UTC.' }),
    classificacao: classificacaoSchema,
  })
  .meta({ id: 'ComentarioRecente', description: 'Um comentário deixado depois de uma avaliação.' })

export type ComentarioRecente = z.output<typeof comentarioRecenteSchema>

// ---------- Requisições ----------

export const granularidadeSchema = z.enum(GRANULARIDADES, { error: MENSAGEM_GRANULARIDADE }).meta({
  id: 'Granularidade',
  description: 'Um ponto por dia, por semana (de segunda a domingo) ou por mês.',
})

/** Quantos pontos a evolução tem de `inicio` a `fim`, contando o período de cada ponta inteiro. */
export function quantidadeDePeriodos(inicio: string, fim: string, granularidade: Granularidade): number {
  if (granularidade === 'MES') {
    const [anoInicio = 0, mesInicio = 0] = inicio.split('-').map(Number)
    const [anoFim = 0, mesFim = 0] = fim.split('-').map(Number)
    return (anoFim - anoInicio) * 12 + (mesFim - mesInicio) + 1
  }
  const [primeiro, ultimo] = [diaDoCalendario(inicio), diaDoCalendario(fim)]
  if (granularidade === 'DIA') return ultimo - primeiro + 1
  return (segundaDaSemana(ultimo) - segundaDaSemana(primeiro)) / 7 + 1
}

const evolucaoQuery = z
  .object({ ...CAMPOS_DOS_FILTROS_DO_DASHBOARD, granularidade: granularidadeSchema })
  .superRefine(periodoEmOrdem)
  .superRefine(({ inicio, fim, granularidade }, contexto) => {
    // A data inválida e o período invertido já têm o seu erro.
    if (!periodoValido(inicio, fim) || inicio > fim) return
    if (quantidadeDePeriodos(inicio, fim, granularidade) > MAXIMO_DE_PONTOS) {
      contexto.addIssue({
        code: 'custom',
        path: ['granularidade'],
        message: MENSAGENS_DE_PONTOS_DEMAIS[granularidade],
      })
    }
  })

export const buscarResumo = { query: filtrosDoDashboardSchema }

export const buscarNpsPorSetor = { query: filtrosDoDashboardSchema }

export const buscarEvolucao = { query: evolucaoQuery }

export type FiltrosDaEvolucao = z.output<typeof evolucaoQuery>

export const buscarCategorias = { query: filtrosDoDashboardSchema }

export const buscarRanking = { query: filtrosDoDashboardSchema }

const comentariosQuery = z
  .object({
    ...CAMPOS_DOS_FILTROS_DO_DASHBOARD,
    tipo: tipoComentarioSchema.optional(),
    pagina: paginacaoSchema.shape.pagina,
    porPagina: paginacaoSchema.shape.porPagina.unwrap().default(COMENTARIOS_POR_PAGINA),
  })
  .superRefine(periodoEmOrdem)

export const buscarComentarios = { query: comentariosQuery }

export type FiltrosDosComentarios = z.output<typeof comentariosQuery>
