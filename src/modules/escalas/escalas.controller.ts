import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { enviarArquivo } from '../../shared/http/download'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder, responderLista } from '../../shared/http/respond'
import { TIPO_XLSX } from '../exportacao/exportacao.schemas'
import { gerarModelo, NOME_DO_MODELO } from './escalas.modelo'
import { confirmarEscala, importarEscala, listarEscalas } from './escalas.schemas'
import { escalasService } from './escalas.service'

export const escalasController = {
  async listar(req: Request, res: Response) {
    const { query } = validados(req, listarEscalas)
    const { escalas, meta } = await escalasService.listar(usuarioLogado(req), query)
    responderLista(res, escalas, meta)
  },

  async modelo(_req: Request, res: Response) {
    await enviarArquivo(res, {
      nome: NOME_DO_MODELO,
      tipo: TIPO_XLSX,
      async escrever(saida) {
        saida.destino.end(await gerarModelo())
      },
    })
  },

  async importar(req: Request, res: Response) {
    const { query } = validados(req, importarEscala)
    const body: unknown = req.body
    responder(
      res,
      await escalasService.importar(usuarioLogado(req), body, query.arquivo, ipDaRequisicao(req)),
      201,
    )
  },

  async confirmar(req: Request, res: Response) {
    const { params, body } = validados(req, confirmarEscala)
    responder(res, await escalasService.confirmar(usuarioLogado(req), params.id, body, ipDaRequisicao(req)))
  },
}
