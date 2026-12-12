import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { criarLimiteDaAtivacao } from '../../middlewares/rate-limit'
import { tvToken } from '../../middlewares/tv-token'
import { validate } from '../../middlewares/validate'
import { tvWallController } from './tv-wall.controller'
import { alterarStatusDaTela, ativarTela, criarTela, excluirTela, gerarCodigoDaTela } from './tv-wall.schemas'

/**
 * Rotas da TV Wall. As telas são do Super Admin (`tvwall:gerenciar`), que enxerga todos os setores, e por isso
 * não passam pelo `setorScope`. Os indicadores são da TV, que não tem login: o `tvToken` confere o token do link
 * no lugar do `authenticate`. É uma função, e não um roteador pronto, porque o limite da ativação por código
 * guarda um contador: cada app criado ganha o seu.
 */
export function criarTvWallRoutes(): Router {
  const router = Router()

  router.get('/tv-telas', authenticate, authorize('tvwall:gerenciar'), tvWallController.listar)
  router.post(
    '/tv-telas',
    authenticate,
    authorize('tvwall:gerenciar'),
    validate(criarTela),
    tvWallController.criar,
  )
  router.patch(
    '/tv-telas/:id/status',
    authenticate,
    authorize('tvwall:gerenciar'),
    validate(alterarStatusDaTela),
    tvWallController.alterarStatus,
  )
  router.post(
    '/tv-telas/:id/codigo',
    authenticate,
    authorize('tvwall:gerenciar'),
    validate(gerarCodigoDaTela),
    tvWallController.gerarCodigo,
  )
  router.delete(
    '/tv-telas/:id',
    authenticate,
    authorize('tvwall:gerenciar'),
    validate(excluirTela),
    tvWallController.excluir,
  )
  // Pública: a TV digita o código e recebe o token. O limite por IP vem antes da validação, para o código fora do
  // formato também contar como falha.
  router.post('/tv/ativacao', criarLimiteDaAtivacao(), validate(ativarTela), tvWallController.ativar)
  // Sem limite por IP, como o complemento da pesquisa: só passa quem tem o token de uma tela ativa, que é
  // aleatório (32 bytes) e não se adivinha. A TV consulta a cada 30 s.
  router.get('/tv/indicadores', tvToken, tvWallController.indicadores)

  return router
}
