import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import type { Perfil } from '../../src/shared/constants/perfis'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarSetor } from '../factories/setores'
import { criarUsuario, type DadosDoUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer } from '../helpers/sessao'

const app = createApp()

const CAMINHO = '/api/v1/configuracoes'
const SEM_A_PERMISSAO: Perfil[] = ['GESTOR', 'OUVIDORIA', 'VISUALIZADOR']

// Os números ficam escritos aqui, e não lidos das constantes: são a regra do plano, que o teste confere.
const REINICIO = { padrao: 15, minimo: 10, maximo: 15 }
const INATIVIDADE = { padrao: 60, minimo: 30, maximo: 300 }
const MENSAGEM_REINICIO = 'Use um número inteiro de segundos, de 10 a 15'
const MENSAGEM_INATIVIDADE = 'Use um número inteiro de segundos, de 30 a 300'
const MENSAGEM_NADA_PARA_MUDAR = 'Mande pelo menos uma configuração para mudar'

beforeEach(async () => {
  await limparBanco()
})

afterAll(async () => {
  await prisma.$disconnect()
})

async function logado(dados: DadosDoUsuario = { perfil: 'SUPER_ADMIN' }) {
  const usuario = await criarUsuario(dados)
  return { usuarioId: usuario.id, token: await emitirTokenDeAcesso(usuario.id) }
}

function ler(token?: string) {
  const pedido = request(app).get(CAMINHO)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

function mudar(corpo: object, token?: string) {
  const pedido = request(app).patch(CAMINHO)
  return (token ? pedido.set('Authorization', bearer(token)) : pedido).send(corpo)
}

/** O corpo do `GET` e do `PATCH` com estes dois valores. */
function comOsTempos(reinicio: number, inatividade: number) {
  return {
    data: {
      totem: {
        reinicioSegundos: { valor: reinicio, ...REINICIO },
        inatividadeSegundos: { valor: inatividade, ...INATIVIDADE },
      },
    },
  }
}

function erroDe(resposta: request.Response) {
  return (resposta.body as { erro: { codigo: string; detalhes: { campo: string; mensagem: string }[] } }).erro
}

/** As linhas da tabela, por chave, com quem mudou cada uma. */
function noBanco() {
  return prisma.configuracao.findMany({
    select: { chave: true, valor: true, atualizadoPorId: true },
    orderBy: { chave: 'asc' },
  })
}

function gravar(reinicio: number, inatividade: number) {
  return prisma.configuracao.createMany({
    data: [
      { chave: 'totem_reinicio_segundos', valor: reinicio },
      { chave: 'totem_inatividade_segundos', valor: inatividade },
    ],
  })
}

function auditoria() {
  return prisma.auditoria.findMany({
    select: {
      usuarioId: true,
      acao: true,
      entidade: true,
      entidadeId: true,
      dados: true,
      setoresDaAcao: true,
      setoresDoAutor: true,
      ip: true,
    },
    orderBy: { id: 'asc' },
  })
}

describe('acesso às configurações', () => {
  it('sem login, 401; Gestor, Ouvidoria e Visualizador, 403, sem mudar nada', async () => {
    const setor = await criarSetor()
    const corpo = { totem: { reinicioSegundos: 12 } }

    expect((await ler()).status).toBe(401)
    expect((await mudar(corpo)).status).toBe(401)
    for (const perfil of SEM_A_PERMISSAO) {
      const { token } = await logado({ perfil, setorIds: [setor.id] })
      for (const resposta of [await ler(token), await mudar(corpo, token)]) {
        expect(resposta.status, perfil).toBe(403)
        expect(erroDe(resposta).codigo, perfil).toBe('SEM_PERMISSAO')
      }
    }

    expect(await noBanco()).toEqual([])
    expect(await auditoria()).toEqual([])
  })

  it('a permissão vem antes da validação: um corpo errado de quem não pode mudar dá 403', async () => {
    const { token } = await logado({ perfil: 'OUVIDORIA' })

    expect((await mudar({ totem: { reinicioSegundos: 99 } }, token)).status).toBe(403)
  })
})

describe('GET /configuracoes', () => {
  it('sem as linhas no banco, o valor é o padrão, com a faixa de cada tempo', async () => {
    const { token } = await logado()

    const resposta = await ler(token)

    expect(resposta.status).toBe(200)
    expect(resposta.body).toEqual(comOsTempos(15, 60))
  })

  it('com as linhas no banco, o valor é o gravado, e o padrão e a faixa continuam', async () => {
    await gravar(11, 90)
    const { token } = await logado()

    expect((await ler(token)).body).toEqual(comOsTempos(11, 90))
  })
})

describe('PATCH /configuracoes', () => {
  it('muda um tempo sem tocar no outro, e o GET passa a mostrá-lo', async () => {
    await gravar(15, 90)
    const { usuarioId, token } = await logado()

    const resposta = await mudar({ totem: { reinicioSegundos: 12 } }, token)

    expect(resposta.status).toBe(200)
    expect(resposta.body).toEqual(comOsTempos(12, 90))
    expect((await ler(token)).body).toEqual(comOsTempos(12, 90))
    expect(await noBanco()).toEqual([
      { chave: 'totem_inatividade_segundos', valor: 90, atualizadoPorId: null },
      { chave: 'totem_reinicio_segundos', valor: 12, atualizadoPorId: usuarioId },
    ])
  })

  it('sem a linha no banco, cria só a do tempo que mudou', async () => {
    const { usuarioId, token } = await logado()

    const resposta = await mudar({ totem: { inatividadeSegundos: 45 } }, token)

    expect(resposta.body).toEqual(comOsTempos(15, 45))
    expect(await noBanco()).toEqual([
      { chave: 'totem_inatividade_segundos', valor: 45, atualizadoPorId: usuarioId },
    ])
  })

  it('as pontas das faixas valem', async () => {
    const { token } = await logado()

    for (const [reinicio, inatividade] of [
      [10, 30],
      [15, 300],
    ] as const) {
      const resposta = await mudar(
        { totem: { reinicioSegundos: reinicio, inatividadeSegundos: inatividade } },
        token,
      )
      expect(resposta.status).toBe(200)
      expect(resposta.body).toEqual(comOsTempos(reinicio, inatividade))
    }
  })

  it('fora da faixa, quebrado, em texto ou nulo: 400 no campo, com a faixa na mensagem, sem gravar', async () => {
    const { token } = await logado()

    for (const valor of [9, 16, 12.5, -12, '12', '', null, true, [12]]) {
      const resposta = await mudar({ totem: { reinicioSegundos: valor } }, token)
      expect(resposta.status, JSON.stringify(valor)).toBe(400)
      expect(erroDe(resposta), JSON.stringify(valor)).toMatchObject({
        codigo: 'VALIDACAO',
        detalhes: [{ campo: 'totem.reinicioSegundos', mensagem: MENSAGEM_REINICIO }],
      })
    }
    for (const valor of [29, 301, 60.5, '60', null]) {
      const resposta = await mudar({ totem: { inatividadeSegundos: valor } }, token)
      expect(resposta.status, JSON.stringify(valor)).toBe(400)
      expect(erroDe(resposta).detalhes, JSON.stringify(valor)).toEqual([
        { campo: 'totem.inatividadeSegundos', mensagem: MENSAGEM_INATIVIDADE },
      ])
    }

    expect(await noBanco()).toEqual([])
    expect(await auditoria()).toEqual([])
  })

  it('um tempo errado barra o pedido inteiro, e os dois errados vêm juntos no 400', async () => {
    const { token } = await logado()

    const umErrado = await mudar({ totem: { reinicioSegundos: 12, inatividadeSegundos: 10 } }, token)
    const osDois = await mudar({ totem: { reinicioSegundos: 5, inatividadeSegundos: 10 } }, token)

    expect(umErrado.status).toBe(400)
    expect(erroDe(umErrado).detalhes.map(({ campo }) => campo)).toEqual(['totem.inatividadeSegundos'])
    expect(osDois.status).toBe(400)
    expect(erroDe(osDois).detalhes.map(({ campo }) => campo)).toEqual([
      'totem.reinicioSegundos',
      'totem.inatividadeSegundos',
    ])
    expect(await noBanco()).toEqual([])
  })

  it('corpo vazio: 400, dizendo o que falta', async () => {
    const { token } = await logado()

    const semNada = await request(app).patch(CAMINHO).set('Authorization', bearer(token))
    expect(semNada.status).toBe(400)
    expect(erroDe(semNada).detalhes).toEqual([{ campo: 'body', mensagem: 'Obrigatório' }])

    const semSecao = await mudar({}, token)
    expect(semSecao.status).toBe(400)
    expect(erroDe(semSecao).detalhes).toEqual([{ campo: 'totem', mensagem: 'Obrigatório' }])

    const semTempo = await mudar({ totem: {} }, token)
    expect(semTempo.status).toBe(400)
    expect(erroDe(semTempo).detalhes).toEqual([{ campo: 'totem', mensagem: MENSAGEM_NADA_PARA_MUDAR }])
  })

  it('campo desconhecido: 400, mesmo junto de um tempo certo, sem gravar', async () => {
    const { token } = await logado()

    const naSecao = await mudar({ totem: { reinicioSegundos: 12, avisoSegundos: 5 } }, token)
    expect(naSecao.status).toBe(400)
    expect(erroDe(naSecao).detalhes).toEqual([
      { campo: 'totem', mensagem: 'Configuração desconhecida: avisoSegundos' },
    ])

    // As chaves da tabela não são os nomes do contrato, e os limites de nota ainda não mudam por aqui.
    const naRaiz = await mudar({ totem: { reinicioSegundos: 12 }, nps_limite_baixa: 8 }, token)
    expect(naRaiz.status).toBe(400)
    expect(erroDe(naRaiz).detalhes).toEqual([
      { campo: 'body', mensagem: 'Configuração desconhecida: nps_limite_baixa' },
    ])

    expect(await noBanco()).toEqual([])
    expect(await auditoria()).toEqual([])
  })

  it('não mexe nas outras configurações', async () => {
    await prisma.configuracao.createMany({
      data: [
        { chave: 'nps_limite_baixa', valor: 5 },
        { chave: 'nps_texto', valor: 'Quanto você indicaria o hospital?' },
      ],
    })
    const { token } = await logado()
    const outras = () =>
      prisma.configuracao.findMany({
        where: { chave: { startsWith: 'nps_' } },
        orderBy: { chave: 'asc' },
      })
    const antes = await outras()

    expect((await mudar({ totem: { reinicioSegundos: 10 } }, token)).status).toBe(200)

    expect(await outras()).toEqual(antes)
  })
})

describe('auditoria das configurações', () => {
  it('uma linha por pedido, com o antes e o depois só do que mudou, quem mudou e o IP, sem setor', async () => {
    await gravar(15, 90)
    const { usuarioId, token } = await logado()

    // O reinício muda; o tempo sem toque vai com o valor que já vale.
    await mudar({ totem: { reinicioSegundos: 12, inatividadeSegundos: 90 } }, token).set(
      'X-Forwarded-For',
      '203.0.113.7',
    )
    await mudar({ totem: { reinicioSegundos: 10, inatividadeSegundos: 45 } }, token)

    const linha = {
      usuarioId,
      acao: 'edicao_de_configuracoes',
      entidade: 'configuracoes',
      entidadeId: null,
      setoresDaAcao: [],
      setoresDoAutor: [],
    }
    expect(await auditoria()).toEqual([
      {
        ...linha,
        dados: { antes: { totem_reinicio_segundos: 15 }, depois: { totem_reinicio_segundos: 12 } },
        ip: '203.0.113.7',
      },
      {
        ...linha,
        dados: {
          antes: { totem_reinicio_segundos: 12, totem_inatividade_segundos: 90 },
          depois: { totem_reinicio_segundos: 10, totem_inatividade_segundos: 45 },
        },
        ip: expect.any(String),
      },
    ])
  })

  it('mandar o que já vale responde 200, sem gravar nem auditar, com ou sem a linha no banco', async () => {
    const { token } = await logado()

    // Sem a linha, o que vale é o padrão.
    const oPadrao = await mudar({ totem: { reinicioSegundos: 15, inatividadeSegundos: 60 } }, token)
    expect(oPadrao.status).toBe(200)
    expect(oPadrao.body).toEqual(comOsTempos(15, 60))
    expect(await noBanco()).toEqual([])

    await gravar(12, 90)
    const antes = await prisma.configuracao.findMany({ orderBy: { chave: 'asc' } })
    const oGravado = await mudar({ totem: { reinicioSegundos: 12 } }, token)
    expect(oGravado.status).toBe(200)
    expect(oGravado.body).toEqual(comOsTempos(12, 90))
    expect(await prisma.configuracao.findMany({ orderBy: { chave: 'asc' } })).toEqual(antes)

    expect(await auditoria()).toEqual([])
  })

  it('o registro de ações mostra cada tempo, com os segundos de antes e de depois, e filtra pela ação', async () => {
    const { usuarioId, token } = await logado()
    await mudar({ totem: { reinicioSegundos: 12, inatividadeSegundos: 45 } }, token)

    const resposta = await request(app)
      .get('/api/v1/auditoria')
      .query({ acao: 'edicao_de_configuracoes' })
      .set('Authorization', bearer(token))

    expect(resposta.status).toBe(200)
    expect(resposta.body).toMatchObject({
      data: [
        {
          acao: 'edicao_de_configuracoes',
          autor: { id: usuarioId },
          alvo: null,
          setores: [],
          mudancas: [
            { campo: 'totemReinicioSegundos', antes: 15, depois: 12 },
            { campo: 'totemInatividadeSegundos', antes: 60, depois: 45 },
          ],
        },
      ],
      meta: { total: 1 },
    })
  })
})

describe('os tempos do totem nas pesquisas públicas', () => {
  it('a mudança aparece na abertura seguinte da pesquisa do setor e da geral, no mesmo app', async () => {
    const setor = await criarSetor()
    const { token } = await logado()
    const abrir = async () => {
      const respostas = [
        await request(app).get(`/api/v1/publico/setores/${setor.slug}/pesquisa`),
        await request(app).get('/api/v1/publico/pesquisa'),
      ]
      return respostas.map(({ body }) => (body as { data: { totem: unknown } }).data.totem)
    }
    const padrao = { reinicioSegundos: 15, inatividadeSegundos: 60 }
    expect(await abrir()).toEqual([padrao, padrao])

    await mudar({ totem: { reinicioSegundos: 11, inatividadeSegundos: 120 } }, token)

    const novos = { reinicioSegundos: 11, inatividadeSegundos: 120 }
    expect(await abrir()).toEqual([novos, novos])
  })
})
