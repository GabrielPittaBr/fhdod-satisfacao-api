import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { setorScope } from '../../middlewares/setor-scope'
import { validate } from '../../middlewares/validate'
import { perguntasController } from './perguntas.controller'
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

/**
 * Rotas das perguntas de cada setor, das perguntas gerais (de todos os setores) e das sugestões do comentário no
 * fim da pesquisa, que também valem para todos. Todas exigem `perguntas:gerenciar` (Super Admin e Gestor) e o
 * escopo do setor: nas rotas com `:setorId`, o `setorScope` barra o setor que não é da pessoa; nas rotas pelo ID
 * da pergunta e nas do que vale para todos os setores, quem confere é o service, com o `podeAcessarSetor`: o
 * Gestor lê as gerais e as sugestões do comentário, mas não as muda.
 */
const router = Router()

router.get(
  '/setores/:setorId/perguntas',
  authenticate,
  authorize('perguntas:gerenciar'),
  setorScope('setorId'),
  validate(listarPerguntas),
  perguntasController.listar,
)
router.post(
  '/setores/:setorId/perguntas',
  authenticate,
  authorize('perguntas:gerenciar'),
  setorScope('setorId'),
  validate(criarPergunta),
  perguntasController.criar,
)
router.put(
  '/setores/:setorId/perguntas/ordem',
  authenticate,
  authorize('perguntas:gerenciar'),
  setorScope('setorId'),
  validate(ordenarPerguntas),
  perguntasController.ordenar,
)
router.get(
  '/perguntas-gerais',
  authenticate,
  authorize('perguntas:gerenciar'),
  perguntasController.listarGerais,
)
router.post(
  '/perguntas-gerais',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(criarPerguntaGeral),
  perguntasController.criarGeral,
)
router.put(
  '/perguntas-gerais/ordem',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(ordenarPerguntasGerais),
  perguntasController.ordenarGerais,
)
router.get(
  '/sugestoes-do-comentario',
  authenticate,
  authorize('perguntas:gerenciar'),
  perguntasController.lerSugestoesDoComentario,
)
router.put(
  '/sugestoes-do-comentario',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(trocarSugestoesDoComentario),
  perguntasController.trocarSugestoesDoComentario,
)
router.get(
  '/pergunta-nps',
  authenticate,
  authorize('perguntas:gerenciar'),
  perguntasController.lerPerguntaNps,
)
router.put(
  '/pergunta-nps',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(trocarPerguntaNps),
  perguntasController.trocarPerguntaNps,
)
router.patch(
  '/perguntas/:id',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(editarPergunta),
  perguntasController.editar,
)
router.patch(
  '/perguntas/:id/status',
  authenticate,
  authorize('perguntas:gerenciar'),
  validate(alterarStatusDaPergunta),
  perguntasController.alterarStatus,
)

export default router
