import { describe, expect, it } from 'vitest'
import {
  DesfechoDoRetorno as DesfechoDoBanco,
  EventoDoRetorno as EventoDoBanco,
  ResultadoDaLigacao as ResultadoDoBanco,
  StatusRetorno as StatusRetornoDoBanco,
} from '../../generated/prisma/enums'
import {
  DESFECHOS_DO_RETORNO,
  EVENTOS_DO_RETORNO,
  RESULTADOS_DA_LIGACAO,
  STATUS_DE_RETORNO,
} from './status-de-retorno'

describe('códigos do atendimento dos pedidos de retorno', () => {
  it.each([
    ['status_retorno', STATUS_DE_RETORNO, StatusRetornoDoBanco],
    ['evento_retorno', EVENTOS_DO_RETORNO, EventoDoBanco],
    ['resultado_ligacao', RESULTADOS_DA_LIGACAO, ResultadoDoBanco],
    ['desfecho_retorno', DESFECHOS_DO_RETORNO, DesfechoDoBanco],
  ])('são os mesmos do tipo %s do banco', (_tipo, lista, doBanco) => {
    expect([...lista].sort()).toEqual(Object.values(doBanco).sort())
  })
})
