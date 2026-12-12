import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { validate } from '../../middlewares/validate'
import { configuracoesController } from './configuracoes.controller'
import { mudarConfiguracoes } from './configuracoes.schemas'

/**
 * Rotas de /api/v1/configuracoes. Ler e mudar tudo exige `configuracoes:gerenciar`, só do Super Admin: valem para o
 * hospital inteiro, sem escopo de setor. Os limites de nota, só para leitura, saem para os quatro perfis. A pesquisa
 * pública não passa por aqui: recebe o que usa na abertura.
 */
const router = Router()

router.get('/configuracoes', authenticate, authorize('configuracoes:gerenciar'), configuracoesController.ler)
router.get(
  '/configuracoes/limites-de-nota',
  authenticate,
  authorize('dashboard:ver'),
  configuracoesController.limitesDeNota,
)
router.patch(
  '/configuracoes',
  authenticate,
  authorize('configuracoes:gerenciar'),
  validate(mudarConfiguracoes),
  configuracoesController.mudar,
)

export default router
