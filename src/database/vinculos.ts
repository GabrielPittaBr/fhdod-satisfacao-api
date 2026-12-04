import { Prisma } from '../generated/prisma/client'

// O vínculo de cada avaliação com a equipe do plantão (docs/escalas.md, seções 6 e 7). Usado pela confirmação de
// uma escala, para as avaliações dos dias dela, e pela pesquisa, para a avaliação que chega depois.
//
// Para cada avaliação, os dias de plantão que tocam o atendimento: o próprio dia e, no turno que passa da
// meia-noite (a Noite), também a véspera, porque a avaliação guarda o dia e não a hora. Em cada um desses dias vale
// a escala confirmada mais recente que cobre o setor naquele dia: a semanal, de `vigente_desde` em diante; a com
// datas, do primeiro ao último dia dela. Os plantões dessa escala no setor, no turno e no dia (pelo dia da semana ou
// pela data) dão uma linha VINCULADA_EQUIPE cada. Coberta e sem plantão, a avaliação ganha uma NAO_VINCULADA; sem
// escala que cubra o dia, nenhuma linha.

type Cliente = Pick<Prisma.TransactionClient, '$executeRaw' | '$queryRaw'>

/** Quais avaliações refazer: pelos IDs, ou pelos setores e pelo período de atendimento de uma escala. */
export type AvaliacoesDoVinculo =
  { respostaIds: readonly number[] } | { setorIds: readonly number[]; desde: string; ate: string | null }

function condicao(avaliacoes: AvaliacoesDoVinculo): Prisma.Sql {
  if ('respostaIds' in avaliacoes) return Prisma.sql`r.id = ANY(${[...avaliacoes.respostaIds]}::int[])`
  const { setorIds, desde, ate } = avaliacoes
  return Prisma.sql`r.setor_id = ANY(${[...setorIds]}::int[])
    AND r.data_atendimento >= ${desde}::date
    AND (${ate}::date IS NULL OR r.data_atendimento <= ${ate}::date)`
}

/**
 * Apaga e refaz os vínculos das avaliações pedidas, no cliente da transação de quem chama. Devolve quantas
 * avaliações ficaram ligadas a uma escala (com plantão ou sem).
 */
export async function refazerVinculos(cliente: Cliente, avaliacoes: AvaliacoesDoVinculo): Promise<number> {
  if ('respostaIds' in avaliacoes && avaliacoes.respostaIds.length === 0) return 0
  if ('setorIds' in avaliacoes && avaliacoes.setorIds.length === 0) return 0
  const onde = condicao(avaliacoes)

  await cliente.$executeRaw`
    DELETE FROM resposta_vinculos v
    USING respostas r
    WHERE v.resposta_id = r.id AND ${onde}`

  await cliente.$executeRaw`
    WITH dias AS (
      SELECT r.id AS resposta_id, r.setor_id, r.turno_id, d.dia
      FROM respostas r
      JOIN turnos t ON t.id = r.turno_id
      CROSS JOIN LATERAL (
        VALUES (r.data_atendimento),
               (CASE WHEN t.hora_fim < t.hora_inicio THEN r.data_atendimento - 1 END)
      ) AS d(dia)
      WHERE d.dia IS NOT NULL AND ${onde}
    ),
    cobertos AS (
      SELECT dias.*, e.id AS escala_id
      FROM dias
      JOIN LATERAL (
        SELECT e.id
        FROM escalas e
        WHERE e.status = 'CONFIRMADA'
          AND e.vigente_desde <= dias.dia
          AND (e.vigente_ate IS NULL OR e.vigente_ate >= dias.dia)
          AND EXISTS (SELECT 1 FROM plantoes p WHERE p.escala_id = e.id AND p.setor_id = dias.setor_id)
        ORDER BY e.confirmado_em DESC, e.id DESC
        LIMIT 1
      ) e ON true
    ),
    ligados AS (
      SELECT DISTINCT c.resposta_id, p.id AS plantao_id
      FROM cobertos c
      JOIN plantoes p
        ON p.escala_id = c.escala_id
       AND p.setor_id = c.setor_id
       AND p.turno_id = c.turno_id
       AND (p.data = c.dia OR p.dia_da_semana = EXTRACT(ISODOW FROM c.dia)::int)
    )
    INSERT INTO resposta_vinculos (resposta_id, plantao_id, status)
    SELECT resposta_id, plantao_id, 'VINCULADA_EQUIPE'::status_vinculo FROM ligados
    UNION ALL
    SELECT DISTINCT c.resposta_id, NULL::int, 'NAO_VINCULADA'::status_vinculo
    FROM cobertos c
    WHERE NOT EXISTS (SELECT 1 FROM ligados l WHERE l.resposta_id = c.resposta_id)`

  const [contagem] = await cliente.$queryRaw<{ total: number }[]>`
    SELECT count(DISTINCT v.resposta_id)::int AS total
    FROM resposta_vinculos v
    JOIN respostas r ON r.id = v.resposta_id
    WHERE ${onde}`
  return contagem?.total ?? 0
}
