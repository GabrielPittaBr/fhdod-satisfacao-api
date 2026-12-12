import type {
  DesfechoDoRetorno as DesfechoDoBanco,
  EventoDoRetorno as EventoDoBanco,
  ResultadoDaLigacao as ResultadoDoBanco,
  StatusRetorno as StatusRetornoDoBanco,
} from '../../generated/prisma/enums'

// Os códigos do atendimento de um pedido de retorno (ticket 32), os mesmos dos tipos do banco. As listas ficam
// aqui, e não só no cliente do Prisma, porque os schemas e a documentação não importam o Prisma.

/**
 * Status de um pedido de retorno, do tipo `status_retorno` do banco. O pedido nasce `NOVO`, na fila; quem vai
 * ligar o assume, e ele fica `EM_ATENDIMENTO`. Devolvido para a fila, volta a `NOVO`, se ninguém ligou, ou vai a
 * `PENDENTE`, se já teve ligação. `RESOLVIDO` é o encerrado, que fica só para consulta.
 */
export const STATUS_DE_RETORNO = [
  'NOVO',
  'PENDENTE',
  'EM_ATENDIMENTO',
  'RESOLVIDO',
] as const satisfies readonly StatusRetornoDoBanco[]

export type StatusRetorno = (typeof STATUS_DE_RETORNO)[number]

/** O que aconteceu num pedido: o evento de cada linha do histórico (`evento_retorno`). */
export const EVENTOS_DO_RETORNO = [
  'ASSUMIU',
  'LIGACAO',
  'DEVOLVEU',
  'ENCERROU',
] as const satisfies readonly EventoDoBanco[]

export type EventoDoRetorno = (typeof EVENTOS_DO_RETORNO)[number]

/** Como terminou uma tentativa de ligação (`resultado_ligacao`). */
export const RESULTADOS_DA_LIGACAO = [
  'ATENDEU',
  'NAO_ATENDEU',
  'CAIXA_POSTAL',
  'NUMERO_ERRADO',
] as const satisfies readonly ResultadoDoBanco[]

export type ResultadoDaLigacao = (typeof RESULTADOS_DA_LIGACAO)[number]

/** Como terminou um pedido encerrado (`desfecho_retorno`). */
export const DESFECHOS_DO_RETORNO = [
  'CONTATO_FEITO',
  'SEM_CONTATO',
  'NUMERO_ERRADO',
] as const satisfies readonly DesfechoDoBanco[]

export type DesfechoDoRetorno = (typeof DESFECHOS_DO_RETORNO)[number]

/** O tamanho máximo, em caracteres, do texto de uma ligação, de uma devolução ou do encerramento. */
export const TEXTO_DO_RETORNO_MAXIMO = 2_000
