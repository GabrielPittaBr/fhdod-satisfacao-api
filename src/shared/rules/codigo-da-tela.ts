// Regras do código que ativa uma tela de TV (ticket 37): o painel gera 6 números, a TV os digita e recebe um token
// novo. O código é curto para ser passado de boca, e por isso vale pouco tempo, uma vez só e com limite de erros.

/** Algarismos do código, com os zeros da esquerda: de 000000 a 999999. */
export const ALGARISMOS_DO_CODIGO_DA_TELA = 6

/** Quanto tempo o código vale, contado da geração. */
export const MINUTOS_DO_CODIGO_DA_TELA = 60
export const VALIDADE_DO_CODIGO_DA_TELA_MS = MINUTOS_DO_CODIGO_DA_TELA * 60 * 1000

/** Códigos errados aceitos por IP na janela; o seguinte recebe 429. A ativação que dá certo não conta. */
export const FALHAS_DA_ATIVACAO = 10
export const MINUTOS_DO_LIMITE_DA_ATIVACAO = 15

/** A mensagem do 429 da ativação, para quem está na frente da TV, com o controle remoto na mão. */
export const MENSAGEM_LIMITE_DA_ATIVACAO = `Muitos códigos errados. Espere ${MINUTOS_DO_LIMITE_DA_ATIVACAO} minutos e digite o código de novo.`

/**
 * Sorteios de um código para a mesma tela antes de desistir com 500. Repetir o código de outra tela que ainda vale
 * é raro (as telas são poucas e há 1 milhão de códigos): o segundo sorteio já resolve.
 */
export const SORTEIOS_DO_CODIGO_DA_TELA = 5
