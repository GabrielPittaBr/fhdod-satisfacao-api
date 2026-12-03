import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { responder, responderLista } from '../../shared/http/respond'
import { listarAuditoria } from './auditoria.schemas'
import { auditoriaService } from './auditoria.service'

export const auditoriaController = {
  async listar(req: Request, res: Response) {
    const { query } = validados(req, listarAuditoria)
    const { acoes, meta } = await auditoriaService.listar(usuarioLogado(req), query)
    responderLista(res, acoes, meta)
  },

  async pessoas(req: Request, res: Response) {
    responder(res, await auditoriaService.pessoas(usuarioLogado(req)))
  },
}
