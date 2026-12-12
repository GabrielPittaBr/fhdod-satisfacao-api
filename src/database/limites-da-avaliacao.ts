import type { Prisma } from '../generated/prisma/client'
import type { LimitesDeNota } from '../shared/rules/classificar-nota'

// Cada avaliação guarda os limites de nota com que nasceu e é classificada por eles até o fim: mudar um limite nas
// configurações vale só para as avaliações novas. Aqui fica a troca entre as colunas de `respostas` e os
// `LimitesDeNota` das regras.

/** Os limites de uma avaliação, para o `select` de quem a classifica. */
export const CAMPOS_DOS_LIMITES = {
  npsLimiteBaixa: true,
  npsLimiteBaixissima: true,
  escalaLimiteBaixa: true,
  escalaLimiteBaixissima: true,
} satisfies Prisma.RespostaSelect

type LimitesNoBanco = Prisma.RespostaGetPayload<{ select: typeof CAMPOS_DOS_LIMITES }>

/** Os limites de agora, das configurações, para gravar numa avaliação que nasce. */
export function limitesParaGravar(limites: LimitesDeNota): LimitesNoBanco {
  return {
    npsLimiteBaixa: limites.nps_limite_baixa,
    npsLimiteBaixissima: limites.nps_limite_baixissima,
    escalaLimiteBaixa: limites.escala_limite_baixa,
    escalaLimiteBaixissima: limites.escala_limite_baixissima,
  }
}

/** Os limites com que a avaliação nasceu, para classificá-la. */
export function limitesDaAvaliacao(avaliacao: LimitesNoBanco): LimitesDeNota {
  return {
    nps_limite_baixa: avaliacao.npsLimiteBaixa,
    nps_limite_baixissima: avaliacao.npsLimiteBaixissima,
    escala_limite_baixa: avaliacao.escalaLimiteBaixa,
    escala_limite_baixissima: avaliacao.escalaLimiteBaixissima,
  }
}
