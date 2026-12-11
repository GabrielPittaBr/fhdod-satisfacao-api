import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { validate } from '../../middlewares/validate'
import { configuracoesController } from './configuracoes.controller'
import { mudarConfiguracoes } from './configuracoes.schemas'

/**
 * Rotas de /api/v1/configuracoes. As duas exigem `configuracoes:gerenciar`, só do Super Admin: valem para o hospital
 * inteiro, sem escopo de setor. A pesquisa pública não passa por aqui: recebe os tempos do totem na abertura.
 */
const router = Router()

router.get('/configuracoes', authenticate, authorize('configuracoes:gerenciar'), configuracoesController.ler)
router.patch(
  '/configuracoes',
  authenticate,
  authorize('configuracoes:gerenciar'),
  validate(mudarConfiguracoes),
  configuracoesController.mudar,
)

export default router
