import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder } from '../../shared/http/respond'
import { criarCategoria, editarCategoria } from './categorias.schemas'
import { categoriasService } from './categorias.service'

export const categoriasController = {
  async listar(_req: Request, res: Response) {
    responder(res, await categoriasService.listar())
  },

  async criar(req: Request, res: Response) {
    const { body } = validados(req, criarCategoria)
    responder(res, await categoriasService.criar(usuarioLogado(req), body.nome, ipDaRequisicao(req)), 201)
  },

  async editar(req: Request, res: Response) {
    const { params, body } = validados(req, editarCategoria)
    responder(res, await categoriasService.editar(usuarioLogado(req), params.id, body, ipDaRequisicao(req)))
  },
}
