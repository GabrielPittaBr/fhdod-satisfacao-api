import { createHash } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import { authService } from '../../src/modules/auth/auth.service'
import type { ConviteDaConta, Usuario, UsuarioCriado } from '../../src/modules/usuarios/usuarios.schemas'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarSetor } from '../factories/setores'
import { criarUsuario, SENHA_DE_TESTE } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { criarLoggerDeTeste } from '../helpers/logger-de-teste'
import { bearer, cookie, cookieDoRefresh, entrar } from '../helpers/sessao'

// O convite de usuário (ticket 36): da conta criada pelo Super Admin à sessão aberta por quem recebeu o link.

const EMAIL = 'ana.souza@hospital.test'
const NOVA_SENHA = 'senha-da-ana-2026'
const NAO_VALE = {
  codigo: 'NAO_ENCONTRADO',
  mensagem: 'Este convite não vale mais. Peça outro a quem enviou.',
}

// Um app por teste: o contador de falhas por IP começa do zero.
let log: ReturnType<typeof criarLoggerDeTeste>
let app: ReturnType<typeof createApp>
let admin: { id: number; token: string }

beforeEach(async () => {
  await limparBanco()
  log = criarLoggerDeTeste()
  app = createApp({ logger: log.logger })
  const { id } = await criarUsuario({ perfil: 'SUPER_ADMIN' })
  admin = { id, token: await emitirTokenDeAcesso(id) }
})

afterAll(async () => {
  await prisma.$disconnect()
})

type Convite = ConviteDaConta['convite']

function comoAdmin(metodo: 'get' | 'post' | 'patch' | 'put', caminho: string) {
  return request(app)[metodo](`/api/v1${caminho}`).set('Authorization', bearer(admin.token))
}

async function convidar(): Promise<{ usuario: Usuario; convite: Convite }> {
  const resposta = await comoAdmin('post', '/usuarios')
    .send({ nome: 'Ana Souza', email: EMAIL, perfil: 'GESTOR' })
    .expect(201)
  return (resposta.body as { data: UsuarioCriado }).data
}

async function gerarOutro(usuarioId: number): Promise<Convite> {
  const resposta = await comoAdmin('post', `/usuarios/${usuarioId}/convite`).expect(200)
  return (resposta.body as { data: ConviteDaConta }).data.convite
}

const conferir = ({ token, codigoDeAcesso }: Pick<Convite, 'token' | 'codigoDeAcesso'>) =>
  request(app).post('/api/v1/auth/convite/conferir').send({ token, codigoDeAcesso })

const aceitar = (
  { token, codigoDeAcesso }: Pick<Convite, 'token' | 'codigoDeAcesso'>,
  novaSenha = NOVA_SENHA,
) => request(app).post('/api/v1/auth/convite/aceitar').send({ token, codigoDeAcesso, novaSenha })

const login = (senha: string) => request(app).post('/api/v1/auth/login').send({ email: EMAIL, senha })

/** O mesmo convite, com um código que não é o dele. */
function comCodigoErrado({ token, codigoDeAcesso }: Convite) {
  return { token, codigoDeAcesso: codigoDeAcesso === '000000' ? '000001' : '000000' }
}

async function conviteNaLista(usuarioId: number) {
  const { body } = await comoAdmin('get', '/usuarios').expect(200)
  return (body as { data: Usuario[] }).data.find(({ id }) => id === usuarioId)?.convite
}

/** O convite é recusado nas duas rotas com o mesmo 404, mesmo com o código certo, e a conta não muda. */
async function esperarQueNaoValha(convite: Convite) {
  const contas = await prisma.usuario.findMany({ orderBy: { id: 'asc' } })
  for (const resposta of [await conferir(convite), await aceitar(convite)]) {
    expect(resposta.status).toBe(404)
    expect(resposta.body.erro).toMatchObject({ ...NAO_VALE, detalhes: [] })
  }
  expect(await prisma.usuario.findMany({ orderBy: { id: 'asc' } })).toEqual(contas)
}

describe('do convite à sessão', () => {
  it('cria a conta, confere o convite, cria a senha e já entra no painel', async () => {
    const setor = await criarSetor()
    const { usuario, convite } = await convidar()
    await comoAdmin('put', `/usuarios/${usuario.id}/setores`)
      .send({ setorIds: [setor.id] })
      .expect(204)

    // Conferir não gasta o convite: a pessoa pode recarregar a página quantas vezes quiser.
    for (let vez = 0; vez < 3; vez++) {
      const conferido = await conferir(convite)
      expect(conferido.status).toBe(200)
      expect(conferido.headers['cache-control']).toBe('no-store')
      expect(conferido.body).toEqual({
        data: { nome: 'Ana Souza', email: EMAIL, expiraEm: convite.expiraEm },
      })
    }

    const aceito = await aceitar(convite)
    expect(aceito.status).toBe(200)
    expect(aceito.headers['cache-control']).toBe('no-store')
    expect(Object.keys(aceito.body.data)).toEqual(['tokenAcesso'])
    const refresh = cookieDoRefresh(aceito)
    expect(refresh?.atributos).toMatchObject({ httponly: true, secure: true, samesite: 'Strict' })
    // A sessão normal, de 7 dias, e não a de 30 minutos da senha provisória.
    expect(Number(refresh?.atributos['max-age'])).toBeGreaterThan(6 * 24 * 60 * 60)

    const sessao = bearer(aceito.body.data.tokenAcesso)
    const eu = await request(app).get('/api/v1/auth/me').set('Authorization', sessao).expect(200)
    expect(eu.body.data).toMatchObject({
      usuario: { id: usuario.id, email: EMAIL, trocarSenha: false },
      setores: [{ id: setor.id }],
    })
    await request(app).get('/api/v1/setores').set('Authorization', sessao).expect(200)
    await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie(refresh!.valor)).expect(200)
    await login(NOVA_SENHA).expect(200)

    expect(await prisma.convite.count()).toBe(0)
    expect(await conviteNaLista(usuario.id)).toBeNull()
    expect(
      (await prisma.usuario.findUniqueOrThrow({ where: { id: usuario.id } })).ultimoLoginEm,
    ).not.toBeNull()
    const aceite = await prisma.auditoria.findFirstOrThrow({ where: { acao: 'aceite_de_convite' } })
    expect(aceite).toMatchObject({
      usuarioId: usuario.id,
      entidade: 'usuarios',
      entidadeId: String(usuario.id),
      dados: null,
      setoresDaAcao: [],
      setoresDoAutor: [setor.id],
    })

    // Uma vez só.
    await esperarQueNaoValha(convite)
  })

  it('até o convite ser aceito, o login dá o 401 de sempre, com qualquer senha', async () => {
    const { convite } = await convidar()

    for (const senha of [NOVA_SENHA, convite.codigoDeAcesso]) {
      const resposta = await login(senha)
      expect(resposta.status).toBe(401)
      expect(resposta.body.erro.mensagem).toBe('E-mail ou senha incorretos.')
    }
  })

  it('senha fora da regra: 400 em novaSenha, sem gastar o convite nem contar tentativa', async () => {
    const { convite } = await convidar()

    for (const senha of ['curta1', 'so-letras-aqui', '12345678901']) {
      // Com o código errado também: a senha é conferida antes do convite.
      for (const credenciais of [convite, comCodigoErrado(convite)]) {
        const resposta = await aceitar(credenciais, senha)
        expect(resposta.status).toBe(400)
        expect(resposta.body.erro.detalhes).toEqual([
          { campo: 'novaSenha', mensagem: 'Use pelo menos 10 caracteres, com letras e números.' },
        ])
      }
    }
    expect(await prisma.convite.findFirst()).toMatchObject({ tentativas: 0 })
    await aceitar(convite).expect(200)
  })
})

describe('código errado', () => {
  it('diz quantas tentativas restam, sem nenhum dado da conta, e bloqueia na quinta', async () => {
    const { usuario, convite } = await convidar()
    const errado = comCodigoErrado(convite)

    const mensagens: string[] = []
    // As duas rotas contam no mesmo convite.
    for (const tentar of [conferir, aceitar, conferir, aceitar, conferir]) {
      const resposta = await tentar(errado)
      expect(resposta.status).toBe(400)
      expect(resposta.text).not.toMatch(/Ana|hospital/)
      expect(resposta.body.erro.detalhes).toHaveLength(1)
      expect(resposta.body.erro.detalhes[0].campo).toBe('codigoDeAcesso')
      mensagens.push(resposta.body.erro.detalhes[0].mensagem)
    }

    expect(mensagens).toEqual([
      'Código incorreto. Restam 4 tentativas.',
      'Código incorreto. Restam 3 tentativas.',
      'Código incorreto. Restam 2 tentativas.',
      'Código incorreto. Resta 1 tentativa.',
      'Código incorreto. O convite foi bloqueado: peça outro a quem enviou.',
    ])
    await esperarQueNaoValha(convite)
    expect(await conviteNaLista(usuario.id)).toEqual({ situacao: 'BLOQUEADO', expiraEm: convite.expiraEm })

    // Outro convite recomeça a contagem.
    await aceitar(await gerarOutro(usuario.id)).expect(200)
  })

  it('fora do formato: 400 no campo, sem contar tentativa', async () => {
    const { convite } = await convidar()

    for (const codigoDeAcesso of ['', '12345', '1234567', '12345a', '12 345', undefined, 123456]) {
      const resposta = await request(app)
        .post('/api/v1/auth/convite/conferir')
        .send({ token: convite.token, codigoDeAcesso })
      expect(resposta.status, String(codigoDeAcesso)).toBe(400)
      expect(resposta.body.erro.detalhes).toMatchObject([{ campo: 'codigoDeAcesso' }])
    }
    expect(await prisma.convite.findFirst()).toMatchObject({ tentativas: 0 })
  })

  it('vinte códigos errados ao mesmo tempo não passam de 5 tentativas', async () => {
    const { convite } = await convidar()
    const errado = comCodigoErrado(convite)

    const respostas = await Promise.all(Array.from({ length: 20 }, () => conferir(errado)))

    const status = respostas.map((resposta) => resposta.status).sort()
    expect(status).toEqual([...Array<number>(5).fill(400), ...Array<number>(15).fill(404)])
    expect(await prisma.convite.findFirst()).toMatchObject({ tentativas: 5 })
  })
})

describe('convite que não vale mais', () => {
  it('vencido, ou com um token que não existe ou fora do formato: o mesmo 404', async () => {
    const { usuario, convite } = await convidar()
    await esperarQueNaoValha({ ...convite, token: 'a'.repeat(64) })
    await esperarQueNaoValha({ ...convite, token: '' })

    await prisma.convite.updateMany({ data: { expiraEm: new Date(Date.now() - 1_000) } })

    await esperarQueNaoValha(convite)
    expect(await conviteNaLista(usuario.id)).toMatchObject({ situacao: 'VENCIDO' })
    // O vencido não conta tentativa: já não há o que adivinhar.
    await conferir(comCodigoErrado(convite)).expect(404)
    expect(await prisma.convite.findFirst()).toMatchObject({ tentativas: 0 })
  })

  it('o antigo, depois de gerar outro: só o novo vale', async () => {
    const { usuario, convite } = await convidar()

    const novo = await gerarOutro(usuario.id)

    await esperarQueNaoValha(convite)
    expect(await prisma.convite.count()).toBe(1)
    await aceitar(novo).expect(200)
  })

  it('depois de desativar a conta, também quando ela é ativada de novo', async () => {
    const { usuario, convite } = await convidar()
    const situacao = (ativo: boolean) =>
      comoAdmin('patch', `/usuarios/${usuario.id}/status`).send({ ativo }).expect(204)

    await situacao(false)
    expect(await prisma.convite.count()).toBe(0)
    await esperarQueNaoValha(convite)

    await situacao(true)
    await esperarQueNaoValha(convite)
    await aceitar(await gerarOutro(usuario.id)).expect(200)
  })

  it('o de uma conta inativa não vale, mesmo que a linha tenha sobrado no banco', async () => {
    const { usuario, convite } = await convidar()
    await prisma.usuario.update({ where: { id: usuario.id }, data: { ativo: false } })

    await esperarQueNaoValha(convite)
  })

  it('depois de redefinir a senha: vale a senha provisória', async () => {
    const { usuario, convite } = await convidar()

    const { body } = await comoAdmin('post', `/usuarios/${usuario.id}/redefinir-senha`).expect(200)

    expect(await prisma.convite.count()).toBe(0)
    await esperarQueNaoValha(convite)
    const { tokenAcesso } = await entrar(app, EMAIL, body.data.senhaProvisoria)
    await request(app)
      .patch('/api/v1/auth/senha')
      .set('Authorization', bearer(tokenAcesso))
      .send({ novaSenha: NOVA_SENHA })
      .expect(204)
  })

  it('dois aceites ao mesmo tempo criam uma senha só', async () => {
    const { usuario, convite } = await convidar()
    const senhas = ['primeira-senha-1', 'segunda-senha-2'] as const

    const respostas = await Promise.all(senhas.map((senha) => aceitar(convite, senha)))

    expect(respostas.map(({ status }) => status).sort()).toEqual([200, 404])
    for (const [indice, { status }] of respostas.entries()) {
      await login(senhas[indice]!).expect(status === 200 ? 200 : 401)
    }
    expect(await prisma.auditoria.count({ where: { acao: 'aceite_de_convite' } })).toBe(1)
    // A do aceite e a do login de cima.
    expect(await prisma.refreshToken.count({ where: { usuarioId: usuario.id } })).toBe(2)
  })

  it('aceitar, gerar outro, desativar e redefinir ao mesmo tempo não travam uns aos outros', async () => {
    const { usuario, convite } = await convidar()
    const caminho = `/usuarios/${usuario.id}`

    const respostas = await Promise.all([
      aceitar(convite),
      conferir(convite),
      comoAdmin('post', `${caminho}/convite`),
      comoAdmin('patch', `${caminho}/status`).send({ ativo: false }),
      comoAdmin('post', `${caminho}/redefinir-senha`),
      comoAdmin('post', `${caminho}/convite`),
    ])

    for (const { status } of respostas) expect([200, 204, 404, 409]).toContain(status)
    // Quem criou a própria senha nunca fica com um convite aberto, nem a conta desativada.
    expect(
      await prisma.convite.count({ where: { usuario: { OR: [{ trocarSenha: false }, { ativo: false }] } } }),
    ).toBe(0)
  })
})

describe('POST /usuarios/:id/convite', () => {
  it('tira o lugar da senha provisória: ela deixa de valer e as sessões caem', async () => {
    const pessoa = await criarUsuario({ email: EMAIL, trocarSenha: true })
    const antiga = await entrar(app, EMAIL)

    const resposta = await comoAdmin('post', `/usuarios/${pessoa.id}/convite`)

    expect(resposta.status).toBe(200)
    expect(resposta.headers['cache-control']).toBe('no-store')
    const { convite } = (resposta.body as { data: ConviteDaConta }).data
    expect(resposta.body).toEqual({
      data: {
        convite: {
          token: expect.stringMatching(/^[0-9a-f]{64}$/),
          codigoDeAcesso: expect.stringMatching(/^\d{6}$/),
          expiraEm: convite.expiraEm,
        },
      },
    })
    await login(SENHA_DE_TESTE).expect(401)
    await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie(antiga.refresh)).expect(401)
    // O token de acesso da senha provisória, ainda dentro dos 15 minutos, não cria a senha por fora do convite.
    await request(app)
      .patch('/api/v1/auth/senha')
      .set('Authorization', bearer(antiga.tokenAcesso))
      .send({ novaSenha: 'senha-de-quem-achou-1' })
      .expect(401)
    await aceitar(convite).expect(200)
    await login(NOVA_SENHA).expect(200)

    expect(await prisma.auditoria.findFirstOrThrow({ where: { acao: 'geracao_de_convite' } })).toMatchObject({
      usuarioId: admin.id,
      entidade: 'usuarios',
      entidadeId: String(pessoa.id),
      dados: null,
      setoresDaAcao: [],
    })
  })

  it('a troca de senha que começou na sessão provisória não passa por cima da senha criada pelo convite', async () => {
    const pessoa = await criarUsuario({ email: EMAIL, trocarSenha: true })
    // Quem está logado, como o `authenticate` leu antes de a pessoa aceitar o convite.
    const sessaoProvisoria = await authService.autenticar(await emitirTokenDeAcesso(pessoa.id))
    await aceitar(await gerarOutro(pessoa.id)).expect(200)

    await expect(
      authService.trocarSenha(sessaoProvisoria, { novaSenha: 'senha-de-quem-achou-1' }, null),
    ).rejects.toMatchObject({ codigo: 'NAO_AUTENTICADO' })

    await login(NOVA_SENHA).expect(200)
  })

  it('409 para quem já criou a senha e para a conta desativada, sem mudar nada; 404 e 400 no ID', async () => {
    const comSenha = await criarUsuario({ email: EMAIL })
    const inativa = await criarUsuario({ ativo: false, trocarSenha: true })

    for (const [id, mensagem] of [
      [comSenha.id, 'Esta pessoa já criou a senha dela. Se ela esqueceu, use "Redefinir senha".'],
      [inativa.id, 'Esta conta está desativada. Ative a conta para gerar o convite.'],
    ] as const) {
      const resposta = await comoAdmin('post', `/usuarios/${id}/convite`)
      expect(resposta.status).toBe(409)
      expect(resposta.body.erro).toMatchObject({ codigo: 'CONFLITO', mensagem })
    }
    await comoAdmin('post', '/usuarios/999/convite').expect(404)
    await comoAdmin('post', '/usuarios/0/convite').expect(400)
    expect(await prisma.convite.count()).toBe(0)
    expect(await prisma.auditoria.count()).toBe(0)
    await login(SENHA_DE_TESTE).expect(200)
  })
})

describe('segurança', () => {
  it('depois de 20 falhas no mesmo IP, somadas as duas rotas, 429; o que dá certo não conta', async () => {
    const { convite } = await convidar()
    const invalido = { token: 'b'.repeat(64), codigoDeAcesso: '123456' }
    const doIp = (pedido: request.Test, ip = '198.51.100.7') => pedido.set('X-Forwarded-For', ip)

    for (let vez = 0; vez < 10; vez++) {
      await doIp(conferir(convite)).expect(200)
      await doIp(conferir(invalido)).expect(404)
      await doIp(aceitar(invalido)).expect(404)
    }

    for (const tentar of [conferir, aceitar]) {
      const resposta = await doIp(tentar(convite))
      expect(resposta.status).toBe(429)
      expect(resposta.body.erro).toMatchObject({
        codigo: 'LIMITE_ATINGIDO',
        mensagem: 'Muitas tentativas. Espere 15 minutos e tente de novo.',
      })
    }
    await doIp(aceitar(convite), '198.51.100.8').expect(200)
  })

  it('o token e o código não aparecem no banco, na auditoria, no log nem no GET /usuarios', async () => {
    const { usuario, convite } = await convidar()
    const novo = await gerarOutro(usuario.id)
    await conferir(comCodigoErrado(novo)).expect(400)
    await conferir(novo).expect(200)

    const lista = await comoAdmin('get', '/usuarios').expect(200)
    const naLista = (lista.body as { data: Usuario[] }).data.find(({ id }) => id === usuario.id)
    expect(naLista?.convite).toEqual({ situacao: 'PENDENTE', expiraEm: novo.expiraEm })
    const gravado = await prisma.convite.findUniqueOrThrow({ where: { usuarioId: usuario.id } })
    expect(gravado.tokenHash).toBe(createHash('sha256').update(novo.token).digest('hex'))
    await aceitar(novo).expect(200)

    const auditoria = await prisma.auditoria.findMany({ orderBy: { id: 'asc' } })
    expect(auditoria.map(({ acao }) => acao)).toEqual([
      'criacao_de_usuario',
      'geracao_de_convite',
      'aceite_de_convite',
    ])
    expect(log.linhas.length).toBeGreaterThan(0)
    // O código, de 6 algarismos, poderia aparecer por acaso dentro de um hash ou de um instante: entre aspas, não.
    const dados = auditoria.map(({ dados }) => dados)
    for (const texto of [lista.text, JSON.stringify(gravado), JSON.stringify(dados), log.texto()]) {
      for (const { token, codigoDeAcesso } of [convite, novo]) {
        expect(texto).not.toContain(token)
        expect(texto).not.toContain(`"${codigoDeAcesso}"`)
      }
    }
  })

  it('o registro de ações mostra o convite gerado e o aceito', async () => {
    const { usuario } = await convidar()
    await aceitar(await gerarOutro(usuario.id)).expect(200)

    for (const [acao, quem] of [
      ['geracao_de_convite', admin.id],
      ['aceite_de_convite', usuario.id],
    ] as const) {
      const { body } = await comoAdmin('get', `/auditoria?acao=${acao}`).expect(200)
      expect(body.data).toHaveLength(1)
      expect(body.data[0]).toMatchObject({ acao, autor: { id: quem }, alvo: { nome: 'Ana Souza' } })
    }
  })
})
