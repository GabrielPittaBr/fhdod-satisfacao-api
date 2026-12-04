import { Router } from 'express'
import { authenticateComSenhaProvisoria } from '../../middlewares/authenticate'
import { criarLimiteDaDemonstracao, criarLimiteDeLogin } from '../../middlewares/rate-limit'
import { validate } from '../../middlewares/validate'
import { authController } from './auth.controller'
import { entrarNaDemonstracao, login, trocarSenha } from './auth.schemas'

/**
 * Rotas de /api/v1/auth. É uma função, e não um roteador pronto, porque o limite de tentativas do login
 * guarda um contador: cada app criado ganha o seu, e os testes não dividem tentativas entre si.
 *
 * O refresh e o logout não usam o `authenticate`: o refresh identifica a pessoa pelo cookie, e o logout
 * aceita o token de acesso ou o cookie, para funcionar mesmo depois que o token de acesso venceu.
 *
 * As rotas da entrada de demonstração existem sempre, para o contrato ser um só, e respondem 404 enquanto o
 * DEMO_LOGIN_ENABLED não a liga.
 */
export function criarAuthRoutes(): Router {
  const router = Router()

  router.post('/auth/login', criarLimiteDeLogin(), validate(login), authController.entrar)
  router.get('/auth/demonstracao', authController.contasDeDemonstracao)
  router.post(
    '/auth/demonstracao',
    criarLimiteDaDemonstracao(),
    validate(entrarNaDemonstracao),
    authController.entrarNaDemonstracao,
  )
  router.post('/auth/refresh', authController.renovar)
  router.post('/auth/logout', authController.sair)
  router.get('/auth/me', authenticateComSenhaProvisoria, authController.sessao)
  router.patch(
    '/auth/senha',
    authenticateComSenhaProvisoria,
    validate(trocarSenha),
    authController.trocarSenha,
  )

  return router
}
