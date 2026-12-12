import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder, responderLista } from '../../shared/http/respond'
import {
  assumirPedido,
  buscarContato,
  devolverPedido,
  encerrarPedido,
  listarContatos,
  registrarLigacao,
  revelarTelefone,
} from './contatos.schemas'
import { contatosService } from './contatos.service'

export const contatosController = {
  async listar(req: Request, res: Response) {
    const { query } = validados(req, listarContatos)
    const { pedidos, meta } = await contatosService.listar(usuarioLogado(req), query)
    responderLista(res, pedidos, meta)
  },

  async buscar(req: Request, res: Response) {
    const { params } = validados(req, buscarContato)
    responder(res, await contatosService.buscar(usuarioLogado(req), params.id))
  },

  async assumir(req: Request, res: Response) {
    const { params } = validados(req, assumirPedido)
    responder(res, await contatosService.assumir(usuarioLogado(req), params.id, ipDaRequisicao(req)))
  },

  async registrarLigacao(req: Request, res: Response) {
    const { params, body } = validados(req, registrarLigacao)
    responder(
      res,
      await contatosService.registrarLigacao(usuarioLogado(req), params.id, body, ipDaRequisicao(req)),
    )
  },

  async devolver(req: Request, res: Response) {
    const { params, body } = validados(req, devolverPedido)
    responder(res, await contatosService.devolver(usuarioLogado(req), params.id, body, ipDaRequisicao(req)))
  },

  async encerrar(req: Request, res: Response) {
    const { params, body } = validados(req, encerrarPedido)
    responder(res, await contatosService.encerrar(usuarioLogado(req), params.id, body, ipDaRequisicao(req)))
  },

  async revelarTelefone(req: Request, res: Response) {
    const { params } = validados(req, revelarTelefone)
    const telefone = await contatosService.revelarTelefone(usuarioLogado(req), params.id, ipDaRequisicao(req))
    // O número completo não fica em cache do navegador nem de nenhum intermediário.
    res.set('Cache-Control', 'no-store')
    responder(res, telefone)
  },
}
