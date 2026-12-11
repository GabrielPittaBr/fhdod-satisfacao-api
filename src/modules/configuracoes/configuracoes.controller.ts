import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder } from '../../shared/http/respond'
import { mudarConfiguracoes } from './configuracoes.schemas'
import { configuracoesService } from './configuracoes.service'

export const configuracoesController = {
  async ler(_req: Request, res: Response) {
    responder(res, await configuracoesService.ler())
  },

  async limitesDeNota(_req: Request, res: Response) {
    responder(res, await configuracoesService.limitesDeNota())
  },

  async mudar(req: Request, res: Response) {
    const { body } = validados(req, mudarConfiguracoes)
    responder(res, await configuracoesService.mudar(usuarioLogado(req), body, ipDaRequisicao(req)))
  },
}
