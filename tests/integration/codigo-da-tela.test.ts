import { createHash } from 'node:crypto'
import request from 'supertest'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import {
  MENSAGEM_CODIGO_DE_TELA_DESATIVADA,
  MENSAGEM_CODIGO_NAO_VALE,
  MENSAGEM_TELA_INATIVA,
  MENSAGEM_TELA_NAO_ENCONTRADA,
  type CodigoDaTelaTv,
  type TelaTv,
  type TelaTvCriada,
} from '../../src/modules/tv-wall/tv-wall.schemas'
import type { Perfil } from '../../src/shared/constants/perfis'
import { MENSAGEM_LIMITE_DA_ATIVACAO } from '../../src/shared/rules/codigo-da-tela'
import { codigoDaTela } from '../../src/shared/security/codigo-da-tela'
import { emitirTokenDeAcesso, hashDoToken } from '../../src/shared/security/tokens'
import { criarTelaTv } from '../factories/telas-tv'
import { criarUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { criarLoggerDeTeste } from '../helpers/logger-de-teste'
import { bearer } from '../helpers/sessao'

// O código de 6 números que ativa uma tela de TV (ticket 37): do código gerado no painel à TV no ar com o token
// novo, só dela.

const SEM_A_PERMISSAO: Perfil[] = ['GESTOR', 'OUVIDORIA', 'VISUALIZADOR']

/** Terça, 24/11/2026, meio-dia em Brasília. */
const AGORA = '2026-11-24T15:00:00.000Z'
const UMA_HORA_MS = 60 * 60 * 1000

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

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

afterAll(async () => {
  await prisma.$disconnect()
})

function relogioEm(instante: string | number) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(instante))
}

function comoAdmin(metodo: 'get' | 'post' | 'patch' | 'delete', caminho: string, token = admin.token) {
  return request(app)[metodo](`/api/v1${caminho}`).set('Authorization', bearer(token))
}

async function criar(nome = 'Recepção principal'): Promise<TelaTvCriada> {
  const resposta = await comoAdmin('post', '/tv-telas').send({ nome })
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
  return (resposta.body as { data: TelaTvCriada }).data
}

async function gerar(id: number): Promise<CodigoDaTelaTv> {
  const resposta = await comoAdmin('post', `/tv-telas/${id}/codigo`)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  expect(resposta.headers['cache-control']).toBe('no-store')
  return (resposta.body as { data: { codigo: CodigoDaTelaTv } }).data.codigo
}

const ativar = (codigoDeAcesso: unknown, ip = '198.51.100.7') =>
  request(app).post('/api/v1/tv/ativacao').set('X-Forwarded-For', ip).send({ codigoDeAcesso })

/** Usa o código, confere o 200 fora do cache e devolve o token novo. */
async function usar(codigoDeAcesso: string): Promise<string> {
  const resposta = await ativar(codigoDeAcesso)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  expect(resposta.headers['cache-control']).toBe('no-store')
  expect(resposta.body).toEqual({ data: { token: expect.stringMatching(/^[\w-]{43}$/) } })
  return (resposta.body as { data: { token: string } }).data.token
}

async function esperarQueNaoValha(codigoDeAcesso: string) {
  const resposta = await ativar(codigoDeAcesso)
  expect(resposta.status).toBe(404)
  expect(resposta.body.erro).toMatchObject({
    codigo: 'NAO_ENCONTRADO',
    mensagem: MENSAGEM_CODIGO_NAO_VALE,
    detalhes: [],
  })
}

const indicadores = (token: string) => request(app).get('/api/v1/tv/indicadores').set('X-Tv-Token', token)

async function esperarQueAbra(token: string, nome = 'Recepção principal') {
  const resposta = await indicadores(token)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  expect(resposta.body.data.tela).toBe(nome)
}

async function esperarQueNaoAbra(token: string) {
  const resposta = await indicadores(token)
  expect(resposta.status).toBe(401)
  expect(resposta.body.erro).toMatchObject({ codigo: 'NAO_AUTENTICADO', mensagem: MENSAGEM_TELA_INATIVA })
}

async function naLista(id: number): Promise<TelaTv | undefined> {
  const { body } = await comoAdmin('get', '/tv-telas').expect(200)
  return (body as { data: TelaTv[] }).data.find((tela) => tela.id === id)
}

/** Os próximos sorteios do código, na ordem; depois deles, o sorteio de verdade. */
function sortearEmSeguida(...codigos: string[]) {
  const sorteio = vi.spyOn(codigoDaTela, 'sortear')
  for (const codigo of codigos) sorteio.mockReturnValueOnce(codigo)
  return sorteio
}

describe('do código à TV no ar', () => {
  it('cria a tela, digita o código na TV, e o token da ativação abre os indicadores', async () => {
    relogioEm(AGORA)
    const { tela, token, codigo } = await criar()
    expect(codigo).toEqual({
      codigoDeAcesso: expect.stringMatching(/^\d{6}$/),
      expiraEm: new Date(Date.parse(AGORA) + UMA_HORA_MS).toISOString(),
    })
    expect(await naLista(tela.id)).toMatchObject({ codigoExpiraEm: codigo.expiraEm, ultimoAcessoEm: null })

    const novo = await usar(codigo.codigoDeAcesso)

    expect(novo).not.toBe(token)
    await esperarQueAbra(novo)
    const gravada = await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })
    expect(gravada).toMatchObject({
      tokenHash: hashDoToken(novo),
      codigoHash: null,
      codigoExpiraEm: null,
      ultimoAcessoEm: new Date(AGORA),
    })
    expect(await naLista(tela.id)).toMatchObject({ codigoExpiraEm: null, ultimoAcessoEm: AGORA })
  })

  it('o token de antes abre até o código ser usado, e depois para; uma tela é uma TV', async () => {
    const { tela, token } = await criar()
    const codigo = await gerar(tela.id)

    // Gerar não derruba ninguém.
    await esperarQueAbra(token)
    const novo = await usar(codigo.codigoDeAcesso)

    await esperarQueNaoAbra(token)
    await esperarQueAbra(novo)

    // Trocar de aparelho de novo: outro código, e o segundo token toma o lugar do primeiro.
    const terceiro = await usar((await gerar(tela.id)).codigoDeAcesso)
    await esperarQueNaoAbra(novo)
    await esperarQueAbra(terceiro)
  })

  it('o último acesso passa para agora também com a TV aberta há menos de 5 minutos', async () => {
    relogioEm(AGORA)
    const { tela, token } = await criar()
    await esperarQueAbra(token)
    const codigo = await gerar(tela.id)

    relogioEm(Date.parse(AGORA) + 60_000)
    await usar(codigo.codigoDeAcesso)

    const gravada = await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })
    expect(gravada.ultimoAcessoEm).toEqual(new Date(Date.parse(AGORA) + 60_000))
  })

  it('o código com zeros à esquerda vale como foi gerado, com os zeros', async () => {
    sortearEmSeguida('004321')
    const { tela, codigo } = await criar()
    expect(codigo.codigoDeAcesso).toBe('004321')

    const sem = await ativar('4321')
    expect(sem.status).toBe(400)
    await esperarQueAbra(await usar('004321'))
    expect((await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).codigoHash).toBeNull()
  })

  it('cada tela ganha o seu código, e o de uma não abre a outra', async () => {
    const recepcao = await criar('Recepção principal')
    const corredor = await criar('Corredor da Internação')
    expect(recepcao.codigo.codigoDeAcesso).not.toBe(corredor.codigo.codigoDeAcesso)

    await esperarQueAbra(await usar(corredor.codigo.codigoDeAcesso), 'Corredor da Internação')
    await esperarQueAbra(recepcao.token)
    await esperarQueAbra(await usar(recepcao.codigo.codigoDeAcesso))
  })
})

describe('código que não vale', () => {
  it('usado: a segunda vez dá o 404, e o token da primeira continua', async () => {
    const { codigo } = await criar()
    const token = await usar(codigo.codigoDeAcesso)

    await esperarQueNaoValha(codigo.codigoDeAcesso)
    await esperarQueAbra(token)
  })

  it('vencido: vale até um instante antes de 1 hora e some da lista', async () => {
    relogioEm(AGORA)
    const { tela, token, codigo } = await criar()

    relogioEm(Date.parse(AGORA) + UMA_HORA_MS - 1)
    expect((await naLista(tela.id))?.codigoExpiraEm).toBe(codigo.expiraEm)
    relogioEm(Date.parse(AGORA) + UMA_HORA_MS)
    expect((await naLista(tela.id))?.codigoExpiraEm).toBeNull()
    await esperarQueNaoValha(codigo.codigoDeAcesso)
    await esperarQueAbra(token)

    // Um minuto antes de vencer, ainda valia.
    const outro = await gerar(tela.id)
    relogioEm(Date.parse(AGORA) + 2 * UMA_HORA_MS - 60_000)
    await usar(outro.codigoDeAcesso)
  })

  it('trocado por outro: o anterior para na hora, e o novo vale', async () => {
    const { tela, codigo } = await criar()
    const outro = await gerar(tela.id)
    expect(outro.codigoDeAcesso).not.toBe(codigo.codigoDeAcesso)

    await esperarQueNaoValha(codigo.codigoDeAcesso)
    await esperarQueAbra(await usar(outro.codigoDeAcesso))
  })

  it('que não existe, ou de uma tela desativada ou excluída: o mesmo 404', async () => {
    sortearEmSeguida('111111', '222222')
    const desativada = await criar('Corredor da Internação')
    const excluida = await criar('Pronto Atendimento')
    await comoAdmin('patch', `/tv-telas/${desativada.tela.id}/status`).send({ ativa: false }).expect(204)
    await comoAdmin('delete', `/tv-telas/${excluida.tela.id}`).expect(204)

    for (const codigo of ['111111', '222222', '999999']) await esperarQueNaoValha(codigo)
  })

  it('desativar apaga o código, e ativar de novo não o traz de volta; o token volta a abrir', async () => {
    const { tela, token, codigo } = await criar()

    await comoAdmin('patch', `/tv-telas/${tela.id}/status`).send({ ativa: false }).expect(204)
    expect(await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).toMatchObject({
      codigoHash: null,
      codigoExpiraEm: null,
    })
    await comoAdmin('patch', `/tv-telas/${tela.id}/status`).send({ ativa: true }).expect(204)

    expect((await naLista(tela.id))?.codigoExpiraEm).toBeNull()
    await esperarQueNaoValha(codigo.codigoDeAcesso)
    await esperarQueAbra(token)
  })

  it('fora do formato de 6 algarismos: 400 em codigoDeAcesso, sem gastar o código', async () => {
    const { codigo } = await criar()

    // De outro IP: as 10 respostas 400 contam como falhas e barrariam o uso do código, no fim.
    const outroIp = '198.51.100.20'
    for (const errado of [undefined, '', '12345', '1234567', '12345a', ' 123456', '123 456', 123456, null]) {
      const resposta = await ativar(errado, outroIp)
      expect(resposta.status, JSON.stringify(errado)).toBe(400)
      expect(resposta.body.erro.codigo).toBe('VALIDACAO')
      expect(
        resposta.body.erro.detalhes.map(({ campo }: { campo: string }) => campo),
        JSON.stringify(errado),
      ).toEqual(['codigoDeAcesso'])
    }
    const curto = await ativar('12345', outroIp)
    expect(curto.body.erro.detalhes).toEqual([
      { campo: 'codigoDeAcesso', mensagem: 'Digite os 6 números do código' },
    ])
    await usar(codigo.codigoDeAcesso)
  })

  it('duas TVs com o mesmo código ao mesmo tempo: só uma entra, e o token dela é o que vale', async () => {
    const { tela, codigo } = await criar()

    const respostas = await Promise.all([ativar(codigo.codigoDeAcesso), ativar(codigo.codigoDeAcesso)])

    expect(respostas.map(({ status }) => status).sort()).toEqual([200, 404])
    const entrou = respostas.find(({ status }) => status === 200)!
    const token = (entrou.body as { data: { token: string } }).data.token
    expect((await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).tokenHash).toBe(
      hashDoToken(token),
    )
    await esperarQueAbra(token)
  })
})

describe('número sorteado repetido', () => {
  it('o de outra tela que ainda vale: sorteia outro, sem erro, na criação e na geração', async () => {
    sortearEmSeguida('111111')
    const recepcao = await criar('Recepção principal')

    const sorteio = sortearEmSeguida('111111', '222222', '111111', '111111', '333333')
    const corredor = await criar('Corredor da Internação')
    expect(corredor.codigo.codigoDeAcesso).toBe('222222')
    expect(await gerar(corredor.tela.id)).toMatchObject({ codigoDeAcesso: '333333' })
    // O sorteio da primeira tela e os 5 seguintes.
    expect(sorteio).toHaveBeenCalledTimes(6)

    // O código da primeira tela não mudou, e cada um abre a sua.
    await esperarQueAbra(await usar('111111'), 'Recepção principal')
    await esperarQueNaoValha('222222')
    await esperarQueAbra(await usar('333333'), 'Corredor da Internação')
    await esperarQueNaoAbra(recepcao.token)
  })

  it('o vencido não ocupa o número: vai para a tela nova, e a antiga fica sem código', async () => {
    relogioEm(AGORA)
    sortearEmSeguida('111111')
    const recepcao = await criar('Recepção principal')

    relogioEm(Date.parse(AGORA) + UMA_HORA_MS)
    sortearEmSeguida('111111')
    const corredor = await criar('Corredor da Internação')
    expect(corredor.codigo.codigoDeAcesso).toBe('111111')
    expect(await prisma.tvTela.findUniqueOrThrow({ where: { id: recepcao.tela.id } })).toMatchObject({
      codigoHash: null,
      codigoExpiraEm: null,
    })
    await esperarQueAbra(await usar('111111'), 'Corredor da Internação')
    await esperarQueAbra(recepcao.token)

    // Na geração também: o código do corredor vence, e a recepção recebe o mesmo número.
    sortearEmSeguida('222222')
    await gerar(corredor.tela.id)
    relogioEm(Date.parse(AGORA) + 2 * UMA_HORA_MS)
    sortearEmSeguida('222222')
    expect(await gerar(recepcao.tela.id)).toMatchObject({ codigoDeAcesso: '222222' })
    expect((await prisma.tvTela.findUniqueOrThrow({ where: { id: corredor.tela.id } })).codigoHash).toBeNull()
    await esperarQueAbra(await usar('222222'), 'Recepção principal')
  })

  it('repetido em todos os sorteios: desiste com o 500 genérico, sem gravar nada', async () => {
    sortearEmSeguida('111111')
    const { tela } = await criar()
    sortearEmSeguida('111111', '111111', '111111', '111111', '111111')

    const resposta = await comoAdmin('post', '/tv-telas').send({ nome: 'Corredor da Internação' })

    expect(resposta.status).toBe(500)
    expect(resposta.body.erro.codigo).toBe('ERRO_INTERNO')
    expect(await prisma.tvTela.count()).toBe(1)
    expect(await prisma.auditoria.count({ where: { acao: 'criacao_de_tela_de_tv' } })).toBe(1)
    expect((await naLista(tela.id))?.codigoExpiraEm).not.toBeNull()
  })
})

describe('POST /tv-telas/:id/codigo', () => {
  it('sem login: 401; Gestor, Ouvidoria e Visualizador: 403; com a senha provisória: 403; sem mudar nada', async () => {
    const { tela } = await criarTelaTv({ criadoPorId: admin.id })

    expect((await request(app).post(`/api/v1/tv-telas/${tela.id}/codigo`)).status).toBe(401)
    for (const perfil of SEM_A_PERMISSAO) {
      const usuario = await criarUsuario({ perfil })
      const resposta = await comoAdmin(
        'post',
        `/tv-telas/${tela.id}/codigo`,
        await emitirTokenDeAcesso(usuario.id),
      )
      expect(resposta.status, perfil).toBe(403)
      expect(resposta.body.erro.codigo, perfil).toBe('SEM_PERMISSAO')
    }
    const provisoria = await criarUsuario({ perfil: 'SUPER_ADMIN', trocarSenha: true })
    const resposta = await comoAdmin(
      'post',
      `/tv-telas/${tela.id}/codigo`,
      await emitirTokenDeAcesso(provisoria.id),
    )
    expect(resposta.status).toBe(403)

    expect(await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).toEqual(tela)
    expect(await prisma.auditoria.count()).toBe(0)
  })

  it('tela desativada: 409 com a explicação; inexistente ou excluída: 404; ID inválido: 400', async () => {
    const { tela } = await criarTelaTv({ criadoPorId: admin.id, ativa: false })
    const excluida = await criar()
    await comoAdmin('delete', `/tv-telas/${excluida.tela.id}`).expect(204)

    const desativada = await comoAdmin('post', `/tv-telas/${tela.id}/codigo`)
    expect(desativada.status).toBe(409)
    expect(desativada.body.erro).toMatchObject({
      codigo: 'CONFLITO',
      mensagem: MENSAGEM_CODIGO_DE_TELA_DESATIVADA,
    })
    for (const id of [excluida.tela.id, 999_999]) {
      const resposta = await comoAdmin('post', `/tv-telas/${id}/codigo`)
      expect(resposta.status).toBe(404)
      expect(resposta.body.erro).toMatchObject({
        codigo: 'NAO_ENCONTRADO',
        mensagem: MENSAGEM_TELA_NAO_ENCONTRADA,
      })
    }
    const invalido = await comoAdmin('post', '/tv-telas/abc/codigo')
    expect(invalido.status).toBe(400)
    expect(invalido.body.erro.detalhes.map(({ campo }: { campo: string }) => campo)).toEqual(['id'])

    expect((await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).codigoHash).toBeNull()
    expect(await prisma.auditoria.count({ where: { acao: 'geracao_de_codigo_de_tela_de_tv' } })).toBe(0)
  })

  it('a tela criada antes do código, só com o token, ganha um código e continua abrindo pelo token', async () => {
    const { tela, token } = await criarTelaTv({ nome: 'Recepção principal', criadoPorId: admin.id })
    expect((await naLista(tela.id))?.codigoExpiraEm).toBeNull()

    const codigo = await gerar(tela.id)

    expect((await naLista(tela.id))?.codigoExpiraEm).toBe(codigo.expiraEm)
    await esperarQueAbra(token)
    await esperarQueAbra(await usar(codigo.codigoDeAcesso))
    await esperarQueNaoAbra(token)
  })
})

describe('segurança', () => {
  it('depois de 10 falhas no mesmo IP, 429, mesmo com o código certo; o que dá certo não conta', async () => {
    const { tela, codigo } = await criar()
    await usar(codigo.codigoDeAcesso)
    const certo = (await gerar(tela.id)).codigoDeAcesso
    const errado = certo === '000000' ? '000001' : '000000'

    for (let vez = 0; vez < 9; vez++) await ativar(errado).expect(404)
    await ativar('123').expect(400)

    const barrada = await ativar(certo)
    expect(barrada.status).toBe(429)
    expect(barrada.body.erro).toMatchObject({
      codigo: 'LIMITE_ATINGIDO',
      mensagem: MENSAGEM_LIMITE_DA_ATIVACAO,
    })
    expect(barrada.headers['retry-after']).toBeDefined()

    // O código não foi gasto: de outro IP, ele entra.
    expect((await ativar(certo, '198.51.100.8')).status).toBe(200)
  })

  it('o código e os tokens não aparecem no banco, na auditoria, no log nem no GET /tv-telas', async () => {
    const criada = await criar()
    const outro = await gerar(criada.tela.id)
    await esperarQueNaoValha(criada.codigo.codigoDeAcesso)
    const gravada = await prisma.tvTela.findUniqueOrThrow({ where: { id: criada.tela.id } })
    const novo = await usar(outro.codigoDeAcesso)
    const lista = await comoAdmin('get', '/tv-telas').expect(200)

    // No banco, o código só em HMAC: nem o código, nem o SHA-256 dele.
    expect(gravada.codigoHash).toBe(codigoDaTela.hash(outro.codigoDeAcesso))
    expect(gravada.codigoHash).not.toBe(createHash('sha256').update(outro.codigoDeAcesso).digest('hex'))

    const auditoria = await prisma.auditoria.findMany({ orderBy: { id: 'asc' } })
    expect(auditoria.map(({ acao, entidadeId }) => [acao, entidadeId])).toEqual([
      ['criacao_de_tela_de_tv', String(criada.tela.id)],
      ['geracao_de_codigo_de_tela_de_tv', String(criada.tela.id)],
    ])
    expect(auditoria[1]!.dados).toBeNull()

    // A ativação vai para o log, com a tela.
    expect(log.linhas).toContainEqual(
      expect.objectContaining({ msg: 'tela de TV ativada por código', telaId: criada.tela.id }),
    )
    const textos = [lista.text, JSON.stringify(gravada), JSON.stringify(auditoria), log.texto()]
    for (const texto of textos) {
      for (const segredo of [criada.token, novo]) expect(texto).not.toContain(segredo)
      // O código, de 6 algarismos, poderia aparecer por acaso dentro de um hash ou de um instante: entre aspas, não.
      for (const { codigoDeAcesso } of [criada.codigo, outro])
        expect(texto).not.toContain(`"${codigoDeAcesso}"`)
    }
  })

  it('o registro de ações mostra o código gerado, com o nome da tela', async () => {
    const { tela } = await criar()
    await gerar(tela.id)

    const { body } = await comoAdmin('get', '/auditoria?acao=geracao_de_codigo_de_tela_de_tv').expect(200)

    expect(body.data).toHaveLength(1)
    expect(body.data[0]).toMatchObject({
      acao: 'geracao_de_codigo_de_tela_de_tv',
      autor: { id: admin.id },
      alvo: { nome: 'Recepção principal' },
      mudancas: [],
    })
  })
})
