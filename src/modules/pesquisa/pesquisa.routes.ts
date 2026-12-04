import { Router } from 'express'
import { env } from '../../config/env'
import { criarLimiteDeEnvios } from '../../middlewares/rate-limit'
import { validate } from '../../middlewares/validate'
import { pesquisaController } from './pesquisa.controller'
import {
  abrirPesquisa,
  apagarRespostaDaPergunta,
  complementarResposta,
  enviarResposta,
  enviarRespostasGerais,
  gravarNota,
  gravarRespostaDaPergunta,
  MAXIMO_DE_SETORES_NO_ENVIO,
} from './pesquisa.schemas'

/**
 * Rotas públicas da pesquisa do paciente, sem login. É uma função, como as do login, porque o limite de
 * envios guarda um contador: cada app criado ganha o seu, e os testes não dividem envios entre si.
 */
export function criarPesquisaRoutes(): Router {
  const router = Router()
  // Um contador só para as duas criações: a pesquisa geral não abre uma cota a mais para o mesmo IP. Ela conta
  // uma vez, pela chave da pesquisa geral, mesmo criando a avaliação de cada setor numa chamada: a primeira
  // chamada com a chave conta, e as seguintes passam, até uma por setor e mais o envio da nota.
  const limiteDeEnvios = criarLimiteDeEnvios(env.RATE_LIMIT_ALLOWLIST, {
    chamadasDaPesquisaGeral: MAXIMO_DE_SETORES_NO_ENVIO + 1,
  })

  router.get('/publico/pesquisa', pesquisaController.abrirGeral)
  router.get('/publico/setores/:slug/pesquisa', validate(abrirPesquisa), pesquisaController.abrir)
  router.post(
    '/publico/setores/:slug/respostas',
    limiteDeEnvios,
    validate(enviarResposta),
    pesquisaController.enviar,
  )
  router.post(
    '/publico/respostas',
    limiteDeEnvios,
    validate(enviarRespostasGerais),
    pesquisaController.enviarGeral,
  )
  // Sem limite por IP: só passa quem tem o token da avaliação, que nasceu numa criação, já contada no limite.
  router.put(
    '/publico/respostas/:id/itens/:perguntaId',
    validate(gravarRespostaDaPergunta),
    pesquisaController.gravarResposta,
  )
  router.delete(
    '/publico/respostas/:id/itens/:perguntaId',
    validate(apagarRespostaDaPergunta),
    pesquisaController.apagarResposta,
  )
  router.put('/publico/respostas/:id/nps', validate(gravarNota), pesquisaController.concluir)
  // O complemento usa o token uma vez só.
  router.post(
    '/publico/respostas/:id/complemento',
    validate(complementarResposta),
    pesquisaController.complementar,
  )

  return router
}
