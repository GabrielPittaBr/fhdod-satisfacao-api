import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { validados } from '../../middlewares/validate'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder, responderSemConteudo } from '../../shared/http/respond'
import {
  alterarStatusDaPergunta,
  criarPergunta,
  criarPerguntaGeral,
  editarPergunta,
  listarPerguntas,
  ordenarPerguntas,
  ordenarPerguntasGerais,
  trocarPerguntaNps,
  trocarSugestoesDoComentario,
} from './perguntas.schemas'
import { perguntasService } from './perguntas.service'

export const perguntasController = {
  async listar(req: Request, res: Response) {
    const { params } = validados(req, listarPerguntas)
    responder(res, await perguntasService.listar(params.setorId))
  },

  async criar(req: Request, res: Response) {
    const { params, body } = validados(req, criarPergunta)
    const pergunta = await perguntasService.criar(
      usuarioLogado(req),
      params.setorId,
      body,
      ipDaRequisicao(req),
    )
    responder(res, pergunta, 201)
  },

  async listarGerais(_req: Request, res: Response) {
    responder(res, await perguntasService.listar(null))
  },

  async criarGeral(req: Request, res: Response) {
    const { body } = validados(req, criarPerguntaGeral)
    responder(res, await perguntasService.criar(usuarioLogado(req), null, body, ipDaRequisicao(req)), 201)
  },

  async ordenarGerais(req: Request, res: Response) {
    const { body } = validados(req, ordenarPerguntasGerais)
    await perguntasService.ordenar(usuarioLogado(req), null, body.ids, ipDaRequisicao(req))
    responderSemConteudo(res)
  },

  async editar(req: Request, res: Response) {
    const { params, body } = validados(req, editarPergunta)
    responder(res, await perguntasService.editar(usuarioLogado(req), params.id, body, ipDaRequisicao(req)))
  },

  async ordenar(req: Request, res: Response) {
    const { params, body } = validados(req, ordenarPerguntas)
    await perguntasService.ordenar(usuarioLogado(req), params.setorId, body.ids, ipDaRequisicao(req))
    responderSemConteudo(res)
  },

  async lerSugestoesDoComentario(_req: Request, res: Response) {
    responder(res, await perguntasService.lerSugestoesDoComentario())
  },

  async trocarSugestoesDoComentario(req: Request, res: Response) {
    const { body } = validados(req, trocarSugestoesDoComentario)
    responder(
      res,
      await perguntasService.trocarSugestoesDoComentario(usuarioLogado(req), body, ipDaRequisicao(req)),
    )
  },

  async lerPerguntaNps(_req: Request, res: Response) {
    responder(res, await perguntasService.lerPerguntaNps())
  },

  async trocarPerguntaNps(req: Request, res: Response) {
    const { body } = validados(req, trocarPerguntaNps)
    responder(res, await perguntasService.trocarPerguntaNps(usuarioLogado(req), body, ipDaRequisicao(req)))
  },

  async alterarStatus(req: Request, res: Response) {
    const { params, body } = validados(req, alterarStatusDaPergunta)
    await perguntasService.alterarStatus(usuarioLogado(req), params.id, body.ativa, ipDaRequisicao(req))
    responderSemConteudo(res)
  },
}
