import type { Request, Response } from 'express'
import { usuarioLogado } from '../../middlewares/authenticate'
import { telaAutenticada } from '../../middlewares/tv-token'
import { validados } from '../../middlewares/validate'
import { ipDaRequisicao } from '../../shared/http/ip'
import { responder, responderSemConteudo } from '../../shared/http/respond'
import { alterarStatusDaTela, ativarTela, criarTela, excluirTela, gerarCodigoDaTela } from './tv-wall.schemas'
import { tvWallService } from './tv-wall.service'

export const tvWallController = {
  async listar(_req: Request, res: Response) {
    responder(res, await tvWallService.listar())
  },

  async criar(req: Request, res: Response) {
    const { body } = validados(req, criarTela)
    const criada = await tvWallService.criar(usuarioLogado(req), body, ipDaRequisicao(req))
    // O token e o código da tela só aparecem nesta resposta, que não fica em cache.
    res.set('Cache-Control', 'no-store')
    responder(res, criada, 201)
  },

  async alterarStatus(req: Request, res: Response) {
    const { params, body } = validados(req, alterarStatusDaTela)
    await tvWallService.alterarStatus(usuarioLogado(req), params.id, body.ativa, ipDaRequisicao(req))
    responderSemConteudo(res)
  },

  async excluir(req: Request, res: Response) {
    const { params } = validados(req, excluirTela)
    await tvWallService.excluir(usuarioLogado(req), params.id, ipDaRequisicao(req))
    responderSemConteudo(res)
  },

  async gerarCodigo(req: Request, res: Response) {
    const { params } = validados(req, gerarCodigoDaTela)
    const gerado = await tvWallService.gerarCodigo(usuarioLogado(req), params.id, ipDaRequisicao(req))
    // O código só aparece nesta resposta.
    res.set('Cache-Control', 'no-store')
    responder(res, gerado)
  },

  async ativar(req: Request, res: Response) {
    const { body } = validados(req, ativarTela)
    const { ativada, telaId } = await tvWallService.ativar(body.codigoDeAcesso)
    // A TV não tem login, e a ativação não entra na auditoria: fica no log, com a tela e sem o código nem o token.
    req.log.info({ telaId }, 'tela de TV ativada por código')
    res.set('Cache-Control', 'no-store')
    responder(res, ativada)
  },

  async indicadores(req: Request, res: Response) {
    responder(res, await tvWallService.indicadores(telaAutenticada(req)))
  },
}
