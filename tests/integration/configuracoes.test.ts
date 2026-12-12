import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import { authService } from '../../src/modules/auth/auth.service'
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
/** As seções do ticket 35: o padrão e a faixa de cada configuração, como a vistoria decidiu. */
const NOTAS = {
  npsLimiteBaixa: { padrao: 6, minimo: 1, maximo: 8 },
  npsLimiteBaixissima: { padrao: 2, minimo: 0, maximo: 7 },
  escalaLimiteBaixa: { padrao: 3, minimo: 2, maximo: 4 },
  escalaLimiteBaixissima: { padrao: 1, minimo: 1, maximo: 3 },
  escalaMotivoAteNota: { padrao: 2, minimo: 1, maximo: 4 },
}
const TEXTOS = { limiteCaracteres: { padrao: 500, minimo: 200, maximo: 1000 } }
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

/** Uma seção do corpo, com o padrão no valor que o teste não mudou. */
function secao(
  faixas: Record<string, { padrao: number; minimo: number; maximo: number }>,
  valores: Record<string, number> = {},
) {
  return Object.fromEntries(
    Object.entries(faixas).map(([campo, faixa]) => [
      campo,
      { valor: valores[campo] ?? faixa.padrao, ...faixa },
    ]),
  )
}

/** O corpo do `GET` e do `PATCH` com estes dois tempos e as outras configurações no padrão. */
function comOsTempos(reinicio: number, inatividade: number) {
  return {
    data: {
      totem: {
        reinicioSegundos: { valor: reinicio, ...REINICIO },
        inatividadeSegundos: { valor: inatividade, ...INATIVIDADE },
      },
      notas: secao(NOTAS),
      textos: secao(TEXTOS),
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
    expect(erroDe(semSecao).detalhes).toEqual([{ campo: 'body', mensagem: MENSAGEM_NADA_PARA_MUDAR }])

    for (const campo of ['totem', 'notas', 'textos']) {
      const secaoVazia = await mudar({ [campo]: {} }, token)
      expect(secaoVazia.status).toBe(400)
      expect(erroDe(secaoVazia).detalhes).toEqual([{ campo, mensagem: MENSAGEM_NADA_PARA_MUDAR }])
    }
  })

  it('campo desconhecido: 400, mesmo junto de um tempo certo, sem gravar', async () => {
    const { token } = await logado()

    const naSecao = await mudar({ totem: { reinicioSegundos: 12, avisoSegundos: 5 } }, token)
    expect(naSecao.status).toBe(400)
    expect(erroDe(naSecao).detalhes).toEqual([
      { campo: 'totem', mensagem: 'Configuração desconhecida: avisoSegundos' },
    ])

    // As chaves da tabela não são os nomes do contrato.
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

describe('os limites de nota, o motivo e o tamanho dos textos (ticket 35)', () => {
  it('mudam nas seções `notas` e `textos`, e o GET passa a mostrá-los, sem tocar no totem', async () => {
    const { usuarioId, token } = await logado()
    const notas = {
      npsLimiteBaixa: 7,
      npsLimiteBaixissima: 3,
      escalaLimiteBaixa: 4,
      escalaLimiteBaixissima: 2,
      escalaMotivoAteNota: 3,
    }

    const resposta = await mudar({ notas, textos: { limiteCaracteres: 800 } }, token)

    expect(resposta.status).toBe(200)
    const esperado = {
      data: {
        ...comOsTempos(15, 60).data,
        notas: secao(NOTAS, notas),
        textos: secao(TEXTOS, { limiteCaracteres: 800 }),
      },
    }
    expect(resposta.body).toEqual(esperado)
    expect((await ler(token)).body).toEqual(esperado)
    expect(await noBanco()).toEqual(
      [
        { chave: 'escala_limite_baixa', valor: 4 },
        { chave: 'escala_limite_baixissima', valor: 2 },
        { chave: 'escala_motivo_ate_nota', valor: 3 },
        { chave: 'nps_limite_baixa', valor: 7 },
        { chave: 'nps_limite_baixissima', valor: 3 },
        { chave: 'texto_limite_caracteres', valor: 800 },
      ].map((linha) => ({ ...linha, atualizadoPorId: usuarioId })),
    )
  })

  it('as pontas das faixas valem; fora delas ou quebrado, 400 no campo, com a faixa na mensagem', async () => {
    const { token } = await logado()

    for (const corpo of [
      {
        notas: {
          npsLimiteBaixa: 1,
          npsLimiteBaixissima: 0,
          escalaLimiteBaixa: 2,
          escalaLimiteBaixissima: 1,
          escalaMotivoAteNota: 1,
        },
        textos: { limiteCaracteres: 200 },
      },
      {
        notas: {
          npsLimiteBaixa: 8,
          npsLimiteBaixissima: 7,
          escalaLimiteBaixa: 4,
          escalaLimiteBaixissima: 3,
          escalaMotivoAteNota: 4,
        },
        textos: { limiteCaracteres: 1000 },
      },
    ]) {
      expect((await mudar(corpo, token)).status).toBe(200)
    }
    const gravadas = await noBanco()

    const campos = [
      ...Object.entries(NOTAS).map(([campo, faixa]) => ({ secao: 'notas', campo, unidade: '', ...faixa })),
      { secao: 'textos', campo: 'limiteCaracteres', unidade: ' de caracteres', ...TEXTOS.limiteCaracteres },
    ]
    for (const { secao: nome, campo, unidade, minimo, maximo } of campos) {
      for (const valor of [minimo - 1, maximo + 1, minimo + 0.5, String(minimo), null]) {
        const resposta = await mudar({ [nome]: { [campo]: valor } }, token)
        expect(resposta.status, `${campo}: ${valor}`).toBe(400)
        expect(erroDe(resposta).detalhes, `${campo}: ${valor}`).toEqual([
          {
            campo: `${nome}.${campo}`,
            mensagem: `Use um número inteiro${unidade}, de ${minimo} a ${maximo}`,
          },
        ])
      }
    }
    expect(await noBanco()).toEqual(gravadas)
  })

  it('a baixíssima igual à baixa ou acima dela: 400 no campo que veio, conferido com o que está gravado', async () => {
    const { token } = await logado()
    const casos: [object, { campo: string; mensagem: string }[]][] = [
      // Sem linha no banco, o outro limite do par é o padrão.
      [
        { npsLimiteBaixissima: 6 },
        [
          {
            campo: 'notas.npsLimiteBaixissima',
            mensagem: 'Use um número menor que o limite da nota baixa (6)',
          },
        ],
      ],
      [
        { npsLimiteBaixa: 2 },
        [
          {
            campo: 'notas.npsLimiteBaixa',
            mensagem: 'Use um número maior que o limite da nota baixíssima (2)',
          },
        ],
      ],
      [
        { escalaLimiteBaixissima: 3 },
        [
          {
            campo: 'notas.escalaLimiteBaixissima',
            mensagem: 'Use um número menor que o limite da nota baixa (3)',
          },
        ],
      ],
      // Os dois pares errados, cada um com os dois limites no pedido: um problema por par, na baixíssima.
      [
        { npsLimiteBaixa: 4, npsLimiteBaixissima: 5, escalaLimiteBaixa: 2, escalaLimiteBaixissima: 2 },
        [
          {
            campo: 'notas.npsLimiteBaixissima',
            mensagem: 'Use um número menor que o limite da nota baixa (4)',
          },
          {
            campo: 'notas.escalaLimiteBaixissima',
            mensagem: 'Use um número menor que o limite da nota baixa (2)',
          },
        ],
      ],
    ]
    for (const [notas, detalhes] of casos) {
      // O totem certo no mesmo pedido também não entra.
      const resposta = await mudar({ totem: { reinicioSegundos: 12 }, notas }, token)
      expect(resposta.status, JSON.stringify(notas)).toBe(400)
      expect(erroDe(resposta)).toMatchObject({ codigo: 'VALIDACAO', detalhes })
    }
    expect(await noBanco()).toEqual([])
    expect(await auditoria()).toEqual([])

    // Com os dois do par no pedido, vale a ordem entre eles, e não com os de antes.
    expect((await mudar({ notas: { npsLimiteBaixa: 8, npsLimiteBaixissima: 7 } }, token)).status).toBe(200)
    const abaixoDoGravado = await mudar({ notas: { npsLimiteBaixa: 7 } }, token)
    expect(erroDe(abaixoDoGravado).detalhes).toEqual([
      { campo: 'notas.npsLimiteBaixa', mensagem: 'Use um número maior que o limite da nota baixíssima (7)' },
    ])
  })

  it('duas mudanças ao mesmo tempo, cada uma certa sozinha, não deixam a baixíssima acima da baixa', async () => {
    const { token } = await logado()

    // Sozinhas, as duas valem com os padrões (6 e 2): juntas, deixariam a baixa em 3 e a baixíssima em 5. Sem linha
    // no banco, não há o que travar linha a linha.
    for (let rodada = 0; rodada < 5; rodada++) {
      await prisma.configuracao.deleteMany()
      const respostas = await Promise.all([
        mudar({ notas: { npsLimiteBaixa: 3 } }, token),
        mudar({ notas: { npsLimiteBaixissima: 5 } }, token),
      ])

      expect(respostas.map(({ status }) => status).sort()).toEqual([200, 400])
      expect(await noBanco()).toHaveLength(1)
    }
  })

  it('a mudança fica na auditoria, com o nome de cada campo no registro de ações', async () => {
    const { token } = await logado()
    await mudar(
      { notas: { npsLimiteBaixa: 7, escalaMotivoAteNota: 3 }, textos: { limiteCaracteres: 400 } },
      token,
    )

    expect(await auditoria()).toMatchObject([
      {
        acao: 'edicao_de_configuracoes',
        dados: {
          antes: { nps_limite_baixa: 6, escala_motivo_ate_nota: 2, texto_limite_caracteres: 500 },
          depois: { nps_limite_baixa: 7, escala_motivo_ate_nota: 3, texto_limite_caracteres: 400 },
        },
      },
    ])
    const registro = await request(app)
      .get('/api/v1/auditoria')
      .query({ acao: 'edicao_de_configuracoes' })
      .set('Authorization', bearer(token))
    expect(registro.body).toMatchObject({
      data: [
        {
          mudancas: [
            { campo: 'npsLimiteBaixa', antes: 6, depois: 7 },
            { campo: 'escalaMotivoAteNota', antes: 2, depois: 3 },
            { campo: 'textoLimiteCaracteres', antes: 500, depois: 400 },
          ],
        },
      ],
    })
  })
})

describe('GET /configuracoes/limites-de-nota', () => {
  const lerLimites = (token?: string) => {
    const pedido = request(app).get(`${CAMINHO}/limites-de-nota`)
    return token ? pedido.set('Authorization', bearer(token)) : pedido
  }

  it('sem login, 401; os quatro perfis leem só os quatro limites, o padrão ou o gravado', async () => {
    await prisma.configuracao.create({ data: { chave: 'nps_limite_baixa', valor: 7 } })
    const setor = await criarSetor()

    expect((await lerLimites()).status).toBe(401)
    for (const perfil of ['SUPER_ADMIN', ...SEM_A_PERMISSAO] as Perfil[]) {
      const { token } = await logado({ perfil, setorIds: perfil === 'SUPER_ADMIN' ? [] : [setor.id] })
      const resposta = await lerLimites(token)
      expect(resposta.status, perfil).toBe(200)
      expect(resposta.body, perfil).toEqual({
        data: { npsLimiteBaixa: 7, npsLimiteBaixissima: 2, escalaLimiteBaixa: 3, escalaLimiteBaixissima: 1 },
      })
    }
  })

  it('sem a permissão `dashboard:ver`, 403', async () => {
    const { token } = await logado({ perfil: 'VISUALIZADOR' })
    const autenticar = authService.autenticar.bind(authService)
    const espiao = vi.spyOn(authService, 'autenticar').mockImplementation(async (recebido) => ({
      ...(await autenticar(recebido)),
      permissoes: [],
    }))
    try {
      expect((await lerLimites(token)).status).toBe(403)
    } finally {
      espiao.mockRestore()
    }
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
