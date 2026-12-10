import { Router } from 'express'
import { authenticate } from '../../middlewares/authenticate'
import { authorize } from '../../middlewares/authorize'
import { setorScope } from '../../middlewares/setor-scope'
import { validate } from '../../middlewares/validate'
import { contatosController } from './contatos.controller'
import {
  assumirPedido,
  buscarContato,
  devolverPedido,
  encerrarPedido,
  listarContatos,
  registrarLigacao,
  revelarTelefone,
} from './contatos.schemas'

/**
 * Os pedidos de retorno e o atendimento deles. Ler exige `contatos:ver`, e agir, `contatos:gerenciar`: as duas, só
 * do Super Admin e da Ouvidoria. O escopo de setor vale mesmo assim: na lista, o `setorScope` e a consulta; nas
 * rotas pelo ID, o service, que confere também quem é o responsável pelo pedido.
 */
const router = Router()

router.get(
  '/contatos',
  authenticate,
  authorize('contatos:ver'),
  setorScope('setorId', 'query'),
  validate(listarContatos),
  contatosController.listar,
)
router.get(
  '/contatos/:id',
  authenticate,
  authorize('contatos:ver'),
  validate(buscarContato),
  contatosController.buscar,
)
router.post(
  '/contatos/:id/assumir',
  authenticate,
  authorize('contatos:gerenciar'),
  validate(assumirPedido),
  contatosController.assumir,
)
router.post(
  '/contatos/:id/ligacoes',
  authenticate,
  authorize('contatos:gerenciar'),
  validate(registrarLigacao),
  contatosController.registrarLigacao,
)
router.post(
  '/contatos/:id/devolver',
  authenticate,
  authorize('contatos:gerenciar'),
  validate(devolverPedido),
  contatosController.devolver,
)
router.post(
  '/contatos/:id/encerrar',
  authenticate,
  authorize('contatos:gerenciar'),
  validate(encerrarPedido),
  contatosController.encerrar,
)
router.post(
  '/contatos/:id/revelar-telefone',
  authenticate,
  authorize('contatos:ver'),
  validate(revelarTelefone),
  contatosController.revelarTelefone,
)

export default router
