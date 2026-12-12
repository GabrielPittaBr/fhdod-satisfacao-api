import JSZip from 'jszip'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import { authService } from '../../src/modules/auth/auth.service'
import { contatosRepository } from '../../src/modules/contatos/contatos.repository'
import {
  MENSAGEM_PEDIDO_NAO_ENCONTRADO,
  MENSAGEM_STATUS_DO_FILTRO,
  MENSAGENS_DO_ATENDIMENTO,
  MENSAGENS_DO_CORPO,
  MENSAGENS_DO_DESFECHO,
} from '../../src/modules/contatos/contatos.schemas'
import type { Perfil } from '../../src/shared/constants/perfis'
import type { Permissao } from '../../src/shared/constants/permissoes'
import { TEXTO_DO_RETORNO_MAXIMO } from '../../src/shared/constants/status-de-retorno'
import { MENSAGENS_DOS_FILTROS } from '../../src/shared/http/filtros-do-painel'
import { POR_PAGINA_PADRAO } from '../../src/shared/http/pagination'
import { MENSAGEM_FORA_DO_SETOR } from '../../src/shared/security/acesso'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarResposta, type DadosDaResposta } from '../factories/respostas'
import { criarSetor } from '../factories/setores'
import { criarTelaTv } from '../factories/telas-tv'
import { criarUsuario, type DadosDoUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { criarLoggerDeTeste } from '../helpers/logger-de-teste'
import { lerPdf } from '../helpers/pdf'
import { bearer } from '../helpers/sessao'

const app = createApp()

type Query = Record<string, string | number | boolean>

beforeEach(async () => {
  await limparBanco()
})

afterAll(async () => {
  await prisma.$disconnect()
})

interface PedidoRetorno {
  id: number
  respostaId: number
  setor: string
  dataAtendimento: string
  nps: number
  classificacao: string
  comentario: { tipo: string; texto: string } | null
  telefoneMascarado: string
  consentimentoEm: string
  status: string
  responsavel: { id: number; nome: string } | null
  assumidoEm: string | null
  ligacoes: number
  ultimaLigacao: { resultado: string; em: string } | null
  encerramento: { desfecho: string; mensagem: string; em: string; por: { id: number; nome: string } } | null
}
interface PedidoComHistorico extends PedidoRetorno {
  historico: {
    evento: string
    statusAnterior: string
    statusNovo: string
    resultado: string | null
    observacao: string | null
    usuario: { id: number; nome: string }
    em: string
  }[]
}
interface Lista {
  data: PedidoRetorno[]
  meta: { pagina: number; porPagina: number; total: number }
}
interface ErroDaApi {
  codigo: string
  mensagem: string
  detalhes: { campo: string; mensagem: string }[]
}

/** Cria o usuário e devolve o ID e um token de acesso dele, assinado pela API. */
async function entrarComo(dados: DadosDoUsuario = {}) {
  const usuario = await criarUsuario(dados)
  return { usuarioId: usuario.id, token: await emitirTokenDeAcesso(usuario.id) }
}

async function tokenDe(dados: DadosDoUsuario = {}) {
  return (await entrarComo(dados)).token
}

function pedirLista(query: Query, token?: string) {
  const pedido = request(app).get('/api/v1/contatos').query(query)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

function pedirTelefone(id: number | string, token?: string) {
  const pedido = request(app).post(`/api/v1/contatos/${id}/revelar-telefone`)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

async function listar(query: Query, token: string): Promise<Lista> {
  const resposta = await pedirLista(query, token)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  return resposta.body as Lista
}

/** Só os IDs das respostas da lista, na ordem em que vieram. */
async function respostasDaLista(query: Query, token: string): Promise<number[]> {
  return (await listar(query, token)).data.map(({ respostaId }) => respostaId)
}

function erroDe(resposta: request.Response): ErroDaApi {
  return (resposta.body as { erro: ErroDaApi }).erro
}

/** Uma resposta com pedido de retorno, atendida em 10/11 e enviada às 12h (UTC) do dia pedido. */
function pedirRetorno(
  setorId: number,
  telefone: string,
  dia = '2026-11-10',
  dados: Omit<DadosDaResposta, 'setorId' | 'contato'> = {},
) {
  return criarResposta({
    setorId,
    dataAtendimento: '2026-11-10',
    enviadoEm: `${dia}T12:00:00.000Z`,
    contato: { telefone },
    ...dados,
  })
}

/** O pedido de retorno de uma resposta, como está no banco. */
function pedidoDe(respostaId: number) {
  return prisma.contatoRetorno.findUniqueOrThrow({ where: { respostaId } })
}

/** Dá as permissões dos contatos a quem está logado, como faria uma mudança no mapa de permissões. */
function darPermissoes(...permissoes: Permissao[]) {
  const autenticar = authService.autenticar.bind(authService)
  vi.spyOn(authService, 'autenticar').mockImplementation(async (token) => {
    const usuario = await autenticar(token)
    return { ...usuario, permissoes: [...usuario.permissoes, ...permissoes] }
  })
}

type Acao = 'assumir' | 'ligacoes' | 'devolver' | 'encerrar'

/** Chama uma ação do atendimento, com o corpo, se houver. */
function agir(id: number | string, acao: Acao, token?: string, corpo?: object) {
  const pedido = request(app).post(`/api/v1/contatos/${id}/${acao}`)
  if (token) void pedido.set('Authorization', bearer(token))
  return corpo ? pedido.send(corpo) : pedido
}

/** Chama uma ação que tem de dar certo e devolve o pedido como ficou. */
async function fazer(id: number, acao: Acao, token: string, corpo?: object): Promise<PedidoRetorno> {
  const resposta = await agir(id, acao, token, corpo)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  return (resposta.body as { data: PedidoRetorno }).data
}

function pedirDetalhe(id: number | string, token?: string) {
  const pedido = request(app).get(`/api/v1/contatos/${id}`)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

async function detalhe(id: number, token: string): Promise<PedidoComHistorico> {
  const resposta = await pedirDetalhe(id, token)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
  return (resposta.body as { data: PedidoComHistorico }).data
}

/** Um pedido novo num setor, com a Maria e o João, da Ouvidoria, e a Ana, Super Admin, já logados. */
async function cenario() {
  const setor = await criarSetor({ nome: 'Pronto Atendimento', slug: 'pronto-atendimento' })
  const resposta = await pedirRetorno(setor.id, '(51) 99999-0042')
  const { id } = await pedidoDe(resposta.id)
  return {
    setor,
    resposta,
    id,
    maria: await entrarComo({ nome: 'Maria Souza', perfil: 'OUVIDORIA' }),
    joao: await entrarComo({ nome: 'João Pereira', perfil: 'OUVIDORIA' }),
    ana: await entrarComo({ nome: 'Ana Admin', perfil: 'SUPER_ADMIN' }),
  }
}

/** Confere o 409 com a mensagem, e que nada mudou no banco: o pedido, o histórico e a auditoria. */
async function recusa409(id: number, mensagem: string, chamada: () => request.Test) {
  const estado = async () => ({
    pedido: await prisma.contatoRetorno.findUniqueOrThrow({ where: { id } }),
    historico: await prisma.contatoHistorico.count(),
    auditoria: await prisma.auditoria.count(),
  })
  const antes = await estado()
  const resposta = await chamada()
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(409)
  expect(erroDe(resposta)).toMatchObject({ codigo: 'CONFLITO', mensagem })
  expect(await estado()).toEqual(antes)
}

/** Confere o 400 com os detalhes, e que nada foi gravado no histórico. */
async function recusa400(detalhes: ErroDaApi['detalhes'], chamada: () => request.Test) {
  const antes = await prisma.contatoHistorico.count()
  const resposta = await chamada()
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(400)
  expect(erroDe(resposta).detalhes).toEqual(detalhes)
  expect(await prisma.contatoHistorico.count()).toBe(antes)
}

const CONVERSA = 'Perguntou do horário de visitas.'
const MENSAGEM = 'Paciente atendido. Explicamos o horário de visitas e ele agradeceu o retorno.'

describe('acesso aos pedidos de retorno', () => {
  const ACOES: Acao[] = ['assumir', 'ligacoes', 'devolver', 'encerrar']

  it('sem login: 401 em todas as rotas', async () => {
    const lista = await pedirLista({})
    expect(lista.status).toBe(401)
    expect(erroDe(lista).codigo).toBe('NAO_AUTENTICADO')
    expect((await pedirTelefone(1)).status).toBe(401)
    expect((await pedirDetalhe(1)).status).toBe(401)
    for (const acao of ACOES) expect((await agir(1, acao, undefined, {})).status).toBe(401)
  })

  it('com a senha provisória: 403', async () => {
    const token = await tokenDe({ perfil: 'SUPER_ADMIN', trocarSenha: true })

    expect((await pedirLista({}, token)).status).toBe(403)
    expect((await pedirTelefone(1, token)).status).toBe(403)
    expect((await pedirDetalhe(1, token)).status).toBe(403)
    for (const acao of ACOES) expect((await agir(1, acao, token, {})).status).toBe(403)
  })

  it.each(['GESTOR', 'VISUALIZADOR'] as Perfil[])(
    'o %s não tem as permissões dos contatos: 403 em todas as rotas, mesmo no seu setor, e nada é gravado',
    async (perfil) => {
      const setor = await criarSetor()
      const resposta = await pedirRetorno(setor.id, '(51) 99999-0042')
      const pedido = await pedidoDe(resposta.id)
      const token = await tokenDe({ perfil, setorIds: [setor.id] })

      const recusas = [
        await pedirLista({}, token),
        await pedirDetalhe(pedido.id, token),
        await pedirTelefone(pedido.id, token),
      ]
      for (const acao of ACOES) recusas.push(await agir(pedido.id, acao, token, {}))
      for (const recusa of recusas) {
        expect(recusa.status).toBe(403)
        expect(erroDe(recusa)).toMatchObject({
          codigo: 'SEM_PERMISSAO',
          mensagem: 'Você não tem permissão para isso.',
        })
      }
      expect(await prisma.auditoria.count()).toBe(0)
      expect(await prisma.contatoHistorico.count()).toBe(0)
      expect(await pedidoDe(resposta.id)).toMatchObject({ status: 'NOVO', responsavelId: null })
    },
  )

  it.each(['SUPER_ADMIN', 'OUVIDORIA'] as Perfil[])('o %s lê e atende os pedidos', async (perfil) => {
    const setor = await criarSetor()
    const resposta = await pedirRetorno(setor.id, '(51) 99999-0042')
    const token = await tokenDe({ perfil })

    expect(await respostasDaLista({}, token)).toEqual([resposta.id])
    const { id } = await pedidoDe(resposta.id)
    await fazer(id, 'assumir', token)
    await pedirTelefone(id, token).expect(200)
  })

  it('quem ganhar as permissões fora do Super Admin e da Ouvidoria continua preso aos seus setores', async () => {
    const meu = await criarSetor()
    const outro = await criarSetor()
    const doMeu = await pedirRetorno(meu.id, '(51) 99999-0001')
    const doOutro = await pedirRetorno(outro.id, '(51) 99999-0002')
    const token = await tokenDe({ perfil: 'GESTOR', setorIds: [meu.id] })
    darPermissoes('contatos:ver', 'contatos:gerenciar')

    try {
      expect(await respostasDaLista({}, token)).toEqual([doMeu.id])
      expect((await pedirLista({ setorId: outro.id }, token)).status).toBe(403)

      const { id: foraDoSetor } = await pedidoDe(doOutro.id)
      for (const recusa of [
        await pedirTelefone(foraDoSetor, token),
        await pedirDetalhe(foraDoSetor, token),
        await agir(foraDoSetor, 'assumir', token),
        await agir(foraDoSetor, 'ligacoes', token, { resultado: 'NAO_ATENDEU' }),
        await agir(foraDoSetor, 'devolver', token),
        await agir(foraDoSetor, 'encerrar', token, { desfecho: 'SEM_CONTATO', mensagem: MENSAGEM }),
      ]) {
        expect(recusa.status).toBe(403)
        expect(erroDe(recusa)).toMatchObject({ codigo: 'SEM_PERMISSAO', mensagem: MENSAGEM_FORA_DO_SETOR })
      }
      expect(await prisma.auditoria.count()).toBe(0)
      expect(await prisma.contatoHistorico.count()).toBe(0)

      const { id } = await pedidoDe(doMeu.id)
      await fazer(id, 'assumir', token)
      await pedirTelefone(id, token).expect(200)
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('GET /contatos', () => {
  it('os mais recentes primeiro, no formato do contrato, só das respostas com pedido, e sem o número', async () => {
    const pronto = await criarSetor({ nome: 'Pronto Atendimento', slug: 'pronto-atendimento' })
    const ambulatorio = await criarSetor({ nome: 'Ambulatório', slug: 'ambulatorio' })
    const antigo = await pedirRetorno(ambulatorio.id, '(11) 3333-7788', '2026-11-09', {
      nps: 1,
      classificacao: 'BAIXISSIMA',
      dataAtendimento: '2026-11-08',
    })
    const recente = await pedirRetorno(pronto.id, '(51) 99999-0042', '2026-11-10', {
      nps: 3,
      classificacao: 'BAIXA',
      comentario: { tipo: 'RECLAMACAO', texto: 'Esperei muito.' },
    })
    await criarResposta({ setorId: pronto.id, comentario: { tipo: 'ELOGIO', texto: 'Ótimo.' } })
    const token = await tokenDe({ perfil: 'OUVIDORIA' })

    const resposta = await pedirLista({}, token)

    expect(resposta.status).toBe(200)
    expect(resposta.body).toEqual({
      data: [
        {
          id: (await pedidoDe(recente.id)).id,
          respostaId: recente.id,
          setor: 'Pronto Atendimento',
          dataAtendimento: '2026-11-10',
          nps: 3,
          classificacao: 'BAIXA',
          comentario: { tipo: 'RECLAMACAO', texto: 'Esperei muito.' },
          telefoneMascarado: '•••• 0042',
          consentimentoEm: '2026-11-10T12:00:00.000Z',
          status: 'NOVO',
          responsavel: null,
          assumidoEm: null,
          ligacoes: 0,
          ultimaLigacao: null,
          encerramento: null,
        },
        {
          id: (await pedidoDe(antigo.id)).id,
          respostaId: antigo.id,
          setor: 'Ambulatório',
          dataAtendimento: '2026-11-08',
          nps: 1,
          classificacao: 'BAIXISSIMA',
          comentario: null,
          telefoneMascarado: '•••• 7788',
          consentimentoEm: '2026-11-09T12:00:00.000Z',
          status: 'NOVO',
          responsavel: null,
          assumidoEm: null,
          ligacoes: 0,
          ultimaLigacao: null,
          encerramento: null,
        },
      ],
      meta: { pagina: 1, porPagina: POR_PAGINA_PADRAO, total: 2 },
    })
    for (const texto of ['51999990042', '1133337788', (await pedidoDe(recente.id)).telefoneCifrado]) {
      expect(resposta.text).not.toContain(texto)
    }
  })

  it('a ordem é a do consentimento, e não a do envio', async () => {
    const setor = await criarSetor()
    const primeiro = await criarResposta({
      setorId: setor.id,
      enviadoEm: '2026-11-10T12:00:00.000Z',
      contato: { telefone: '(51) 99999-0001', consentimentoEm: '2026-11-10T12:20:00.000Z' },
    })
    const segundo = await criarResposta({
      setorId: setor.id,
      enviadoEm: '2026-11-10T12:10:00.000Z',
      contato: { telefone: '(51) 99999-0002', consentimentoEm: '2026-11-10T12:15:00.000Z' },
    })
    const token = await tokenDe({ perfil: 'SUPER_ADMIN' })

    expect(await respostasDaLista({}, token)).toEqual([primeiro.id, segundo.id])
  })

  it('filtra pelo período (com a base) e pelo setor, e pagina com o total de todas as páginas', async () => {
    const pronto = await criarSetor()
    const pediatria = await criarSetor()
    const dia8 = await pedirRetorno(pronto.id, '(51) 99999-0008', '2026-11-08', {
      dataAtendimento: '2026-11-08',
    })
    const dia9 = await pedirRetorno(pediatria.id, '(51) 99999-0009', '2026-11-09', {
      dataAtendimento: '2026-11-09',
    })
    // Atendida em 01/11 e enviada às 23h30 de 10/11 em Brasília, já 11/11 em UTC.
    const tardio = await criarResposta({
      setorId: pronto.id,
      dataAtendimento: '2026-11-01',
      enviadoEm: '2026-11-11T02:30:00.000Z',
      contato: { telefone: '(51) 99999-0010' },
    })
    const token = await tokenDe({ perfil: 'OUVIDORIA' })

    expect(await respostasDaLista({}, token)).toEqual([tardio.id, dia9.id, dia8.id])
    expect(await respostasDaLista({ inicio: '2026-11-09' }, token)).toEqual([dia9.id])
    expect(await respostasDaLista({ fim: '2026-11-08' }, token)).toEqual([tardio.id, dia8.id])
    expect(await respostasDaLista({ inicio: '2026-11-10', fim: '2026-11-10', base: 'ENVIO' }, token)).toEqual(
      [tardio.id],
    )
    expect(await respostasDaLista({ setorId: pronto.id }, token)).toEqual([tardio.id, dia8.id])

    const segunda = await listar({ porPagina: 2, pagina: 2 }, token)
    expect(segunda.data.map(({ respostaId }) => respostaId)).toEqual([dia8.id])
    expect(segunda.meta).toEqual({ pagina: 2, porPagina: 2, total: 3 })
  })

  it('400 com o campo e a mensagem de cada filtro errado', async () => {
    const token = await tokenDe({ perfil: 'SUPER_ADMIN' })

    const resposta = await pedirLista({ inicio: '2026-11-1', base: 'HOJE', setorId: 'abc', pagina: 0 }, token)

    expect(resposta.status).toBe(400)
    expect(erroDe(resposta).detalhes).toEqual([
      { campo: 'inicio', mensagem: MENSAGENS_DOS_FILTROS.data },
      { campo: 'base', mensagem: MENSAGENS_DOS_FILTROS.base },
      { campo: 'setorId', mensagem: expect.any(String) },
      { campo: 'pagina', mensagem: 'Use um número de página a partir de 1' },
    ])

    const invertido = await pedirLista({ inicio: '2026-11-10', fim: '2026-11-01' }, token)
    expect(invertido.status).toBe(400)
    expect(erroDe(invertido).detalhes).toEqual([{ campo: 'fim', mensagem: MENSAGENS_DOS_FILTROS.periodo }])
  })
})

describe('GET /contatos: o atendimento e os filtros', () => {
  it('cada pedido diz com quem está, as ligações, a última e o encerramento', async () => {
    const { id, maria, joao, ana } = await cenario()
    const antes = Date.now() - 1000

    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'CAIXA_POSTAL' })
    await fazer(id, 'devolver', maria.token)
    const [naFila] = (await listar({}, ana.token)).data
    expect(naFila).toMatchObject({
      status: 'PENDENTE',
      responsavel: null,
      assumidoEm: null,
      ligacoes: 1,
      ultimaLigacao: { resultado: 'CAIXA_POSTAL', em: expect.any(String) },
      encerramento: null,
    })

    await fazer(id, 'assumir', joao.token)
    await fazer(id, 'ligacoes', joao.token, { resultado: 'ATENDEU', observacao: CONVERSA })
    const [comOJoao] = (await listar({}, ana.token)).data
    const quemEOJoao = { id: joao.usuarioId, nome: 'João Pereira' }
    expect(comOJoao).toMatchObject({
      status: 'EM_ATENDIMENTO',
      responsavel: quemEOJoao,
      ligacoes: 2,
      ultimaLigacao: { resultado: 'ATENDEU', em: expect.any(String) },
      encerramento: null,
    })

    await fazer(id, 'encerrar', joao.token, { desfecho: 'CONTATO_FEITO', mensagem: MENSAGEM })
    const [encerrado] = (await listar({}, ana.token)).data
    expect(encerrado).toEqual({
      ...comOJoao,
      status: 'RESOLVIDO',
      encerramento: {
        desfecho: 'CONTATO_FEITO',
        mensagem: MENSAGEM,
        em: expect.any(String),
        por: quemEOJoao,
      },
    })
    for (const em of [encerrado!.assumidoEm!, encerrado!.ultimaLigacao!.em, encerrado!.encerramento!.em]) {
      expect(new Date(em).getTime()).toBeGreaterThanOrEqual(antes)
      expect(new Date(em).getTime()).toBeLessThanOrEqual(Date.now())
    }
  })

  it('filtra por um ou mais status e pelos que estão com quem pergunta; sem filtros, vêm todos', async () => {
    const { setor, resposta: novo, maria, joao } = await cenario()
    const criar = async (dia: string) => {
      const resposta = await pedirRetorno(setor.id, `(51) 99999-00${dia}`, `2026-11-${dia}`)
      return { respostaId: resposta.id, id: (await pedidoDe(resposta.id)).id }
    }
    const pendente = await criar('09')
    const daMaria = await criar('08')
    const doJoao = await criar('07')
    const encerrado = await criar('06')
    for (const { id } of [pendente, daMaria, encerrado]) await fazer(id, 'assumir', maria.token)
    await fazer(doJoao.id, 'assumir', joao.token)
    for (const { id } of [pendente, encerrado]) {
      await fazer(id, 'ligacoes', maria.token, { resultado: 'NUMERO_ERRADO' })
    }
    await fazer(pendente.id, 'devolver', maria.token)
    await fazer(encerrado.id, 'encerrar', maria.token, { desfecho: 'NUMERO_ERRADO', mensagem: MENSAGEM })

    const todos = [novo.id, pendente.respostaId, daMaria.respostaId, doJoao.respostaId, encerrado.respostaId]
    expect(await respostasDaLista({}, maria.token)).toEqual(todos)
    expect(await respostasDaLista({ meus: false }, maria.token)).toEqual(todos)
    expect(await respostasDaLista({ status: 'NOVO' }, maria.token)).toEqual([novo.id])
    expect(await respostasDaLista({ status: 'NOVO,PENDENTE' }, maria.token)).toEqual([
      novo.id,
      pendente.respostaId,
    ])
    expect(await respostasDaLista({ status: 'EM_ATENDIMENTO' }, maria.token)).toEqual([
      daMaria.respostaId,
      doJoao.respostaId,
    ])
    expect(await respostasDaLista({ status: 'RESOLVIDO,RESOLVIDO' }, maria.token)).toEqual([
      encerrado.respostaId,
    ])
    // O encerrado pela Maria não está mais com ela.
    expect(await respostasDaLista({ meus: true }, maria.token)).toEqual([daMaria.respostaId])
    expect(await respostasDaLista({ meus: true }, joao.token)).toEqual([doJoao.respostaId])
    expect(await respostasDaLista({ meus: true, status: 'NOVO' }, maria.token)).toEqual([])

    const fila = await listar({ status: 'NOVO,PENDENTE', porPagina: 1, pagina: 2 }, maria.token)
    expect(fila.data.map(({ respostaId }) => respostaId)).toEqual([pendente.respostaId])
    expect(fila.meta).toEqual({ pagina: 2, porPagina: 1, total: 2 })
  })

  it('400 no status que não existe e no meus que não é sim ou não', async () => {
    const token = await tokenDe({ perfil: 'OUVIDORIA' })

    for (const status of ['ABERTO', 'NOVO,', 'NOVO;PENDENTE', '']) {
      const resposta = await pedirLista({ status, meus: 'eu' }, token)
      expect(resposta.status).toBe(400)
      expect(erroDe(resposta).detalhes).toEqual([
        { campo: 'status', mensagem: MENSAGEM_STATUS_DO_FILTRO },
        { campo: 'meus', mensagem: 'Escolha sim ou não' },
      ])
    }
  })
})

describe('GET /contatos/:id', () => {
  it('o pedido no formato da lista, com o histórico inteiro, do mais antigo para o mais recente', async () => {
    const { id, maria, joao, ana } = await cenario()
    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })
    await fazer(id, 'devolver', maria.token, { observacao: 'Pediu para ligar à tarde.' })
    await fazer(id, 'assumir', joao.token)
    await fazer(id, 'ligacoes', joao.token, { resultado: 'ATENDEU', observacao: CONVERSA })
    await fazer(id, 'encerrar', joao.token, { desfecho: 'CONTATO_FEITO', mensagem: MENSAGEM })

    const { historico, ...pedido } = await detalhe(id, ana.token)

    expect(pedido).toEqual((await listar({}, ana.token)).data[0])
    const daMaria = { usuario: { id: maria.usuarioId, nome: 'Maria Souza' }, em: expect.any(String) }
    const doJoao = { usuario: { id: joao.usuarioId, nome: 'João Pereira' }, em: expect.any(String) }
    expect(historico).toEqual([
      {
        evento: 'ASSUMIU',
        statusAnterior: 'NOVO',
        statusNovo: 'EM_ATENDIMENTO',
        resultado: null,
        observacao: null,
        ...daMaria,
      },
      {
        evento: 'LIGACAO',
        statusAnterior: 'EM_ATENDIMENTO',
        statusNovo: 'EM_ATENDIMENTO',
        resultado: 'NAO_ATENDEU',
        observacao: null,
        ...daMaria,
      },
      {
        evento: 'DEVOLVEU',
        statusAnterior: 'EM_ATENDIMENTO',
        statusNovo: 'PENDENTE',
        resultado: null,
        observacao: 'Pediu para ligar à tarde.',
        ...daMaria,
      },
      {
        evento: 'ASSUMIU',
        statusAnterior: 'PENDENTE',
        statusNovo: 'EM_ATENDIMENTO',
        resultado: null,
        observacao: null,
        ...doJoao,
      },
      {
        evento: 'LIGACAO',
        statusAnterior: 'EM_ATENDIMENTO',
        statusNovo: 'EM_ATENDIMENTO',
        resultado: 'ATENDEU',
        observacao: CONVERSA,
        ...doJoao,
      },
      {
        evento: 'ENCERROU',
        statusAnterior: 'EM_ATENDIMENTO',
        statusNovo: 'RESOLVIDO',
        resultado: null,
        observacao: MENSAGEM,
        ...doJoao,
      },
    ])
    const instantes = historico.map(({ em }) => new Date(em).getTime())
    expect(instantes).toEqual([...instantes].sort((a, b) => a - b))
  })

  it('o pedido novo vem com o histórico vazio; o que não existe, 404; o ID inválido, 400', async () => {
    const { id, maria } = await cenario()

    expect(await detalhe(id, maria.token)).toMatchObject({ id, status: 'NOVO', historico: [] })
    const inexistente = await pedirDetalhe(999, maria.token)
    expect(inexistente.status).toBe(404)
    expect(erroDe(inexistente).mensagem).toBe(MENSAGEM_PEDIDO_NAO_ENCONTRADO)
    expect((await pedirDetalhe('abc', maria.token)).status).toBe(400)
  })
})

describe('POST /contatos/:id/assumir', () => {
  it('o NOVO passa a EM_ATENDIMENTO, com quem assumiu e a hora, no formato da lista', async () => {
    const { id, resposta, maria } = await cenario()

    const pedido = await fazer(id, 'assumir', maria.token)

    expect(pedido).toEqual((await listar({}, maria.token)).data[0])
    expect(pedido).toMatchObject({
      id,
      respostaId: resposta.id,
      telefoneMascarado: '•••• 0042',
      status: 'EM_ATENDIMENTO',
      responsavel: { id: maria.usuarioId, nome: 'Maria Souza' },
      assumidoEm: expect.any(String),
    })
    const noBanco = await pedidoDe(resposta.id)
    expect(noBanco).toMatchObject({ status: 'EM_ATENDIMENTO', responsavelId: maria.usuarioId })
    expect(noBanco.assumidoEm?.toISOString()).toBe(pedido.assumidoEm)
  })

  it('o PENDENTE também é assumido, por qualquer pessoa, com as tentativas anteriores', async () => {
    const { id, maria, joao } = await cenario()
    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })
    await fazer(id, 'devolver', maria.token)

    const pedido = await fazer(id, 'assumir', joao.token)

    expect(pedido).toMatchObject({
      status: 'EM_ATENDIMENTO',
      responsavel: { id: joao.usuarioId },
      ligacoes: 1,
    })
    expect((await detalhe(id, joao.token)).historico.at(-1)).toMatchObject({
      evento: 'ASSUMIU',
      statusAnterior: 'PENDENTE',
    })
  })

  it('dois ao mesmo tempo: um assume, o outro recebe 409 com o nome, e só uma linha é gravada', async () => {
    const { id, maria, joao } = await cenario()

    const respostas = await Promise.all([agir(id, 'assumir', maria.token), agir(id, 'assumir', joao.token)])

    expect(respostas.map(({ status }) => status).sort()).toEqual([200, 409])
    const aceito = respostas.find(({ status }) => status === 200)!
    const recusado = respostas.find(({ status }) => status === 409)!
    const { responsavel } = (aceito.body as { data: PedidoRetorno }).data
    expect(erroDe(recusado)).toMatchObject({
      codigo: 'CONFLITO',
      mensagem: `${responsavel!.nome} já assumiu este pedido.`,
    })
    expect(await prisma.contatoHistorico.count()).toBe(1)
    expect(await prisma.auditoria.count()).toBe(1)
  })

  it('a troca confere o pedido no próprio UPDATE: quem leu antes e gravou depois não assume', async () => {
    const { id, maria, joao } = await cenario()
    const lida = (await contatosRepository.buscarSituacao(id))!
    await fazer(id, 'assumir', maria.token)

    const agora = new Date()
    const atrasado = await contatosRepository.assumir(
      lida,
      { usuarioId: joao.usuarioId, ip: null, setores: [] },
      agora,
      {
        evento: 'ASSUMIU',
        acao: 'assumiu_pedido_de_retorno',
        statusNovo: 'EM_ATENDIMENTO',
        pedido: { responsavelId: joao.usuarioId, assumidoEm: agora },
      },
    )

    expect(atrasado).toBeNull()
    expect((await contatosRepository.buscarSituacao(id))?.responsavel?.id).toBe(maria.usuarioId)
    expect(await prisma.contatoHistorico.count()).toBe(1)
  })

  it('o que está com outra pessoa: 409 com o nome, também para o Super Admin', async () => {
    const { id, maria, joao, ana } = await cenario()
    await fazer(id, 'assumir', maria.token)

    for (const { token } of [joao, ana]) {
      await recusa409(id, 'Maria Souza já assumiu este pedido.', () => agir(id, 'assumir', token))
    }
  })

  it('o próprio de novo, também em dois cliques ao mesmo tempo: 200 sem gravar outra linha', async () => {
    const { id, maria } = await cenario()

    const cliques = await Promise.all([1, 2, 3].map(() => agir(id, 'assumir', maria.token)))
    expect(cliques.map(({ status }) => status)).toEqual([200, 200, 200])
    const pedido = (await listar({}, maria.token)).data[0]
    expect(await fazer(id, 'assumir', maria.token)).toEqual(pedido)
    expect(await prisma.contatoHistorico.count()).toBe(1)
    expect(await prisma.auditoria.count()).toBe(1)
  })

  it('pedido inexistente: 404; ID inválido: 400', async () => {
    const { maria } = await cenario()

    const inexistente = await agir(999, 'assumir', maria.token)
    expect(inexistente.status).toBe(404)
    expect(erroDe(inexistente).mensagem).toBe(MENSAGEM_PEDIDO_NAO_ENCONTRADO)
    expect((await agir('abc', 'assumir', maria.token)).status).toBe(400)
  })
})

describe('POST /contatos/:id/ligacoes', () => {
  it('registra a tentativa, com a hora do servidor, e o pedido continua em atendimento', async () => {
    const { id, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)

    const semResposta = await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })
    expect(semResposta).toMatchObject({ status: 'EM_ATENDIMENTO', ligacoes: 1 })
    const atendida = await fazer(id, 'ligacoes', maria.token, {
      resultado: 'ATENDEU',
      observacao: `  ${CONVERSA}\n`,
      em: '2020-01-01T00:00:00.000Z',
    })

    expect(atendida).toMatchObject({ status: 'EM_ATENDIMENTO', ligacoes: 2 })
    expect(atendida.ultimaLigacao?.resultado).toBe('ATENDEU')
    expect(Date.now() - new Date(atendida.ultimaLigacao!.em).getTime()).toBeLessThan(60_000)
    const { historico } = await detalhe(id, maria.token)
    expect(historico.map(({ evento, resultado, observacao }) => [evento, resultado, observacao])).toEqual([
      ['ASSUMIU', null, null],
      ['LIGACAO', 'NAO_ATENDEU', null],
      ['LIGACAO', 'ATENDEU', CONVERSA],
    ])
  })

  it('só o responsável: na fila ou com outra pessoa, 409, também para o Super Admin', async () => {
    const { id, maria, joao, ana } = await cenario()
    const ligar = (token: string) => () => agir(id, 'ligacoes', token, { resultado: 'NAO_ATENDEU' })

    await recusa409(id, 'Assuma o pedido antes de registrar a ligação.', ligar(maria.token))
    await fazer(id, 'assumir', maria.token)
    await recusa409(id, 'Este pedido está com Maria Souza.', ligar(joao.token))
    await recusa409(id, 'Este pedido está com Maria Souza.', ligar(ana.token))
  })

  it('a observação é obrigatória quando a pessoa atendeu, e nunca vazia nem longa demais', async () => {
    const { id, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)
    const recusar = (campo: string, mensagem: string, corpo: object) =>
      recusa400([{ campo, mensagem }], () => agir(id, 'ligacoes', maria.token, corpo))
    const longa = 'a'.repeat(TEXTO_DO_RETORNO_MAXIMO + 1)

    await recusar('observacao', MENSAGENS_DO_CORPO.conversaObrigatoria, { resultado: 'ATENDEU' })
    await recusar('observacao', MENSAGENS_DO_CORPO.observacaoVazia, {
      resultado: 'ATENDEU',
      observacao: ' \n ',
    })
    await recusar('observacao', MENSAGENS_DO_CORPO.observacaoVazia, {
      resultado: 'NAO_ATENDEU',
      observacao: '',
    })
    await recusar('observacao', MENSAGENS_DO_CORPO.textoLongo, {
      resultado: 'CAIXA_POSTAL',
      observacao: longa,
    })
    await recusar('resultado', MENSAGENS_DO_CORPO.resultado, { resultado: 'OCUPADO' })
    await recusar('resultado', MENSAGENS_DO_CORPO.resultado, { observacao: CONVERSA })

    // No limite, depois de tirar os espaços das pontas, passa.
    const noLimite = 'a'.repeat(TEXTO_DO_RETORNO_MAXIMO)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'ATENDEU', observacao: ` ${noLimite} ` })
    expect((await detalhe(id, maria.token)).historico.at(-1)?.observacao).toBe(noLimite)
  })
})

describe('POST /contatos/:id/devolver', () => {
  it('sem ligação, volta a NOVO, sem responsável, e o corpo pode nem vir', async () => {
    const { id, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)

    const pedido = await fazer(id, 'devolver', maria.token)

    expect(pedido).toMatchObject({ status: 'NOVO', responsavel: null, assumidoEm: null, ligacoes: 0 })
    expect((await detalhe(id, maria.token)).historico.at(-1)).toMatchObject({
      evento: 'DEVOLVEU',
      statusAnterior: 'EM_ATENDIMENTO',
      statusNovo: 'NOVO',
      observacao: null,
    })
  })

  it('com ligação, volta a PENDENTE, também quando quem ligou foi outra pessoa', async () => {
    const { id, maria, joao } = await cenario()
    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })

    const pedido = await fazer(id, 'devolver', maria.token, { observacao: ' Entro de férias amanhã. ' })
    expect(pedido).toMatchObject({ status: 'PENDENTE', responsavel: null, ligacoes: 1 })
    expect((await detalhe(id, maria.token)).historico.at(-1)?.observacao).toBe('Entro de férias amanhã.')

    // O João assume por engano e devolve sem ligar: o pedido já teve ligação, então continua PENDENTE.
    await fazer(id, 'assumir', joao.token)
    expect(await fazer(id, 'devolver', joao.token, {})).toMatchObject({ status: 'PENDENTE' })
  })

  it('o Super Admin devolve o pedido de outra pessoa; a Ouvidoria, só os seus', async () => {
    const { id, maria, joao, ana } = await cenario()
    await fazer(id, 'assumir', maria.token)

    await recusa409(id, 'Este pedido está com Maria Souza.', () => agir(id, 'devolver', joao.token))
    const pedido = await fazer(id, 'devolver', ana.token, { observacao: 'A Maria saiu do hospital.' })

    expect(pedido).toMatchObject({ status: 'NOVO', responsavel: null })
    expect((await detalhe(id, ana.token)).historico.at(-1)).toMatchObject({
      evento: 'DEVOLVEU',
      usuario: { id: ana.usuarioId, nome: 'Ana Admin' },
    })
    await fazer(id, 'assumir', joao.token)
  })

  it('na fila, 409, também para o Super Admin; observação vazia ou longa demais, 400', async () => {
    const { id, maria, ana } = await cenario()
    for (const { token } of [maria, ana]) {
      await recusa409(id, MENSAGENS_DO_ATENDIMENTO.jaNaFila, () => agir(id, 'devolver', token))
    }

    await fazer(id, 'assumir', maria.token)
    const longa = 'a'.repeat(TEXTO_DO_RETORNO_MAXIMO + 1)
    await recusa400([{ campo: 'observacao', mensagem: MENSAGENS_DO_CORPO.observacaoVazia }], () =>
      agir(id, 'devolver', maria.token, { observacao: '  ' }),
    )
    await recusa400([{ campo: 'observacao', mensagem: MENSAGENS_DO_CORPO.textoLongo }], () =>
      agir(id, 'devolver', maria.token, { observacao: longa }),
    )
  })
})

describe('POST /contatos/:id/encerrar', () => {
  it('encerra com o desfecho e a mensagem, e daí em diante nenhuma ação passa, nem do Super Admin', async () => {
    const { id, resposta, maria, joao, ana } = await cenario()
    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'ATENDEU', observacao: CONVERSA })

    const corpo = { desfecho: 'CONTATO_FEITO', mensagem: `  ${MENSAGEM}  ` }
    const pedido = await fazer(id, 'encerrar', maria.token, corpo)

    const quem = { id: maria.usuarioId, nome: 'Maria Souza' }
    expect(pedido).toMatchObject({
      status: 'RESOLVIDO',
      responsavel: quem,
      encerramento: { desfecho: 'CONTATO_FEITO', mensagem: MENSAGEM, por: quem },
    })
    const noBanco = await pedidoDe(resposta.id)
    expect(noBanco).toMatchObject({ desfecho: 'CONTATO_FEITO', observacoes: MENSAGEM })
    expect(noBanco.resolvidoEm?.toISOString()).toBe(pedido.encerramento?.em)

    for (const { token } of [maria, joao, ana]) {
      for (const chamada of [
        () => agir(id, 'assumir', token),
        () => agir(id, 'ligacoes', token, { resultado: 'NAO_ATENDEU' }),
        () => agir(id, 'devolver', token),
        () => agir(id, 'encerrar', token, corpo),
      ]) {
        await recusa409(id, MENSAGENS_DO_ATENDIMENTO.encerrado, chamada)
      }
    }
  })

  it('só o responsável: na fila ou com outra pessoa, 409, também para o Super Admin', async () => {
    const { id, maria, joao, ana } = await cenario()
    const encerrar = (token: string) => () =>
      agir(id, 'encerrar', token, { desfecho: 'SEM_CONTATO', mensagem: MENSAGEM })

    await recusa409(id, MENSAGENS_DO_ATENDIMENTO.assumaParaEncerrar, encerrar(maria.token))
    await fazer(id, 'assumir', maria.token)
    for (const { token } of [joao, ana]) {
      await recusa409(id, 'Este pedido está com Maria Souza.', encerrar(token))
    }
  })

  it('o desfecho precisa das ligações: CONTATO_FEITO, de uma atendida; os outros, de pelo menos uma', async () => {
    const { id, maria, joao } = await cenario()
    await fazer(id, 'assumir', maria.token)
    const encerrar = (desfecho: string, token = maria.token) =>
      agir(id, 'encerrar', token, { desfecho, mensagem: MENSAGEM })
    const recusar = (desfecho: string, mensagem: string) =>
      recusa400([{ campo: 'desfecho', mensagem }], () => encerrar(desfecho))

    await recusar('CONTATO_FEITO', MENSAGENS_DO_DESFECHO.semContatoFeito)
    await recusar('SEM_CONTATO', MENSAGENS_DO_DESFECHO.semLigacao)
    await recusar('NUMERO_ERRADO', MENSAGENS_DO_DESFECHO.semLigacao)

    await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })
    await recusar('CONTATO_FEITO', MENSAGENS_DO_DESFECHO.semContatoFeito)
    expect(await prisma.contatoRetorno.findUnique({ where: { id } })).toMatchObject({
      status: 'EM_ATENDIMENTO',
      desfecho: null,
      observacoes: null,
      resolvidoEm: null,
    })

    // As ligações de quem teve o pedido antes também contam.
    await fazer(id, 'devolver', maria.token)
    await fazer(id, 'assumir', joao.token)
    expect((await encerrar('SEM_CONTATO', joao.token)).status).toBe(200)
  })

  it('a mensagem é obrigatória, não vazia e até o limite; o desfecho, um dos aceitos', async () => {
    const { id, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'NUMERO_ERRADO' })
    const recusar = (campo: string, mensagem: string, corpo: object) =>
      recusa400([{ campo, mensagem }], () => agir(id, 'encerrar', maria.token, corpo))
    const desfecho = 'NUMERO_ERRADO'
    const noLimite = 'a'.repeat(TEXTO_DO_RETORNO_MAXIMO)

    await recusar('mensagem', MENSAGENS_DO_CORPO.mensagem, { desfecho })
    await recusar('mensagem', MENSAGENS_DO_CORPO.mensagem, { desfecho, mensagem: ' \t ' })
    await recusar('mensagem', MENSAGENS_DO_CORPO.textoLongo, { desfecho, mensagem: `${noLimite}a` })
    await recusar('desfecho', MENSAGENS_DO_CORPO.desfecho, { desfecho: 'ATENDEU', mensagem: MENSAGEM })
    await fazer(id, 'encerrar', maria.token, { desfecho, mensagem: noLimite })
  })
})

describe('o atendimento na auditoria, nos logs e fora da tela de pedidos', () => {
  const TEXTOS = {
    ligacao: 'texto-reservado da ligação',
    devolucao: 'texto-reservado da devolução',
    encerramento: 'texto-reservado do encerramento',
  }
  const RESERVADO = /texto-reservado/

  /** O ciclo inteiro, com um texto em cada passo que aceita um. */
  async function cicloInteiro(aplicacao = app) {
    const dados = await cenario()
    const { id, maria, joao } = dados
    const passos: [Acao, string, object?][] = [
      ['assumir', maria.token],
      ['ligacoes', maria.token, { resultado: 'ATENDEU', observacao: TEXTOS.ligacao }],
      ['devolver', maria.token, { observacao: TEXTOS.devolucao }],
      ['assumir', joao.token],
      ['encerrar', joao.token, { desfecho: 'CONTATO_FEITO', mensagem: TEXTOS.encerramento }],
    ]
    for (const [acao, token, corpo] of passos) {
      const resposta = await request(aplicacao)
        .post(`/api/v1/contatos/${id}/${acao}`)
        .set('Authorization', bearer(token))
        .set('X-Forwarded-For', '198.51.100.7')
        .send(corpo)
      expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    }
    return dados
  }

  it('cada ação grava a sua linha, com os status e o resultado ou o desfecho, sem os textos', async () => {
    const { id, setor, resposta, maria, joao, ana } = await cicloInteiro()

    const linhas = await prisma.auditoria.findMany({ orderBy: { id: 'asc' } })
    const base = { respostaId: resposta.id, setorId: setor.id }
    expect(linhas.map(({ usuarioId, acao, dados }) => ({ usuarioId, acao, dados }))).toEqual([
      {
        usuarioId: maria.usuarioId,
        acao: 'assumiu_pedido_de_retorno',
        dados: { ...base, statusAnterior: 'NOVO', statusNovo: 'EM_ATENDIMENTO' },
      },
      {
        usuarioId: maria.usuarioId,
        acao: 'registrou_ligacao',
        dados: {
          ...base,
          statusAnterior: 'EM_ATENDIMENTO',
          statusNovo: 'EM_ATENDIMENTO',
          resultado: 'ATENDEU',
        },
      },
      {
        usuarioId: maria.usuarioId,
        acao: 'devolveu_pedido_de_retorno',
        dados: { ...base, statusAnterior: 'EM_ATENDIMENTO', statusNovo: 'PENDENTE' },
      },
      {
        usuarioId: joao.usuarioId,
        acao: 'assumiu_pedido_de_retorno',
        dados: { ...base, statusAnterior: 'PENDENTE', statusNovo: 'EM_ATENDIMENTO' },
      },
      {
        usuarioId: joao.usuarioId,
        acao: 'encerrou_pedido_de_retorno',
        dados: {
          ...base,
          statusAnterior: 'EM_ATENDIMENTO',
          statusNovo: 'RESOLVIDO',
          desfecho: 'CONTATO_FEITO',
        },
      },
    ])
    for (const linha of linhas) {
      expect(linha).toMatchObject({
        entidade: 'contatos_retorno',
        entidadeId: String(id),
        setoresDaAcao: [setor.id],
        ip: '198.51.100.7',
      })
    }
    expect(JSON.stringify(linhas)).not.toMatch(RESERVADO)

    // No registro de ações do Super Admin, o alvo é a resposta do pedido, e nenhum texto aparece.
    const registro = await request(app).get('/api/v1/auditoria').set('Authorization', bearer(ana.token))
    expect(registro.status).toBe(200)
    const acoes = (registro.body as { data: unknown[] }).data
    expect(acoes).toHaveLength(5)
    for (const acao of acoes) {
      expect(acao).toMatchObject({ alvo: { tipo: 'resposta', id: resposta.id, nome: null }, mudancas: [] })
    }
    expect(registro.text).not.toMatch(RESERVADO)
  })

  it('sem a linha da auditoria, nada é gravado: o pedido e o histórico ficam como estavam', async () => {
    const { id, resposta, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)
    const antes = {
      pedido: await pedidoDe(resposta.id),
      historico: await prisma.contatoHistorico.findMany(),
      auditoria: await prisma.auditoria.count(),
    }
    const situacao = (await contatosRepository.buscarSituacao(id))!

    // Um IP que o banco não aceita faz só a linha da auditoria falhar, depois do pedido e do histórico.
    await expect(
      contatosRepository.avancar(
        situacao,
        { usuarioId: maria.usuarioId, ip: 'não é um IP', setores: [] },
        new Date(),
        () => ({
          evento: 'DEVOLVEU',
          acao: 'devolveu_pedido_de_retorno',
          statusNovo: 'NOVO',
          pedido: { responsavelId: null, assumidoEm: null },
        }),
      ),
    ).rejects.toThrow()

    expect({
      pedido: await pedidoDe(resposta.id),
      historico: await prisma.contatoHistorico.findMany(),
      auditoria: await prisma.auditoria.count(),
    }).toEqual(antes)
  })

  it('os textos não vão para os logs, o detalhe da resposta, a TV nem os arquivos', async () => {
    const { logger, texto } = criarLoggerDeTeste()
    const { resposta, ana } = await cicloInteiro(createApp({ logger }))
    expect(texto()).toContain('/encerrar')
    expect(texto()).not.toMatch(RESERVADO)

    const comoAna = (pedido: request.Test) => pedido.set('Authorization', bearer(ana.token))
    const detalheDaResposta = await comoAna(request(app).get(`/api/v1/respostas/${resposta.id}`))
    expect(detalheDaResposta.status).toBe(200)
    expect(detalheDaResposta.text).toContain('RESOLVIDO')
    expect(detalheDaResposta.text).not.toMatch(RESERVADO)

    const { token } = await criarTelaTv()
    const tv = await request(app).get('/api/v1/tv/indicadores').set('X-Tv-Token', token)
    expect(tv.status).toBe(200)
    expect(tv.text).not.toMatch(RESERVADO)

    const baixar = async (arquivo: string) => {
      const baixado = await comoAna(request(app).get(`/api/v1/exportacoes/${arquivo}`))
        .query({ inicio: '2026-11-01', fim: '2026-11-30', base: 'ATENDIMENTO' })
        .buffer(true)
        .parse((res, pronto) => {
          const pedacos: Buffer[] = []
          res.on('data', (pedaco: Buffer) => pedacos.push(pedaco))
          res.on('end', () => pronto(null, Buffer.concat(pedacos)))
        })
      expect(baixado.status).toBe(200)
      return baixado.body as Buffer
    }
    for (const planilha of ['resumo.xlsx', 'respostas.xlsx']) {
      const zip = await JSZip.loadAsync(await baixar(planilha))
      const partes = await Promise.all(Object.values(zip.files).map((parte) => parte.async('string')))
      expect(partes.join('\n')).toContain('Pronto Atendimento')
      expect(partes.join('\n')).not.toMatch(RESERVADO)
    }
    const pdf = JSON.stringify(await lerPdf(await baixar('resumo.pdf')))
    expect(pdf).toContain('Pronto Atendimento')
    expect(pdf).not.toMatch(RESERVADO)
  })
})

describe('POST /contatos/:id/revelar-telefone', () => {
  it('devolve o número completo a quem assumiu, sem cache, e registra quem revelou e quando', async () => {
    const { id, setor, resposta, maria } = await cenario()
    await fazer(id, 'assumir', maria.token)
    const antes = new Date()

    const revelado = await pedirTelefone(id, maria.token).set('X-Forwarded-For', '198.51.100.7')

    expect(revelado.status).toBe(200)
    expect(revelado.body).toEqual({ data: { telefone: '51999990042' } })
    expect(revelado.headers['cache-control']).toBe('no-store')
    const linhas = await prisma.auditoria.findMany({ where: { acao: 'revelacao_de_telefone' } })
    expect(linhas).toEqual([
      expect.objectContaining({
        usuarioId: maria.usuarioId,
        acao: 'revelacao_de_telefone',
        entidade: 'contatos_retorno',
        entidadeId: String(id),
        dados: { respostaId: resposta.id, setorId: setor.id },
        ip: '198.51.100.7',
      }),
    ])
    expect(linhas[0]!.criadoEm.getTime()).toBeGreaterThanOrEqual(antes.getTime() - 1000)
    expect(JSON.stringify(linhas)).not.toContain('0042')
  })

  it('na fila, com outra pessoa ou encerrado: 409, sem o número e sem a linha da auditoria', async () => {
    const { id, maria, joao } = await cenario()
    const recusar = (mensagem: string, token: string) =>
      recusa409(id, mensagem, () => pedirTelefone(id, token))

    await recusar('Assuma o pedido para ver o telefone.', maria.token)
    await fazer(id, 'assumir', maria.token)
    await recusar('Este pedido está com Maria Souza.', joao.token)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'NAO_ATENDEU' })
    await fazer(id, 'devolver', maria.token)
    await recusar('Assuma o pedido para ver o telefone.', maria.token)
    await fazer(id, 'assumir', joao.token)
    await fazer(id, 'encerrar', joao.token, { desfecho: 'SEM_CONTATO', mensagem: MENSAGEM })
    await recusar('Este pedido já foi encerrado.', joao.token)
  })

  it('o Super Admin revela qualquer pedido, e cada revelação gera a sua linha', async () => {
    const { id, maria, ana } = await cenario()
    const revelar = async ({ token }: { token: string }) => {
      const { body } = await pedirTelefone(id, token).expect(200)
      expect(body).toEqual({ data: { telefone: '51999990042' } })
    }

    await revelar(ana)
    await fazer(id, 'assumir', maria.token)
    await revelar(ana)
    await revelar(maria)
    await revelar(maria)
    await fazer(id, 'ligacoes', maria.token, { resultado: 'ATENDEU', observacao: CONVERSA })
    await fazer(id, 'encerrar', maria.token, { desfecho: 'CONTATO_FEITO', mensagem: MENSAGEM })
    await revelar(ana)

    const linhas = await prisma.auditoria.findMany({
      where: { acao: 'revelacao_de_telefone' },
      orderBy: { id: 'asc' },
    })
    expect(linhas.map(({ usuarioId }) => usuarioId)).toEqual(
      [ana, ana, maria, maria, ana].map(({ usuarioId }) => usuarioId),
    )
  })

  it('pedido inexistente: 404; ID inválido: 400; nos dois, nada vai para a auditoria', async () => {
    const token = await tokenDe({ perfil: 'OUVIDORIA' })

    const inexistente = await pedirTelefone(999, token)
    expect(inexistente.status).toBe(404)
    expect(erroDe(inexistente)).toMatchObject({
      codigo: 'NAO_ENCONTRADO',
      mensagem: MENSAGEM_PEDIDO_NAO_ENCONTRADO,
    })

    const invalido = await pedirTelefone('abc', token)
    expect(invalido.status).toBe(400)
    expect(erroDe(invalido).detalhes).toEqual([{ campo: 'id', mensagem: expect.any(String) }])

    expect(await prisma.auditoria.count()).toBe(0)
  })
})
