import request from 'supertest'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import type { Prisma } from '../../src/generated/prisma/client'
import { MENSAGEM_ACAO_INVALIDA } from '../../src/modules/auditoria/auditoria.schemas'
import { authService } from '../../src/modules/auth/auth.service'
import { MENSAGENS_DOS_FILTROS } from '../../src/shared/http/filtros-do-painel'
import { POR_PAGINA_PADRAO } from '../../src/shared/http/pagination'
import { MENSAGEM_FORA_DO_SETOR } from '../../src/shared/security/acesso'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarCategoria } from '../factories/categorias'
import { criarResposta } from '../factories/respostas'
import { criarSetor } from '../factories/setores'
import { criarTelaTv } from '../factories/telas-tv'
import { criarTurno } from '../factories/turnos'
import { criarUsuario, type DadosDoUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer, entrar } from '../helpers/sessao'

const app = createApp()

type Query = Record<string, string | number>

/** Um instante por linha gravada à mão, um minuto depois do anterior, para a ordem não depender do relógio. */
let relogio = 0

beforeEach(async () => {
  await limparBanco()
  relogio = Date.parse('2026-11-10T12:00:00.000Z')
})

afterEach(() => {
  vi.restoreAllMocks()
})

afterAll(async () => {
  await prisma.$disconnect()
})

interface AcaoRegistrada {
  id: number
  criadoEm: string
  acao: string
  autor: { id: number; nome: string; perfil: string } | null
  alvo: { tipo: string; id: number; nome: string | null } | null
  setores: { id: number; nome: string }[]
  mudancas: { campo: string; antes: unknown; depois: unknown }[]
  exportacao: unknown
  ip?: string | null
}
interface Lista {
  data: AcaoRegistrada[]
  meta: { pagina: number; porPagina: number; total: number }
}
interface ErroDaApi {
  codigo: string
  mensagem: string
  detalhes: { campo: string; mensagem: string }[]
}

/** Cria o usuário e devolve ele e um token de acesso, assinado pela API, sem passar pelo login (que é auditado). */
async function entrarComo(dados: DadosDoUsuario = {}) {
  const usuario = await criarUsuario(dados)
  return { usuario, token: await emitirTokenDeAcesso(usuario.id) }
}

function pedirRegistro(query: Query, token?: string) {
  const pedido = request(app).get('/api/v1/auditoria').query(query)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

function pedirPessoas(token?: string) {
  const pedido = request(app).get('/api/v1/auditoria/pessoas')
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

async function listar(query: Query, token: string): Promise<Lista> {
  const resposta = await pedirRegistro(query, token)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  return resposta.body as Lista
}

/** Só os IDs das ações da lista, na ordem em que vieram. */
async function idsDoRegistro(query: Query, token: string): Promise<number[]> {
  return (await listar(query, token)).data.map(({ id }) => id)
}

function erroDe(resposta: request.Response): ErroDaApi {
  return (resposta.body as { erro: ErroDaApi }).erro
}

/** Uma linha gravada direto no banco, como a API grava: um login, se o teste não pedir outra ação. */
async function gravar({
  criadoEm,
  ...linha
}: Omit<Prisma.AuditoriaUncheckedCreateInput, 'acao' | 'entidade' | 'criadoEm'> & {
  usuarioId: number
  acao?: string
  entidade?: string
  criadoEm?: string
}) {
  relogio += 60_000
  return prisma.auditoria.create({
    data: {
      acao: 'login',
      entidade: 'usuarios',
      entidadeId: String(linha.usuarioId),
      criadoEm: new Date(criadoEm ?? relogio),
      ...linha,
    },
  })
}

/** As linhas da auditoria, na ordem em que foram gravadas, só com o que a ação registrou. */
function linhasGravadas() {
  return prisma.auditoria.findMany({
    orderBy: { id: 'asc' },
    select: {
      usuarioId: true,
      acao: true,
      entidade: true,
      entidadeId: true,
      dados: true,
      setoresDaAcao: true,
      setoresDoAutor: true,
    },
  })
}

describe('acesso ao registro de ações', () => {
  it('sem login: 401 nas duas rotas', async () => {
    const lista = await pedirRegistro({})
    expect(lista.status).toBe(401)
    expect(erroDe(lista).codigo).toBe('NAO_AUTENTICADO')
    expect((await pedirPessoas()).status).toBe(401)
  })

  it.each(['OUVIDORIA', 'VISUALIZADOR'] as const)('%s: 403 nas duas rotas', async (perfil) => {
    const setor = await criarSetor()
    const { token } = await entrarComo({ perfil, setorIds: [setor.id] })

    const lista = await pedirRegistro({}, token)
    expect(lista.status).toBe(403)
    expect(erroDe(lista).codigo).toBe('SEM_PERMISSAO')
    expect((await pedirPessoas(token)).status).toBe(403)
  })

  it('com a senha provisória: 403', async () => {
    const { token } = await entrarComo({ perfil: 'SUPER_ADMIN', trocarSenha: true })

    expect((await pedirRegistro({}, token)).status).toBe(403)
    expect((await pedirPessoas(token)).status).toBe(403)
  })

  it('o Gestor que pede um setor que não é seu recebe 403; o seu, 200', async () => {
    const [raioX, laboratorio] = [await criarSetor(), await criarSetor()]
    const { token } = await entrarComo({ perfil: 'GESTOR', setorIds: [raioX.id] })

    const recusa = await pedirRegistro({ setorId: laboratorio.id }, token)
    expect(recusa.status).toBe(403)
    expect(erroDe(recusa)).toMatchObject({ codigo: 'SEM_PERMISSAO', mensagem: MENSAGEM_FORA_DO_SETOR })
    expect((await pedirRegistro({ setorId: raioX.id }, token)).status).toBe(200)
  })

  it('o Gestor sem setor recebe as listas vazias, não 403', async () => {
    const { usuario, token } = await entrarComo({ perfil: 'GESTOR' })
    await gravar({ usuarioId: usuario.id })
    const outro = await criarUsuario({ perfil: 'GESTOR' })
    await gravar({ usuarioId: outro.id })

    expect(await listar({}, token)).toEqual({
      data: [],
      meta: { pagina: 1, porPagina: POR_PAGINA_PADRAO, total: 0 },
    })
    const pessoas = await pedirPessoas(token)
    expect(pessoas.status).toBe(200)
    expect(pessoas.body).toEqual({ data: [] })
  })

  it('ler o registro não grava linha nova, e nenhuma rota edita ou apaga uma linha', async () => {
    const { usuario, token } = await entrarComo({ perfil: 'SUPER_ADMIN' })
    const linha = await gravar({ usuarioId: usuario.id })

    await listar({}, token)
    expect((await pedirPessoas(token)).status).toBe(200)

    const cliente = request(app)
    for (const metodo of ['put', 'patch', 'delete'] as const) {
      for (const caminho of ['/api/v1/auditoria', `/api/v1/auditoria/${linha.id}`]) {
        const resposta = await cliente[metodo](caminho).set('Authorization', bearer(token))
        expect(resposta.status, `${metodo} ${caminho}`).toBe(404)
      }
    }
    expect(await prisma.auditoria.findMany()).toEqual([linha])
  })
})

describe('quem vê o quê', () => {
  /**
   * O Raio-X e o Laboratório, com a Ana nos dois, o Bruno só no Laboratório e a Carla, gestora do Raio-X. O Super
   * Admin e a Ouvidoria enxergam todos os setores e não têm setor ligado.
   */
  async function cenario() {
    const [raioX, laboratorio] = [
      await criarSetor({ nome: 'Raio-X' }),
      await criarSetor({ nome: 'Laboratório' }),
    ]
    const ana = await criarUsuario({ nome: 'Ana Lima', setorIds: [raioX.id, laboratorio.id] })
    const bruno = await criarUsuario({ nome: 'Bruno Costa', setorIds: [laboratorio.id] })
    const carla = await entrarComo({ nome: 'Carla Dias', perfil: 'GESTOR', setorIds: [raioX.id] })
    const admin = await entrarComo({ nome: 'Zélia Admin', perfil: 'SUPER_ADMIN' })
    const ouvidoria = await criarUsuario({ nome: 'Otávio Ouvidoria', perfil: 'OUVIDORIA' })
    const dosDois = [raioX.id, laboratorio.id]

    const linhas = {
      loginDaAna: await gravar({ usuarioId: ana.id, setoresDoAutor: dosDois, ip: '198.51.100.7' }),
      anaNoRaioX: await gravar({
        usuarioId: ana.id,
        acao: 'alteracao_de_status_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '1',
        dados: { setorId: raioX.id, ativa: false },
        setoresDaAcao: [raioX.id],
        setoresDoAutor: dosDois,
      }),
      anaNoLaboratorio: await gravar({
        usuarioId: ana.id,
        acao: 'alteracao_de_status_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '2',
        dados: { setorId: laboratorio.id, ativa: false },
        setoresDaAcao: [laboratorio.id],
        setoresDoAutor: dosDois,
      }),
      exportacaoDosDois: await gravar({
        usuarioId: ana.id,
        acao: 'exportacao_de_resumo',
        entidade: 'respostas',
        entidadeId: null,
        dados: {
          filtros: { inicio: '2026-11-01', fim: '2026-11-30', base: 'ATENDIMENTO' },
          respostas: 0,
          comTelefones: false,
        },
        setoresDaAcao: dosDois,
        setoresDoAutor: dosDois,
      }),
      loginDoBruno: await gravar({ usuarioId: bruno.id, setoresDoAutor: [laboratorio.id] }),
      adminNoRaioX: await gravar({
        usuarioId: admin.usuario.id,
        acao: 'alteracao_de_status_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '1',
        dados: { setorId: raioX.id, ativa: true },
        setoresDaAcao: [raioX.id],
      }),
      ouvidoriaNoRaioX: await gravar({
        usuarioId: ouvidoria.id,
        acao: 'revelacao_de_telefone',
        entidade: 'contatos_retorno',
        entidadeId: '1',
        dados: { respostaId: 1, setorId: raioX.id },
        setoresDaAcao: [raioX.id],
      }),
      loginDaCarla: await gravar({ usuarioId: carla.usuario.id, setoresDoAutor: [raioX.id] }),
    }
    return { raioX, laboratorio, ana, bruno, carla, admin, ouvidoria, linhas }
  }

  it('o Super Admin vê todas as ações, da mais recente para a mais antiga, com o IP', async () => {
    const { admin, linhas } = await cenario()

    const { data, meta } = await listar({}, admin.token)

    expect(data.map(({ id }) => id)).toEqual(
      Object.values(linhas)
        .map(({ id }) => id)
        .reverse(),
    )
    expect(meta).toEqual({ pagina: 1, porPagina: POR_PAGINA_PADRAO, total: 8 })
    expect(data.at(-1)).toMatchObject({ id: linhas.loginDaAna.id, ip: '198.51.100.7' })
    for (const acao of data.slice(0, -1)) expect(acao).toHaveProperty('ip', null)
  })

  it('o Gestor vê as ações da equipe nos seus setores e as sem setor, sem o IP', async () => {
    const { carla, linhas } = await cenario()

    const { data, meta } = await listar({}, carla.token)

    // Não vê: a Ana no Laboratório, o arquivo que cobriu os dois setores, o Bruno (que não é do Raio-X) e as
    // ações do Super Admin e da Ouvidoria, mesmo no Raio-X.
    expect(data.map(({ id }) => id)).toEqual([
      linhas.loginDaCarla.id,
      linhas.anaNoRaioX.id,
      linhas.loginDaAna.id,
    ])
    expect(meta.total).toBe(3)
    for (const acao of data) expect(acao).not.toHaveProperty('ip')
  })

  it('o filtro de setor junta o escopo e o setor pedido', async () => {
    const { raioX, laboratorio, admin, carla, linhas } = await cenario()

    expect(await idsDoRegistro({ setorId: raioX.id }, carla.token)).toEqual([linhas.anaNoRaioX.id])
    expect(await idsDoRegistro({ setorId: laboratorio.id }, admin.token)).toEqual([
      linhas.exportacaoDosDois.id,
      linhas.anaNoLaboratorio.id,
    ])
  })

  it('a lista de quem fez traz só as pessoas que aparecem no que a pessoa pode ver, em ordem alfabética', async () => {
    const { ana, bruno, carla, admin, ouvidoria } = await cenario()
    await criarUsuario({ nome: 'Abel Sem Ação', setorIds: [] })

    const doAdmin = await pedirPessoas(admin.token)
    expect(doAdmin.status).toBe(200)
    expect(doAdmin.body.data).toEqual([
      { id: ana.id, nome: 'Ana Lima' },
      { id: bruno.id, nome: 'Bruno Costa' },
      { id: carla.usuario.id, nome: 'Carla Dias' },
      { id: ouvidoria.id, nome: 'Otávio Ouvidoria' },
      { id: admin.usuario.id, nome: 'Zélia Admin' },
    ])
    expect((await pedirPessoas(carla.token)).body.data).toEqual([
      { id: ana.id, nome: 'Ana Lima' },
      { id: carla.usuario.id, nome: 'Carla Dias' },
    ])
  })

  it('quem sai do setor continua nas ações de antes e some das de depois', async () => {
    const [raioX, laboratorio] = [await criarSetor(), await criarSetor()]
    const ana = await criarUsuario({ perfil: 'VISUALIZADOR', setorIds: [raioX.id] })
    const carla = await entrarComo({ perfil: 'GESTOR', setorIds: [raioX.id] })
    const admin = await entrarComo({ perfil: 'SUPER_ADMIN' })

    await entrar(app, ana.email)
    await request(app)
      .put(`/api/v1/usuarios/${ana.id}/setores`)
      .set('Authorization', bearer(admin.token))
      .send({ setorIds: [laboratorio.id] })
      .expect(204)
    await entrar(app, ana.email)

    const [antes, depois] = await prisma.auditoria.findMany({
      where: { usuarioId: ana.id },
      orderBy: { id: 'asc' },
    })
    expect(await idsDoRegistro({}, carla.token)).toEqual([antes!.id])
    expect(await idsDoRegistro({ usuarioId: ana.id }, admin.token)).toEqual([depois!.id, antes!.id])
  })
})

describe('filtros, ordem e paginação', () => {
  it('pagina da ação mais recente para a mais antiga; no mesmo instante, a de ID maior primeiro', async () => {
    const { usuario, token } = await entrarComo({ perfil: 'SUPER_ADMIN' })
    const mesmoInstante = '2026-11-12T15:00:00.000Z'
    const primeira = await gravar({ usuarioId: usuario.id, criadoEm: mesmoInstante })
    const segunda = await gravar({ usuarioId: usuario.id, criadoEm: mesmoInstante })
    const antiga = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-01T15:00:00.000Z' })
    const recente = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-20T15:00:00.000Z' })

    expect(await idsDoRegistro({}, token)).toEqual([recente.id, segunda.id, primeira.id, antiga.id])
    const pagina = await listar({ pagina: 2, porPagina: 3 }, token)
    expect(pagina.data.map(({ id }) => id)).toEqual([antiga.id])
    expect(pagina.meta).toEqual({ pagina: 2, porPagina: 3, total: 4 })
  })

  it('o período usa os dias de Brasília, com o início e o fim incluídos', async () => {
    const { usuario, token } = await entrarComo({ perfil: 'SUPER_ADMIN' })
    // 23h59 do dia 9 e 0h do dia 10 em Brasília (UTC−3); depois, 23h59 do dia 10 e 0h do dia 11.
    const noDia9 = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-10T02:59:59.999Z' })
    const inicioDoDia10 = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-10T03:00:00.000Z' })
    const fimDoDia10 = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-11T02:59:59.999Z' })
    const noDia11 = await gravar({ usuarioId: usuario.id, criadoEm: '2026-11-11T03:00:00.000Z' })

    expect(await idsDoRegistro({ inicio: '2026-11-10', fim: '2026-11-10' }, token)).toEqual([
      fimDoDia10.id,
      inicioDoDia10.id,
    ])
    expect(await idsDoRegistro({ inicio: '2026-11-11' }, token)).toEqual([noDia11.id])
    expect(await idsDoRegistro({ fim: '2026-11-09' }, token)).toEqual([noDia9.id])
  })

  it('filtra por quem fez e pela ação', async () => {
    const { usuario: admin, token } = await entrarComo({ perfil: 'SUPER_ADMIN' })
    const ana = await criarUsuario()
    const loginDaAna = await gravar({ usuarioId: ana.id })
    const trocaDaAna = await gravar({ usuarioId: ana.id, acao: 'troca_de_senha' })
    const loginDoAdmin = await gravar({ usuarioId: admin.id })

    expect(await idsDoRegistro({ usuarioId: ana.id }, token)).toEqual([trocaDaAna.id, loginDaAna.id])
    expect(await idsDoRegistro({ acao: 'login' }, token)).toEqual([loginDoAdmin.id, loginDaAna.id])
    expect(await idsDoRegistro({ acao: 'login', usuarioId: ana.id }, token)).toEqual([loginDaAna.id])
  })

  const PEDIDOS_INVALIDOS: [caso: string, query: Query, campo: string, mensagem: unknown][] = [
    ['uma ação que não existe', { acao: 'apagar_tudo' }, 'acao', MENSAGEM_ACAO_INVALIDA],
    ['uma data fora do formato', { inicio: '10/11/2026' }, 'inicio', MENSAGENS_DOS_FILTROS.data],
    [
      'o fim antes do início',
      { inicio: '2026-11-10', fim: '2026-11-09' },
      'fim',
      MENSAGENS_DOS_FILTROS.periodo,
    ],
    ['uma pessoa que não é um ID', { usuarioId: 'ana' }, 'usuarioId', expect.any(String)],
    ['um setor que não é um ID', { setorId: '0' }, 'setorId', expect.any(String)],
    ['mais de 100 por página', { porPagina: 101 }, 'porPagina', expect.any(String)],
  ]

  it.each(PEDIDOS_INVALIDOS)('recusa %s com 400', async (_caso, query, campo, mensagem) => {
    const { token } = await entrarComo({ perfil: 'SUPER_ADMIN' })

    const resposta = await pedirRegistro(query, token)

    expect(resposta.status).toBe(400)
    expect(erroDe(resposta)).toMatchObject({ codigo: 'VALIDACAO', detalhes: [{ campo, mensagem }] })
  })
})

describe('o que cada linha traz', () => {
  it('quem fez, sobre o quê, os setores e o que mudou, com os nomes de hoje no lugar dos IDs', async () => {
    const admin = await entrarComo({ nome: 'Zélia Admin', perfil: 'SUPER_ADMIN' })
    const laboratorio = await criarSetor({ nome: 'Laboratório' })
    const ana = await criarUsuario({ nome: 'Ana Lima', setorIds: [laboratorio.id] })
    const categoria = await criarCategoria({ nome: 'Atendimento' })
    const comoAdmin = (pedido: request.Test) => pedido.set('Authorization', bearer(admin.token))

    const setor = (
      await comoAdmin(request(app).post('/api/v1/setores'))
        .send({ nome: 'Raio-X', slug: 'raio-x' })
        .expect(201)
    ).body.data as { id: number }
    await comoAdmin(request(app).patch(`/api/v1/setores/${setor.id}`))
      .send({ nome: 'Raio-X Central' })
      .expect(200)
    const pergunta = (
      await comoAdmin(request(app).post(`/api/v1/setores/${setor.id}/perguntas`))
        .send({ texto: 'O exame foi bem explicado?', categoriaId: categoria.id, tipo: 'ESCALA_1_5' })
        .expect(201)
    ).body.data as { id: number }
    await comoAdmin(request(app).put(`/api/v1/usuarios/${ana.id}/setores`))
      .send({ setorIds: [setor.id, laboratorio.id] })
      .expect(204)
    const resposta = await criarResposta({
      setorId: setor.id,
      dataAtendimento: '2026-11-20',
      contato: { telefone: '(51) 99999-0042' },
    })
    await comoAdmin(request(app).get('/api/v1/exportacoes/resumo.xlsx'))
      .query({ inicio: '2026-11-01', fim: '2026-11-30', base: 'ATENDIMENTO', setorId: setor.id })
      .expect(200)
    const pedido = await prisma.contatoRetorno.findUniqueOrThrow({ where: { respostaId: resposta.id } })
    await comoAdmin(request(app).post(`/api/v1/contatos/${pedido.id}/revelar-telefone`)).expect(200)

    const { data } = await listar({}, admin.token)

    const autor = { id: admin.usuario.id, nome: 'Zélia Admin', perfil: 'SUPER_ADMIN' }
    const raioX = { id: setor.id, nome: 'Raio-X Central' }
    const semExportacao = { autor, exportacao: null }
    expect(data.map(({ id: _id, criadoEm: _criadoEm, ip: _ip, ...acao }) => acao).reverse()).toEqual([
      {
        ...semExportacao,
        acao: 'criacao_de_setor',
        alvo: { tipo: 'setor', ...raioX },
        setores: [raioX],
        // O que foi gravado no momento; o nome do alvo e dos setores é o de hoje.
        mudancas: [
          { campo: 'nome', antes: null, depois: 'Raio-X' },
          { campo: 'slug', antes: null, depois: 'raio-x' },
        ],
      },
      {
        ...semExportacao,
        acao: 'edicao_de_setor',
        alvo: { tipo: 'setor', ...raioX },
        setores: [raioX],
        mudancas: [{ campo: 'nome', antes: 'Raio-X', depois: 'Raio-X Central' }],
      },
      {
        ...semExportacao,
        acao: 'criacao_de_pergunta',
        alvo: { tipo: 'pergunta', id: pergunta.id, nome: 'O exame foi bem explicado?' },
        setores: [raioX],
        mudancas: [
          { campo: 'texto', antes: null, depois: 'O exame foi bem explicado?' },
          { campo: 'categoria', antes: null, depois: 'Atendimento' },
          { campo: 'tipo', antes: null, depois: 'ESCALA_1_5' },
        ],
      },
      {
        ...semExportacao,
        acao: 'alteracao_de_setores_do_usuario',
        alvo: { tipo: 'usuario', id: ana.id, nome: 'Ana Lima' },
        setores: [{ id: laboratorio.id, nome: 'Laboratório' }, raioX],
        mudancas: [{ campo: 'setores', antes: ['Laboratório'], depois: ['Laboratório', 'Raio-X Central'] }],
      },
      {
        autor,
        acao: 'exportacao_de_resumo',
        alvo: null,
        setores: [raioX],
        mudancas: [],
        exportacao: {
          filtros: {
            inicio: '2026-11-01',
            fim: '2026-11-30',
            base: 'ATENDIMENTO',
            setor: raioX,
            turno: null,
            canal: null,
          },
          respostas: 1,
          comTelefones: false,
          telefones: null,
        },
      },
      {
        ...semExportacao,
        acao: 'revelacao_de_telefone',
        alvo: { tipo: 'resposta', id: resposta.id, nome: null },
        setores: [raioX],
        mudancas: [],
      },
    ])
    // Nenhum número de telefone no registro, nem os 4 últimos dígitos.
    expect(JSON.stringify(data)).not.toMatch(/9999|0042/)
  })
})

describe('as ações novas vão para o registro', () => {
  async function comoSuperAdmin() {
    const admin = await entrarComo({ perfil: 'SUPER_ADMIN' })
    const enviar = (metodo: 'post' | 'patch' | 'delete', caminho: string, corpo: object = {}) =>
      request(app)[metodo](`/api/v1${caminho}`).set('Authorization', bearer(admin.token)).send(corpo)
    return { id: admin.usuario.id, enviar }
  }

  it('setores: criação, edição e situação, com o setor da ação; o pedido que não muda nada não grava', async () => {
    const admin = await comoSuperAdmin()

    const { id } = (await admin.enviar('post', '/setores', { nome: 'Raio-X', slug: 'raio-x' }).expect(201))
      .body.data as { id: number }
    await admin
      .enviar('patch', `/setores/${id}`, { nome: 'Raio-X Central', descricao: 'Exames de imagem' })
      .expect(200)
    await admin.enviar('patch', `/setores/${id}`, { nome: 'Raio-X Central' }).expect(200)
    await admin.enviar('patch', `/setores/${id}/status`, { ativo: false }).expect(204)
    await admin.enviar('patch', `/setores/${id}/status`, { ativo: false }).expect(204)

    const linha = {
      usuarioId: admin.id,
      entidade: 'setores',
      entidadeId: String(id),
      setoresDaAcao: [id],
      setoresDoAutor: [],
    }
    expect(await linhasGravadas()).toEqual([
      { ...linha, acao: 'criacao_de_setor', dados: { nome: 'Raio-X', slug: 'raio-x', descricao: null } },
      {
        ...linha,
        acao: 'edicao_de_setor',
        dados: {
          antes: { nome: 'Raio-X', slug: 'raio-x', descricao: null },
          depois: { nome: 'Raio-X Central', slug: 'raio-x', descricao: 'Exames de imagem' },
        },
      },
      { ...linha, acao: 'alteracao_de_status_de_setor', dados: { ativo: false } },
    ])
  })

  it('categorias: criação e edição, sem setor', async () => {
    const admin = await comoSuperAdmin()

    const { id } = (await admin.enviar('post', '/categorias', { nome: 'Limpeza' }).expect(201)).body.data as {
      id: number
    }
    await admin.enviar('patch', `/categorias/${id}`, { nome: 'Higiene', ativa: false }).expect(200)
    await admin.enviar('patch', `/categorias/${id}`, { ativa: false }).expect(200)

    const linha = {
      usuarioId: admin.id,
      entidade: 'categorias',
      entidadeId: String(id),
      setoresDaAcao: [],
      setoresDoAutor: [],
    }
    expect(await linhasGravadas()).toEqual([
      { ...linha, acao: 'criacao_de_categoria', dados: { nome: 'Limpeza' } },
      {
        ...linha,
        acao: 'edicao_de_categoria',
        dados: { antes: { nome: 'Limpeza', ativa: true }, depois: { nome: 'Higiene', ativa: false } },
      },
    ])
  })

  it('turnos: criação e edição, sem setor', async () => {
    const admin = await comoSuperAdmin()
    const manha = { nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00' }
    const noite = { nome: 'Noite', horaInicio: '19:00', horaFim: '07:00' }

    const { id } = (await admin.enviar('post', '/turnos', manha).expect(201)).body.data as { id: number }
    await admin.enviar('patch', `/turnos/${id}`, noite).expect(200)
    await admin.enviar('patch', `/turnos/${id}`, noite).expect(200)

    const linha = {
      usuarioId: admin.id,
      entidade: 'turnos',
      entidadeId: String(id),
      setoresDaAcao: [],
      setoresDoAutor: [],
    }
    expect(await linhasGravadas()).toEqual([
      { ...linha, acao: 'criacao_de_turno', dados: manha },
      { ...linha, acao: 'edicao_de_turno', dados: { antes: manha, depois: noite } },
    ])
  })

  it('telas de TV: criação e situação, sem o token', async () => {
    const admin = await comoSuperAdmin()

    const criada = (await admin.enviar('post', '/tv-telas', { nome: 'Recepção principal' }).expect(201)).body
      .data as { tela: { id: number }; token: string }
    const { id } = criada.tela
    await admin.enviar('patch', `/tv-telas/${id}/status`, { ativa: false }).expect(204)
    await admin.enviar('patch', `/tv-telas/${id}/status`, { ativa: false }).expect(204)

    const linhas = await linhasGravadas()
    const linha = {
      usuarioId: admin.id,
      entidade: 'tv_telas',
      entidadeId: String(id),
      setoresDaAcao: [],
      setoresDoAutor: [],
    }
    expect(linhas).toEqual([
      { ...linha, acao: 'criacao_de_tela_de_tv', dados: { nome: 'Recepção principal' } },
      { ...linha, acao: 'alteracao_de_status_de_tela_de_tv', dados: { ativa: false } },
    ])
    expect(JSON.stringify(linhas)).not.toContain(criada.token)
  })

  it('telas de TV: a exclusão guarda o que a tela era, e o registro continua com o nome dela', async () => {
    const admin = await comoSuperAdmin()
    const { tela } = await criarTelaTv({
      nome: 'Recepção principal',
      ativa: false,
      ultimoAcessoEm: '2026-11-24T14:55:02.318Z',
      criadoPorId: admin.id,
    })
    const corredor = await criarTelaTv({ nome: 'Corredor', criadoPorId: admin.id })
    await admin.enviar('patch', `/tv-telas/${tela.id}/status`, { ativa: true }).expect(204)
    await admin.enviar('delete', `/tv-telas/${tela.id}`).expect(204)
    await admin.enviar('patch', `/tv-telas/${corredor.tela.id}/status`, { ativa: false }).expect(204)
    // Uma linha de exclusão de outra tela, gravada sem o nome: o alvo fica sem nome, e a consulta não quebra.
    await gravar({
      usuarioId: admin.id,
      acao: 'exclusao_de_tela_de_tv',
      entidade: 'tv_telas',
      entidadeId: '999',
      dados: {},
    })

    const linha = { usuarioId: admin.id, entidade: 'tv_telas', setoresDaAcao: [], setoresDoAutor: [] }
    expect((await linhasGravadas()).slice(0, 2)).toEqual([
      {
        ...linha,
        entidadeId: String(tela.id),
        acao: 'alteracao_de_status_de_tela_de_tv',
        dados: { ativa: true },
      },
      {
        ...linha,
        entidadeId: String(tela.id),
        acao: 'exclusao_de_tela_de_tv',
        dados: {
          nome: 'Recepção principal',
          ativa: true,
          criadoEm: tela.criadoEm.toISOString(),
          ultimoAcessoEm: '2026-11-24T14:55:02.318Z',
        },
      },
    ])

    const token = await emitirTokenDeAcesso(admin.id)
    const { data } = await listar({}, token)
    const recepcao = { tipo: 'tela_de_tv', id: tela.id, nome: 'Recepção principal' }
    // Da mais recente para a mais antiga; a linha gravada à mão é de novembro e fica por último.
    expect(data.map(({ acao, alvo, mudancas }) => ({ acao, alvo, mudancas }))).toEqual([
      {
        acao: 'alteracao_de_status_de_tela_de_tv',
        alvo: { tipo: 'tela_de_tv', id: corredor.tela.id, nome: 'Corredor' },
        mudancas: [{ campo: 'ativa', antes: true, depois: false }],
      },
      { acao: 'exclusao_de_tela_de_tv', alvo: recepcao, mudancas: [] },
      {
        acao: 'alteracao_de_status_de_tela_de_tv',
        alvo: recepcao,
        mudancas: [{ campo: 'ativa', antes: false, depois: true }],
      },
      { acao: 'exclusao_de_tela_de_tv', alvo: { tipo: 'tela_de_tv', id: 999, nome: null }, mudancas: [] },
    ])
    expect((await listar({ acao: 'exclusao_de_tela_de_tv' }, token)).meta.total).toBe(2)
  })

  it('sugestões: a do comentário vale para todos os setores, sem alvo, e a da pergunta entra na edição, só com as listas que mudaram', async () => {
    const raioX = await criarSetor({ nome: 'Raio-X' })
    const laboratorio = await criarSetor({ nome: 'Laboratório' })
    const categoria = await criarCategoria({ nome: 'Recepção' })
    const admin = await entrarComo({ perfil: 'SUPER_ADMIN' })
    const gestor = await entrarComo({ perfil: 'GESTOR', setorIds: [raioX.id] })
    const doLaboratorio = await entrarComo({ perfil: 'GESTOR', setorIds: [laboratorio.id] })
    const enviar = (token: string, metodo: 'post' | 'patch' | 'put', caminho: string, corpo: object) =>
      request(app)[metodo](`/api/v1${caminho}`).set('Authorization', bearer(token)).send(corpo)
    const vazias = { ELOGIO: [], RECLAMACAO: [], SUGESTAO: [], OUTRO: [] }

    await enviar(admin.token, 'put', '/sugestoes-do-comentario', {
      ...vazias,
      ELOGIO: ['A equipe foi atenciosa'],
    }).expect(200)
    await enviar(admin.token, 'put', '/sugestoes-do-comentario', {
      ...vazias,
      ELOGIO: ['A equipe foi atenciosa'],
      RECLAMACAO: ['Esperei muito tempo'],
    }).expect(200)
    const pergunta = { texto: 'Como foi a recepção?', categoriaId: categoria.id, tipo: 'ESCALA_1_5' }
    const { id } = (
      await enviar(gestor.token, 'post', `/setores/${raioX.id}/perguntas`, {
        ...pergunta,
        sugestoes: ['Demorou'],
      }).expect(201)
    ).body.data as { id: number }
    await enviar(gestor.token, 'patch', `/perguntas/${id}`, {
      ...pergunta,
      sugestoes: ['Demorou', 'Faltou informação'],
    }).expect(200)

    const { data } = await listar({}, admin.token)
    const alvoDaPergunta = { tipo: 'pergunta', id, nome: 'Como foi a recepção?' }
    expect(data.map(({ acao, alvo, setores, mudancas }) => ({ acao, alvo, setores, mudancas }))).toEqual([
      {
        acao: 'edicao_de_pergunta',
        alvo: alvoDaPergunta,
        setores: [{ id: raioX.id, nome: 'Raio-X' }],
        mudancas: [{ campo: 'sugestoes', antes: ['Demorou'], depois: ['Demorou', 'Faltou informação'] }],
      },
      {
        acao: 'criacao_de_pergunta',
        alvo: alvoDaPergunta,
        setores: [{ id: raioX.id, nome: 'Raio-X' }],
        // As opções, `null` na escala, não entram.
        mudancas: [
          { campo: 'texto', antes: null, depois: 'Como foi a recepção?' },
          { campo: 'categoria', antes: null, depois: 'Recepção' },
          { campo: 'tipo', antes: null, depois: 'ESCALA_1_5' },
          { campo: 'sugestoes', antes: null, depois: ['Demorou'] },
        ],
      },
      {
        acao: 'edicao_de_sugestoes_do_comentario',
        alvo: null,
        setores: [],
        mudancas: [{ campo: 'sugestoesDeReclamacao', antes: [], depois: ['Esperei muito tempo'] }],
      },
      {
        acao: 'edicao_de_sugestoes_do_comentario',
        alvo: null,
        setores: [],
        mudancas: [{ campo: 'sugestoesDeElogio', antes: [], depois: ['A equipe foi atenciosa'] }],
      },
    ])
    expect((await listar({ acao: 'edicao_de_sugestoes_do_comentario' }, admin.token)).meta.total).toBe(2)
    // O gestor vê o que fez no Raio-X; o de outro setor, nada.
    expect((await listar({}, gestor.token)).meta.total).toBe(2)
    expect((await listar({}, doLaboratorio.token)).meta.total).toBe(0)
  })

  it('a mudança recusada não grava linha', async () => {
    const admin = await comoSuperAdmin()
    await criarSetor({ slug: 'raio-x' })
    const outro = await criarSetor()

    await admin.enviar('post', '/setores', { nome: 'Outro Raio-X', slug: 'raio-x' }).expect(409)
    await admin.enviar('patch', `/setores/${outro.id}`, { slug: 'raio-x' }).expect(409)
    await admin
      .enviar('patch', '/turnos/999', { nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00' })
      .expect(404)

    expect(await linhasGravadas()).toEqual([])
  })

  it('se a linha não pode ser gravada, a mudança é desfeita', async () => {
    const [categoria, turno, { tela }] = [
      await criarCategoria({ nome: 'Limpeza' }),
      await criarTurno(),
      await criarTelaTv(),
    ]
    const admin = await comoSuperAdmin()
    // Quem está logado some do banco no meio do caminho: a linha da auditoria, com o autor, não entra.
    const autenticar = authService.autenticar.bind(authService)
    vi.spyOn(authService, 'autenticar').mockImplementation(async (token) => ({
      ...(await autenticar(token)),
      id: 2_000_000_000,
    }))

    await admin.enviar('post', '/setores', { nome: 'Raio-X', slug: 'raio-x' }).expect(500)
    await admin.enviar('patch', `/categorias/${categoria.id}`, { nome: 'Higiene' }).expect(500)
    await admin
      .enviar('patch', `/turnos/${turno.id}`, { nome: 'Noite', horaInicio: '19:00', horaFim: '07:00' })
      .expect(500)
    await admin.enviar('patch', `/tv-telas/${tela.id}/status`, { ativa: false }).expect(500)
    await admin.enviar('delete', `/tv-telas/${tela.id}`).expect(500)

    expect(await prisma.setor.count()).toBe(0)
    expect(await prisma.categoria.findUniqueOrThrow({ where: { id: categoria.id } })).toEqual(categoria)
    expect(await prisma.turno.findUniqueOrThrow({ where: { id: turno.id } })).toEqual(turno)
    expect(await prisma.tvTela.findUniqueOrThrow({ where: { id: tela.id } })).toEqual(tela)
    expect(await linhasGravadas()).toEqual([])
  })
})
