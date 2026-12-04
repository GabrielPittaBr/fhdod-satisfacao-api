import express, { Router, type RequestHandler } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { validate } from '../../middlewares/validate'
import { escalasController } from './escalas.controller'
import { erroDoArquivo, MENSAGENS_DA_LEITURA, TAMANHO_MAXIMO_DO_ARQUIVO } from './escalas.leitura'
import { confirmarEscala, importarEscala, listarEscalas, TIPOS_DO_ARQUIVO } from './escalas.schemas'

/**
 * Rotas de /api/v1/escalas (docs/escalas.md). Exigem `escalas:gerenciar`: o Super Admin e o Gestor, que importa só
 * as linhas dos seus setores. O envio da planilha chega como o próprio arquivo no corpo, lido na memória pelo
 * `express.raw`, com o limite de tamanho da importação.
 */
const router = Router()

const lerCorpo = express.raw({ type: [...TIPOS_DO_ARQUIVO], limit: TAMANHO_MAXIMO_DO_ARQUIVO })

/** O arquivo no corpo, lido na memória; o grande demais dá o 400 no campo `arquivo`, como os outros. */
const lerArquivo: RequestHandler = (req, res, next) => {
  lerCorpo(req, res, (erro?: unknown) => {
    const { type } = (erro ?? {}) as { type?: unknown }
    next(type === 'entity.too.large' ? erroDoArquivo(MENSAGENS_DA_LEITURA.arquivoGrande) : erro)
  })
}

router.get(
  '/escalas',
  authenticate,
  authorize('escalas:gerenciar'),
  validate(listarEscalas),
  escalasController.listar,
)
router.get('/escalas/modelo.xlsx', authenticate, authorize('escalas:gerenciar'), escalasController.modelo)
router.post(
  '/escalas/importar',
  authenticate,
  authorize('escalas:gerenciar'),
  lerArquivo,
  validate(importarEscala),
  escalasController.importar,
)
router.post(
  '/escalas/:id/confirmar',
  authenticate,
  authorize('escalas:gerenciar'),
  validate(confirmarEscala),
  escalasController.confirmar,
)

export default router
