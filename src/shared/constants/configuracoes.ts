/**
 * Configurações do sistema, com os valores padrão da tabela "Configurações do sistema" do plano. O seed base
 * grava estes valores na tabela `configuracoes` (em JSONB) na primeira instalação; daí em diante, vale o que
 * estiver no banco.
 */
export interface Configuracoes {
  /** NPS até este valor é avaliação baixa. */
  nps_limite_baixa: number
  /** NPS até este valor é avaliação baixíssima. */
  nps_limite_baixissima: number
  /** Nota de 1 a 5 até este valor é baixa. */
  escala_limite_baixa: number
  /** Nota de 1 a 5 até este valor é baixíssima. */
  escala_limite_baixissima: number
  /** Nota de 1 a 5 até este valor faz a pesquisa perguntar o motivo, numa caixa que dá para pular. */
  escala_motivo_ate_nota: number
  /** Espera, em segundos, antes de o totem reiniciar a pesquisa (de 10 a 15). */
  totem_reinicio_segundos: number
  /** Segundos sem toque até o totem perguntar se a pessoa ainda está lá. */
  totem_inatividade_segundos: number
  /** Tamanho máximo dos textos do paciente (o comentário, o motivo e a resposta livre), em caracteres. */
  texto_limite_caracteres: number
  /** Texto da pergunta do NPS. */
  nps_texto: string
}

export type ChaveConfiguracao = keyof Configuracoes

export const CONFIGURACOES_PADRAO: Readonly<Configuracoes> = Object.freeze({
  nps_limite_baixa: 6,
  nps_limite_baixissima: 2,
  escala_limite_baixa: 3,
  escala_limite_baixissima: 1,
  escala_motivo_ate_nota: 2,
  totem_reinicio_segundos: 15,
  totem_inatividade_segundos: 60,
  texto_limite_caracteres: 500,
  nps_texto: 'De 0 a 10, qual a probabilidade de você recomendar o hospital a alguém?',
})

/** Até onde um número das configurações pode ir, com as duas pontas incluídas. */
export interface Faixa {
  minimo: number
  maximo: number
}

/**
 * As configurações que o Super Admin muda pelo `PATCH /configuracoes`, com a faixa de cada uma. É a única fonte das
 * faixas: a validação do pedido e o que o `GET` mostra saem daqui. Nos limites de nota, a baixíssima ainda tem de
 * ficar abaixo da baixa, o que a faixa sozinha não garante: quem confere é o módulo `configuracoes`.
 */
export const FAIXAS_DAS_CONFIGURACOES = Object.freeze({
  // 9 e 10 são promotores, e 5 é "Muito bom": nunca contam como nota baixa.
  nps_limite_baixa: { minimo: 1, maximo: 8 },
  nps_limite_baixissima: { minimo: 0, maximo: 7 },
  escala_limite_baixa: { minimo: 2, maximo: 4 },
  escala_limite_baixissima: { minimo: 1, maximo: 3 },
  // Não se pergunta o que não foi bom a quem deu 5.
  escala_motivo_ate_nota: { minimo: 1, maximo: 4 },
  texto_limite_caracteres: { minimo: 200, maximo: 1000 },
  totem_reinicio_segundos: { minimo: 10, maximo: 15 },
  totem_inatividade_segundos: { minimo: 30, maximo: 300 },
} satisfies Partial<Record<ChaveConfiguracao, Faixa>>)

/** Uma configuração com faixa: um número, que muda pelo painel. */
export type ChaveComFaixa = keyof typeof FAIXAS_DAS_CONFIGURACOES

/** As configurações com faixa, sempre na mesma ordem. */
export const CHAVES_COM_FAIXA = Object.freeze(Object.keys(FAIXAS_DAS_CONFIGURACOES) as ChaveComFaixa[])

/**
 * Uma linha da tabela fora das configurações acima, porque o valor é um objeto: as frases prontas do comentário no
 * fim da pesquisa, as mesmas em todos os setores. O módulo de perguntas grava; sem a linha, não há sugestões.
 */
export const CHAVE_DAS_SUGESTOES_DO_COMENTARIO = 'sugestoes_do_comentario'
