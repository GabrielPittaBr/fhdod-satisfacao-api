import type { Express } from 'express'
import request from 'supertest'
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest'
import { USUARIOS_DE_DEMONSTRACAO } from '../../prisma/seeds/demonstracao/dados'
import { createApp } from '../../src/app'
import { env } from '../../src/config/env'
import { prisma } from '../../src/database/prisma'
import {
  CONTAS_DE_DEMONSTRACAO,
  MENSAGEM_CONTA_DE_DEMONSTRACAO,
  MENSAGEM_DEMONSTRACAO_DESLIGADA,
  MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO,
} from '../../src/shared/constants/demonstracao'
import { PERFIS, type Perfil } from '../../src/shared/constants/perfis'
import { criarSetor } from '../factories/setores'
import { criarUsuario, SENHA_DE_TESTE } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer, cookie, cookieDoRefresh, entrar } from '../helpers/sessao'

const COOKIE_PROTEGIDO = { httponly: true, secure: true, samesite: 'Strict', path: '/api/v1/auth' }
const IP = '203.0.113.30'

let app: Express

beforeEach(async () => {
  await limparBanco()
  env.DEMO_LOGIN_ENABLED = true
  app = createApp()
})

afterEach(() => {
  env.DEMO_LOGIN_ENABLED = false
})

afterAll(async () => {
  await prisma.$disconnect()
})

/** As quatro contas da entrada de demonstração, com os e-mails de verdade; o Gestor tem dois setores. */
async function criarContasDeDemonstracao() {
  const internacao = await criarSetor({ nome: 'Internação' })
  const prontoAtendimento = await criarSetor({ nome: 'Pronto Atendimento' })
  const raioX = await criarSetor({ nome: 'Raio-X' })
  const setores: Record<Perfil, number[]> = {
    SUPER_ADMIN: [],
    GESTOR: [prontoAtendimento.id, internacao.id],
    OUVIDORIA: [],
    VISUALIZADOR: [raioX.id],
  }
  const contas = {} as Record<Perfil, Awaited<ReturnType<typeof criarUsuario>>>
  for (const perfil of PERFIS) {
    contas[perfil] = await criarUsuario({
      nome: `Conta ${perfil}`,
      email: CONTAS_DE_DEMONSTRACAO[perfil],
      perfil,
      setorIds: setores[perfil],
    })
  }
  return { contas, setores: { internacao, prontoAtendimento, raioX } }
}

function entrarNaDemonstracao(perfil: unknown, ip = IP) {
  return request(app).post('/api/v1/auth/demonstracao').set('X-Forwarded-For', ip).send({ perfil })
}

async function sessaoDaDemonstracao(perfil: Perfil) {
  const resposta = await entrarNaDemonstracao(perfil)
  const refresh = cookieDoRefresh(resposta)?.valor
  if (resposta.status !== 200 || !refresh)
    throw new Error(`A entrada como ${perfil} falhou: ${resposta.status}`)
  return { tokenAcesso: (resposta.body as { data: { tokenAcesso: string } }).data.tokenAcesso, refresh }
}

function renovar(refresh: string) {
  return request(app).post('/api/v1/auth/refresh').set('Cookie', cookie(refresh))
}

describe('contas da entrada de demonstração', () => {
  it('são contas do seed de demonstração, com o mesmo perfil e sem a senha provisória', () => {
    for (const perfil of PERFIS) {
      const doSeed = USUARIOS_DE_DEMONSTRACAO.find(({ email }) => email === CONTAS_DE_DEMONSTRACAO[perfil])
      expect(doSeed, `a conta ${CONTAS_DE_DEMONSTRACAO[perfil]} não está no seed`).toBeDefined()
      expect(doSeed).toMatchObject({ perfil, trocarSenha: false })
    }
  })
})

describe('com a entrada de demonstração desligada', () => {
  beforeEach(() => {
    env.DEMO_LOGIN_ENABLED = false
  })

  it('as duas rotas respondem 404, mesmo com as contas no banco', async () => {
    await criarContasDeDemonstracao()

    const lista = await request(app).get('/api/v1/auth/demonstracao')
    const entrada = await entrarNaDemonstracao('SUPER_ADMIN')

    for (const resposta of [lista, entrada]) {
      expect(resposta.status).toBe(404)
      expect(resposta.body.erro).toMatchObject({
        codigo: 'NAO_ENCONTRADO',
        mensagem: MENSAGEM_DEMONSTRACAO_DESLIGADA,
      })
      expect(cookieDoRefresh(resposta)).toBeUndefined()
    }
    expect(await prisma.refreshToken.count()).toBe(0)
  })

  it('as contas de demonstração mudam e saem como as outras', async () => {
    const { contas } = await criarContasDeDemonstracao()
    const admin = await criarUsuario({ perfil: 'SUPER_ADMIN' })
    const { tokenAcesso } = await entrar(app, admin.email)
    const gestor = await entrar(app, contas.GESTOR.email)
    const outraSessao = await entrar(app, contas.GESTOR.email)

    const edicao = await request(app)
      .patch(`/api/v1/usuarios/${contas.GESTOR.id}`)
      .set('Authorization', bearer(tokenAcesso))
      .send({ nome: 'Outro Nome' })
    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', bearer(gestor.tokenAcesso))
      .set('Cookie', cookie(gestor.refresh))

    expect(edicao.status).toBe(200)
    expect((await renovar(outraSessao.refresh)).status).toBe(401)
  })
})

describe('GET /api/v1/auth/demonstracao', () => {
  it('lista as contas na ordem dos perfis, com os setores em ordem alfabética e sem cache', async () => {
    const { contas, setores } = await criarContasDeDemonstracao()

    const resposta = await request(app).get('/api/v1/auth/demonstracao')

    expect(resposta.status).toBe(200)
    expect(resposta.headers['cache-control']).toBe('no-store')
    expect(resposta.body.data).toEqual([
      { perfil: 'SUPER_ADMIN', nome: contas.SUPER_ADMIN.nome, email: 'admin@fhdod.example', setores: [] },
      {
        perfil: 'GESTOR',
        nome: contas.GESTOR.nome,
        email: 'marta@fhdod.example',
        setores: [
          { id: setores.internacao.id, nome: 'Internação' },
          { id: setores.prontoAtendimento.id, nome: 'Pronto Atendimento' },
        ],
      },
      { perfil: 'OUVIDORIA', nome: contas.OUVIDORIA.nome, email: 'renata@fhdod.example', setores: [] },
      {
        perfil: 'VISUALIZADOR',
        nome: contas.VISUALIZADOR.nome,
        email: 'diego@fhdod.example',
        setores: [{ id: setores.raioX.id, nome: 'Raio-X' }],
      },
    ])
  })

  it('deixa de fora a conta que não existe, a inativa, a de outro perfil e a com a senha provisória', async () => {
    const { contas } = await criarContasDeDemonstracao()
    await prisma.usuario.delete({ where: { id: contas.SUPER_ADMIN.id } })
    await prisma.usuario.update({ where: { id: contas.GESTOR.id }, data: { ativo: false } })
    await prisma.usuario.update({ where: { id: contas.OUVIDORIA.id }, data: { perfil: 'VISUALIZADOR' } })
    await prisma.usuario.update({ where: { id: contas.VISUALIZADOR.id }, data: { trocarSenha: true } })

    const resposta = await request(app).get('/api/v1/auth/demonstracao')

    expect(resposta.status).toBe(200)
    expect(resposta.body.data).toEqual([])
  })
})

describe('POST /api/v1/auth/demonstracao', () => {
  it('entra na conta do perfil sem a senha, com o refresh no cookie protegido e a linha do login sem o IP', async () => {
    const { contas, setores } = await criarContasDeDemonstracao()

    const resposta = await entrarNaDemonstracao('GESTOR')

    expect(resposta.status).toBe(200)
    expect(resposta.headers['cache-control']).toBe('no-store')
    expect(cookieDoRefresh(resposta)?.atributos).toMatchObject(COOKIE_PROTEGIDO)
    const { tokenAcesso } = resposta.body.data as { tokenAcesso: string }
    const sessao = await request(app).get('/api/v1/auth/me').set('Authorization', bearer(tokenAcesso))
    expect(sessao.body.data.usuario).toMatchObject({
      id: contas.GESTOR.id,
      perfil: 'GESTOR',
      trocarSenha: false,
    })
    expect(sessao.body.data.todosSetores).toBe(false)
    const login = await prisma.auditoria.findFirstOrThrow({ where: { acao: 'login' } })
    expect(login).toMatchObject({
      usuarioId: contas.GESTOR.id,
      entidadeId: String(contas.GESTOR.id),
      setoresDoAutor: [setores.internacao.id, setores.prontoAtendimento.id].sort((a, b) => a - b),
      ip: null,
    })
  })

  it('cada perfil entra na sua conta, e a sessão se renova como a do login', async () => {
    const { contas } = await criarContasDeDemonstracao()

    for (const perfil of PERFIS) {
      const { refresh } = await sessaoDaDemonstracao(perfil)
      const renovada = await renovar(refresh)
      const sessao = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', bearer(renovada.body.data.tokenAcesso as string))
      expect(sessao.body.data.usuario).toMatchObject({ id: contas[perfil].id, perfil })
    }
  })

  it('recusa um perfil que não existe com 400 em perfil', async () => {
    await criarContasDeDemonstracao()

    for (const perfil of ['ADMIN', undefined]) {
      const resposta = await entrarNaDemonstracao(perfil)

      expect(resposta.status).toBe(400)
      expect(resposta.body.erro.detalhes).toEqual([{ campo: 'perfil', mensagem: 'Escolha um perfil' }])
    }
  })

  it('responde 404 quando a conta do perfil não está disponível', async () => {
    const { contas } = await criarContasDeDemonstracao()
    await prisma.usuario.delete({ where: { id: contas.SUPER_ADMIN.id } })
    await prisma.usuario.update({ where: { id: contas.GESTOR.id }, data: { ativo: false } })
    await prisma.usuario.update({ where: { id: contas.OUVIDORIA.id }, data: { perfil: 'GESTOR' } })
    await prisma.usuario.update({ where: { id: contas.VISUALIZADOR.id }, data: { trocarSenha: true } })

    for (const perfil of PERFIS) {
      const resposta = await entrarNaDemonstracao(perfil)

      expect(resposta.status).toBe(404)
      expect(resposta.body.erro).toMatchObject({
        codigo: 'NAO_ENCONTRADO',
        mensagem: MENSAGEM_SEM_CONTA_DE_DEMONSTRACAO,
      })
    }
    expect(await prisma.refreshToken.count()).toBe(0)
  })

  it('aceita 100 entradas a cada 15 minutos por IP, e a seguinte recebe 429', async () => {
    await criarContasDeDemonstracao()

    for (let entrada = 0; entrada < 100; entrada++) {
      expect((await entrarNaDemonstracao('VISUALIZADOR')).status).toBe(200)
    }
    const passou = await entrarNaDemonstracao('VISUALIZADOR')
    const deOutroIp = await entrarNaDemonstracao('VISUALIZADOR', '203.0.113.31')

    expect(passou.status).toBe(429)
    expect(passou.body.erro.codigo).toBe('LIMITE_ATINGIDO')
    expect(deOutroIp.status).toBe(200)
  })
})

describe('as contas de demonstração, com a entrada ligada', () => {
  it('sair encerra só a sessão de quem saiu: os outros que testam o perfil continuam', async () => {
    await criarContasDeDemonstracao()
    const quemSai = await sessaoDaDemonstracao('OUVIDORIA')
    const quemFica = await sessaoDaDemonstracao('OUVIDORIA')

    const saida = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', bearer(quemSai.tokenAcesso))
      .set('Cookie', cookie(quemSai.refresh))

    expect(saida.status).toBe(204)
    expect((await renovar(quemSai.refresh)).status).toBe(401)
    expect((await renovar(quemFica.refresh)).status).toBe(200)
  })

  it('sair só com o cookie, com o token de acesso vencido, também encerra só aquela sessão', async () => {
    await criarContasDeDemonstracao()
    const quemSai = await sessaoDaDemonstracao('SUPER_ADMIN')
    const quemFica = await sessaoDaDemonstracao('SUPER_ADMIN')

    await request(app).post('/api/v1/auth/logout').set('Cookie', cookie(quemSai.refresh))

    expect((await renovar(quemSai.refresh)).status).toBe(401)
    expect((await renovar(quemFica.refresh)).status).toBe(200)
  })

  it('uma conta que não é de demonstração continua encerrando todas as sessões ao sair', async () => {
    const pessoa = await criarUsuario()
    const quemSai = await entrar(app, pessoa.email)
    const outra = await entrar(app, pessoa.email)

    await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', bearer(quemSai.tokenAcesso))
      .set('Cookie', cookie(quemSai.refresh))

    expect((await renovar(outra.refresh)).status).toBe(401)
  })

  it('o Super Admin não edita, não muda os setores, não desativa, não redefine a senha nem gera convite delas', async () => {
    const { contas, setores } = await criarContasDeDemonstracao()
    const { tokenAcesso } = await sessaoDaDemonstracao('SUPER_ADMIN')
    const gestor = `/api/v1/usuarios/${contas.GESTOR.id}`
    const comToken = (pedido: request.Test) => pedido.set('Authorization', bearer(tokenAcesso))

    const respostas = [
      await comToken(request(app).patch(gestor)).send({ nome: 'Outro Nome', perfil: 'VISUALIZADOR' }),
      await comToken(request(app).put(`${gestor}/setores`)).send({ setorIds: [setores.raioX.id] }),
      await comToken(request(app).patch(`${gestor}/status`)).send({ ativo: false }),
      await comToken(request(app).post(`${gestor}/redefinir-senha`)).send(),
      await comToken(request(app).post(`${gestor}/convite`)).send(),
    ]

    for (const resposta of respostas) {
      expect(resposta.status).toBe(409)
      expect(resposta.body.erro).toMatchObject({
        codigo: 'CONFLITO',
        mensagem: MENSAGEM_CONTA_DE_DEMONSTRACAO,
      })
    }
    const depois = await prisma.usuario.findUniqueOrThrow({
      where: { id: contas.GESTOR.id },
      include: { setores: true },
    })
    expect(depois).toMatchObject({
      nome: contas.GESTOR.nome,
      perfil: 'GESTOR',
      ativo: true,
      trocarSenha: false,
    })
    expect(depois.senhaHash).toBe(contas.GESTOR.senhaHash)
    expect(depois.setores.map(({ setorId }) => setorId).sort((a, b) => a - b)).toEqual(
      [setores.internacao.id, setores.prontoAtendimento.id].sort((a, b) => a - b),
    )
    expect(await prisma.auditoria.count({ where: { acao: { not: 'login' } } })).toBe(0)
  })

  it('o Super Admin de demonstração muda as outras contas normalmente', async () => {
    await criarContasDeDemonstracao()
    const outra = await criarUsuario()
    const { tokenAcesso } = await sessaoDaDemonstracao('SUPER_ADMIN')

    const edicao = await request(app)
      .patch(`/api/v1/usuarios/${outra.id}`)
      .set('Authorization', bearer(tokenAcesso))
      .send({ nome: 'Nome Novo da Pessoa' })
    const desativacao = await request(app)
      .patch(`/api/v1/usuarios/${outra.id}/status`)
      .set('Authorization', bearer(tokenAcesso))
      .send({ ativo: false })

    expect(edicao.status).toBe(200)
    expect(desativacao.status).toBe(204)
  })

  it('a conta de demonstração não troca a própria senha', async () => {
    const { contas } = await criarContasDeDemonstracao()
    const { tokenAcesso } = await sessaoDaDemonstracao('VISUALIZADOR')

    const resposta = await request(app)
      .patch('/api/v1/auth/senha')
      .set('Authorization', bearer(tokenAcesso))
      .send({ senhaAtual: SENHA_DE_TESTE, novaSenha: 'uma-senha-nova-2026' })

    expect(resposta.status).toBe(409)
    expect(resposta.body.erro).toMatchObject({ codigo: 'CONFLITO', mensagem: MENSAGEM_CONTA_DE_DEMONSTRACAO })
    const depois = await prisma.usuario.findUniqueOrThrow({ where: { id: contas.VISUALIZADOR.id } })
    expect(depois.senhaHash).toBe(contas.VISUALIZADOR.senhaHash)
  })

  it('a auditoria não grava o IP de ninguém, nem de quem entra com e-mail e senha', async () => {
    const pessoa = await criarUsuario({ perfil: 'SUPER_ADMIN' })
    await request(app)
      .post('/api/v1/auth/login')
      .set('X-Forwarded-For', IP)
      .send({ email: pessoa.email, senha: SENHA_DE_TESTE })

    const login = await prisma.auditoria.findFirstOrThrow({ where: { usuarioId: pessoa.id } })
    expect(login.ip).toBeNull()
  })

  it('o login com e-mail e senha continua valendo para as contas de demonstração', async () => {
    await criarContasDeDemonstracao()

    const resposta = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'renata@fhdod.example', senha: SENHA_DE_TESTE })

    expect(resposta.status).toBe(200)
  })
})
