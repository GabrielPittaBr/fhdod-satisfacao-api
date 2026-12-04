import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { setorScope } from '../../middlewares/setor-scope'
import { validate } from '../../middlewares/validate'
import { auditoriaController } from './auditoria.controller'
import { listarAuditoria } from './auditoria.schemas'

/**
 * O registro de ações, só para leitura: nenhuma rota edita ou apaga uma linha. Exige `auditoria:ver` (o Super
 * Admin e o Gestor). O `setorScope` barra o `?setorId=` de um setor que não é do Gestor; sem ele, a consulta traz
 * só as ações que ele pode ver.
 */
const router = Router()

router.get(
  '/auditoria',
  authenticate,
  authorize('auditoria:ver'),
  setorScope('setorId', 'query'),
  validate(listarAuditoria),
  auditoriaController.listar,
)
router.get('/auditoria/pessoas', authenticate, authorize('auditoria:ver'), auditoriaController.pessoas)

export default router
