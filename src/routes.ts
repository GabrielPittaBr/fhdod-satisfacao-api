import { Router } from 'express'
import auditoriaRoutes from './modules/auditoria/auditoria.routes'
import { criarAuthRoutes } from './modules/auth/auth.routes'
import categoriasRoutes from './modules/categorias/categorias.routes'
import configuracoesRoutes from './modules/configuracoes/configuracoes.routes'
import contatosRoutes from './modules/contatos/contatos.routes'
import dashboardRoutes from './modules/dashboard/dashboard.routes'
import escalasRoutes from './modules/escalas/escalas.routes'
import exportacaoRoutes from './modules/exportacao/exportacao.routes'
import perguntasRoutes from './modules/perguntas/perguntas.routes'
import { criarPesquisaRoutes } from './modules/pesquisa/pesquisa.routes'
import respostasRoutes from './modules/respostas/respostas.routes'
import setoresRoutes from './modules/setores/setores.routes'
import turnosRoutes from './modules/turnos/turnos.routes'
import { criarTvWallRoutes } from './modules/tv-wall/tv-wall.routes'
import usuariosRoutes from './modules/usuarios/usuarios.routes'

/**
 * Rotas da API em /api/v1. Cada módulo registra aqui o seu roteador e a documentação dele no MODULOS do
 * src/config/openapi.ts ("Como documentar uma rota", no AGENTS.md). É uma função porque o login, a pesquisa
 * pública e a ativação da TV têm limites com contador próprio: cada app criado (um na API, vários nos testes) ganha os seus.
 */
export function criarRotas(): Router {
  const routes = Router()
  routes.use(criarAuthRoutes())
  routes.use(criarPesquisaRoutes())
  routes.use(setoresRoutes)
  routes.use(categoriasRoutes)
  routes.use(turnosRoutes)
  routes.use(perguntasRoutes)
  routes.use(usuariosRoutes)
  routes.use(respostasRoutes)
  routes.use(contatosRoutes)
  routes.use(dashboardRoutes)
  routes.use(exportacaoRoutes)
  routes.use(criarTvWallRoutes())
  routes.use(configuracoesRoutes)
  routes.use(auditoriaRoutes)
  routes.use(escalasRoutes)
  return routes
}
