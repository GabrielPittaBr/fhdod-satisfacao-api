// Regras do convite de usuário (ticket 36): o link de uso único com que a pessoa cria a primeira senha. A validade
// cobre o fim de semana: o convite mandado na sexta ainda vale na segunda.

/** Quanto tempo o convite vale, contado da criação. */
export const HORAS_DO_CONVITE = 72
export const VALIDADE_DO_CONVITE_MS = HORAS_DO_CONVITE * 60 * 60 * 1000

/** Com este número de códigos errados, o convite fica bloqueado. */
export const TENTATIVAS_DO_CONVITE = 5

export const SITUACOES_DO_CONVITE = ['PENDENTE', 'VENCIDO', 'BLOQUEADO'] as const

export type SituacaoDoConvite = (typeof SITUACOES_DO_CONVITE)[number]

/** Só o `PENDENTE` ainda serve. O bloqueado continua bloqueado depois de vencer, para quem o gerou saber o motivo. */
export function situacaoDoConvite({
  tentativas,
  expiraEm,
}: {
  tentativas: number
  expiraEm: Date
}): SituacaoDoConvite {
  if (tentativas >= TENTATIVAS_DO_CONVITE) return 'BLOQUEADO'
  return expiraEm <= new Date() ? 'VENCIDO' : 'PENDENTE'
}
