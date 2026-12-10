import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import {
  CABECALHO_DO_COMPLEMENTO,
  MENSAGEM_JA_ENVIADA,
  MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO,
  MENSAGEM_PRAZO_DA_AVALIACAO,
  MENSAGENS_DOS_ITENS,
} from '../../src/modules/pesquisa/pesquisa.schemas'
import { pesquisaRepository } from '../../src/modules/pesquisa/pesquisa.repository'
import { CONFIGURACOES_PADRAO } from '../../src/shared/constants/configuracoes'
import { emitirTokenDeAcesso, hashDoToken } from '../../src/shared/security/tokens'
import { criarCategoria } from '../factories/categorias'
import { criarPergunta } from '../factories/perguntas'
import { criarSetor } from '../factories/setores'
import { criarTurno } from '../factories/turnos'
import { criarUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer } from '../helpers/sessao'

// Ticket 30: cada resposta da pesquisa é gravada na hora, e a avaliação existe mesmo sem a nota de 0 a 10. Cada
// teste ganha um app novo, com o contador do limite de envios zerado.
let app: ReturnType<typeof createApp>

const IP_DO_PACIENTE = '198.51.100.20'
const TRINTA_MINUTOS_MS = 30 * 60 * 1000
const LIMITE = 'Muitas avaliações enviadas desta rede. Espere alguns minutos e tente de novo.'

beforeEach(async () => {
  await limparBanco()
  app = createApp()
})

afterAll(async () => {
  await prisma.$disconnect()
})

interface Criada {
  id: number
  classificacao: string
  concluida: boolean
  tokenComplemento: string
  expiraEm: string
}

interface ErroDaApi {
  codigo: string
  mensagem: string
  detalhes: { campo: string; mensagem: string }[]
}

function dados<T>(resposta: request.Response): T {
  return (resposta.body as { data: T }).data
}

function erroDe(resposta: request.Response): ErroDaApi {
  return (resposta.body as { erro: ErroDaApi }).erro
}

/** O Pronto Atendimento, com duas perguntas de 1 a 5 e um sim ou não, e o Raio-X, com uma de 1 a 5. */
async function cenario() {
  const [pronto, raioX, turno, categoria] = await Promise.all([
    criarSetor({ nome: 'Pronto Atendimento', slug: 'pronto-atendimento' }),
    criarSetor({ nome: 'Raio-X', slug: 'raio-x' }),
    criarTurno(),
    criarCategoria(),
  ])
  const recepcao = await criarPergunta({
    setorId: pronto.id,
    categoriaId: categoria.id,
    texto: 'Como foi a recepção?',
    ordem: 1,
  })
  const espera = await criarPergunta({
    setorId: pronto.id,
    categoriaId: categoria.id,
    texto: 'Como foi a espera?',
    ordem: 2,
  })
  const horario = await criarPergunta({
    setorId: pronto.id,
    categoriaId: categoria.id,
    tipo: 'SIM_NAO',
    texto: 'Você foi atendido no horário?',
    ordem: 3,
  })
  const exame = await criarPergunta({
    setorId: raioX.id,
    categoriaId: categoria.id,
    texto: 'Como foi o exame?',
  })
  return { pronto, raioX, turno, recepcao, espera, horario, exame }
}

/** A criação da avaliação, na primeira resposta, sem a nota, se o teste não pedir outra coisa. */
function primeiraResposta(turnoId: number, itens: object[], mudancas: object = {}) {
  return {
    chaveIdempotencia: randomUUID(),
    canal: 'WEB',
    dataAtendimento: '2026-11-20',
    turnoId,
    itens,
    ...mudancas,
  }
}

function criar(slug: string, corpo: object, ip = IP_DO_PACIENTE) {
  return request(app).post(`/api/v1/publico/setores/${slug}/respostas`).set('X-Forwarded-For', ip).send(corpo)
}

function comToken(pedido: request.Test, token: string | undefined) {
  return token === undefined ? pedido : pedido.set(CABECALHO_DO_COMPLEMENTO, token)
}

function gravarItem(id: number, perguntaId: number, token: string | undefined, corpo: object) {
  return comToken(request(app).put(`/api/v1/publico/respostas/${id}/itens/${perguntaId}`), token).send(corpo)
}

function apagarItem(id: number, perguntaId: number, token: string | undefined) {
  return comToken(request(app).delete(`/api/v1/publico/respostas/${id}/itens/${perguntaId}`), token)
}

function gravarNota(id: number, token: string | undefined, nps: number) {
  return comToken(request(app).put(`/api/v1/publico/respostas/${id}/nps`), token).send({ nps })
}

function complementar(id: number, token: string) {
  return request(app)
    .post(`/api/v1/publico/respostas/${id}/complemento`)
    .set(CABECALHO_DO_COMPLEMENTO, token)
    .send({ comentario: { tipo: 'RECLAMACAO', texto: 'Esperei muito na triagem.' } })
}

function enviarGeral(corpo: object, ip = IP_DO_PACIENTE) {
  return request(app).post('/api/v1/publico/respostas').set('X-Forwarded-For', ip).send(corpo)
}

/** Cria a avaliação pela rota e devolve o que a criação devolveu, conferindo o 201. */
async function criada(slug: string, corpo: object): Promise<Criada> {
  const resposta = await criar(slug, corpo)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
  return dados<Criada>(resposta)
}

function noBanco(id: number) {
  return prisma.resposta.findUniqueOrThrow({
    where: { id },
    include: { itens: { orderBy: { id: 'asc' } }, comentario: true },
  })
}

async function tokenDoPainel() {
  return emitirTokenDeAcesso((await criarUsuario({ perfil: 'SUPER_ADMIN' })).id)
}

describe('a avaliação nasce na primeira resposta e termina na nota de 0 a 10', () => {
  it('a primeira resposta cria a avaliação aberta; as seguintes e a nota gravam pelo token', async () => {
    const { turno, recepcao, espera, horario } = await cenario()

    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
    )
    expect(avaliacao).toMatchObject({ classificacao: 'NORMAL', concluida: false })
    expect(await noBanco(avaliacao.id)).toMatchObject({
      nps: null,
      concluidaEm: null,
      tokenComplementoHash: hashDoToken(avaliacao.tokenComplemento),
      itens: [{ perguntaId: recepcao.id, valorNumero: 4 }],
    })

    const antes = Date.now()
    const segunda = await gravarItem(avaliacao.id, espera.id, avaliacao.tokenComplemento, {
      valorNumero: 2,
      motivo: '  Esperei muito para ser chamado.  ',
    })
    expect(segunda.status, JSON.stringify(segunda.body)).toBe(200)
    const gravada = dados<{ id: number; classificacao: string; concluida: boolean; expiraEm: string }>(
      segunda,
    )
    expect(gravada).toEqual({
      id: avaliacao.id,
      classificacao: 'BAIXA',
      concluida: false,
      expiraEm: expect.any(String) as string,
    })
    // Cada gravação estende o prazo do token: 30 minutos depois dela.
    expect(new Date(gravada.expiraEm).getTime()).toBeGreaterThanOrEqual(antes + TRINTA_MINUTOS_MS)

    await gravarItem(avaliacao.id, horario.id, avaliacao.tokenComplemento, { valorTexto: 'NAO' }).expect(200)
    const nota = await gravarNota(avaliacao.id, avaliacao.tokenComplemento, 9)

    expect(nota.status).toBe(200)
    expect(dados(nota)).toMatchObject({ id: avaliacao.id, classificacao: 'BAIXA', concluida: true })
    const concluida = await noBanco(avaliacao.id)
    expect(concluida).toMatchObject({
      nps: 9,
      classificacao: 'BAIXA',
      tokenComplementoExpiraEm: new Date(dados<{ expiraEm: string }>(nota).expiraEm),
      itens: [
        { perguntaId: recepcao.id, valorNumero: 4, motivo: null },
        { perguntaId: espera.id, valorNumero: 2, motivo: 'Esperei muito para ser chamado.' },
        { perguntaId: horario.id, valorNumero: null, valorTexto: 'NAO' },
      ],
    })
    expect(concluida.concluidaEm).not.toBeNull()
    expect(concluida.concluidaEm!.getTime()).toBeGreaterThanOrEqual(concluida.enviadoEm.getTime())
    expect(concluida.atualizadoEm.getTime()).toBeGreaterThanOrEqual(concluida.concluidaEm!.getTime())
  })

  it('voltar e trocar troca a resposta; voltar e pular a apaga; a classificação acompanha', async () => {
    const { turno, recepcao, espera, horario } = await cenario()
    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 1 }]),
    )
    const token = avaliacao.tokenComplemento
    expect(avaliacao.classificacao).toBe('BAIXISSIMA')
    const [item] = (await noBanco(avaliacao.id)).itens

    const trocada = await gravarItem(avaliacao.id, recepcao.id, token, { valorNumero: 5 })
    expect(dados(trocada)).toMatchObject({ classificacao: 'NORMAL' })
    // A troca fica no mesmo item: a ordem em que a pessoa respondeu não muda.
    expect((await noBanco(avaliacao.id)).itens).toEqual([
      expect.objectContaining({ id: item!.id, valorNumero: 5 }),
    ])

    await gravarItem(avaliacao.id, espera.id, token, { valorNumero: 3 }).expect(200)
    const pulada = await apagarItem(avaliacao.id, espera.id, token)
    expect(pulada.status).toBe(200)
    expect(dados(pulada)).toMatchObject({ classificacao: 'NORMAL', concluida: false })
    // Sem resposta para apagar, nada muda.
    await apagarItem(avaliacao.id, espera.id, token).expect(200)
    expect((await noBanco(avaliacao.id)).itens.map(({ perguntaId }) => perguntaId)).toEqual([recepcao.id])

    // A pessoa pula a única resposta: a avaliação fica vazia e some do painel, mas continua aberta.
    await apagarItem(avaliacao.id, recepcao.id, token).expect(200)
    const painel = await tokenDoPainel()
    const lista = await request(app).get('/api/v1/respostas').set('Authorization', bearer(painel))
    expect(lista.body.meta.total).toBe(0)
    await request(app)
      .get(`/api/v1/respostas/${avaliacao.id}`)
      .set('Authorization', bearer(painel))
      .expect(404)

    await gravarItem(avaliacao.id, horario.id, token, { valorTexto: 'SIM' }).expect(200)
    const deNovo = await request(app).get('/api/v1/respostas').set('Authorization', bearer(painel))
    expect(deNovo.body.data).toEqual([
      expect.objectContaining({ id: avaliacao.id, concluida: false, nps: null }),
    ])
  })

  it('depois da nota, as respostas não mudam (409); a mesma nota devolve a avaliação, e outra nota dá 409', async () => {
    const { turno, recepcao, espera } = await cenario()
    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
    )
    const token = avaliacao.tokenComplemento
    await gravarNota(avaliacao.id, token, 8).expect(200)

    for (const pedido of [
      gravarItem(avaliacao.id, espera.id, token, { valorNumero: 3 }),
      apagarItem(avaliacao.id, recepcao.id, token),
      gravarNota(avaliacao.id, token, 3),
    ]) {
      const resposta = await pedido
      expect(resposta.status).toBe(409)
      expect(erroDe(resposta)).toMatchObject({ codigo: 'CONFLITO', mensagem: MENSAGEM_JA_ENVIADA })
    }
    const mesmaNota = await gravarNota(avaliacao.id, token, 8)
    expect(mesmaNota.status).toBe(200)
    expect(dados(mesmaNota)).toMatchObject({ id: avaliacao.id, classificacao: 'NORMAL', concluida: true })
    expect(await noBanco(avaliacao.id)).toMatchObject({ nps: 8, itens: [{ perguntaId: recepcao.id }] })
  })

  it('sem o token, com o de outra avaliação, vencido ou já usado pelo complemento: 401, sem gravar', async () => {
    const { turno, recepcao, espera } = await cenario()
    const primeira = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
    )
    const segunda = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 5 }]),
    )

    const semToken = [
      gravarItem(primeira.id, espera.id, undefined, { valorNumero: 3 }),
      apagarItem(primeira.id, recepcao.id, undefined),
      gravarNota(primeira.id, undefined, 7),
      gravarItem(primeira.id, espera.id, segunda.tokenComplemento, { valorNumero: 3 }),
      gravarNota(primeira.id, segunda.tokenComplemento, 7),
    ]
    for (const pedido of semToken) {
      const resposta = await pedido
      expect(resposta.status).toBe(401)
      expect(erroDe(resposta)).toMatchObject({
        codigo: 'NAO_AUTENTICADO',
        mensagem: MENSAGEM_PRAZO_DA_AVALIACAO,
      })
    }

    await prisma.resposta.update({
      where: { id: primeira.id },
      data: { tokenComplementoExpiraEm: new Date(Date.now() - 1000) },
    })
    await gravarItem(primeira.id, espera.id, primeira.tokenComplemento, { valorNumero: 3 }).expect(401)
    await gravarNota(primeira.id, primeira.tokenComplemento, 7).expect(401)
    expect(await noBanco(primeira.id)).toMatchObject({ nps: null, itens: [{ perguntaId: recepcao.id }] })

    await gravarNota(segunda.id, segunda.tokenComplemento, 9).expect(200)
    await complementar(segunda.id, segunda.tokenComplemento).expect(204)
    await gravarNota(segunda.id, segunda.tokenComplemento, 9).expect(401)
  })

  it('a pergunta tem de ser uma ativa do setor da avaliação, com as regras de valor do envio: 400 no campo', async () => {
    const { turno, recepcao, espera, horario, exame } = await cenario()
    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
    )
    const token = avaliacao.tokenComplemento
    const ateNota = CONFIGURACOES_PADRAO.escala_motivo_ate_nota

    const casos: [request.Test, { campo: string; mensagem: string }][] = [
      [
        gravarItem(avaliacao.id, exame.id, token, { valorNumero: 3 }),
        { campo: 'perguntaId', mensagem: MENSAGENS_DOS_ITENS.foraDaPesquisa },
      ],
      [
        gravarItem(avaliacao.id, espera.id, token, { valorNumero: 6 }),
        { campo: 'valorNumero', mensagem: MENSAGENS_DOS_ITENS.escala },
      ],
      [
        gravarItem(avaliacao.id, espera.id, token, { valorNumero: ateNota + 1, motivo: 'Demorou.' }),
        { campo: 'motivo', mensagem: MENSAGENS_DOS_ITENS.motivoForaDaNota(ateNota) },
      ],
      [
        gravarItem(avaliacao.id, horario.id, token, { valorTexto: 'TALVEZ' }),
        { campo: 'valorTexto', mensagem: MENSAGENS_DOS_ITENS.simNao },
      ],
    ]
    for (const [pedido, detalhe] of casos) {
      const resposta = await pedido
      expect(resposta.status).toBe(400)
      expect(erroDe(resposta).detalhes).toEqual([detalhe])
    }

    await prisma.pergunta.update({ where: { id: espera.id }, data: { ativa: false } })
    const desativada = await gravarItem(avaliacao.id, espera.id, token, { valorNumero: 3 })
    expect(erroDe(desativada).detalhes).toEqual([
      { campo: 'perguntaId', mensagem: MENSAGENS_DOS_ITENS.foraDaPesquisa },
    ])
    expect((await noBanco(avaliacao.id)).itens).toHaveLength(1)
  })

  it('o comentário e o telefone vêm depois da nota: o complemento antes dela dá 409, e o token continua valendo', async () => {
    const { turno, recepcao } = await cenario()
    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 2 }]),
    )

    const antes = await complementar(avaliacao.id, avaliacao.tokenComplemento)
    expect(antes.status).toBe(409)
    expect(erroDe(antes)).toMatchObject({ codigo: 'CONFLITO', mensagem: MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO })

    await gravarNota(avaliacao.id, avaliacao.tokenComplemento, 4).expect(200)
    await complementar(avaliacao.id, avaliacao.tokenComplemento).expect(204)
    expect((await noBanco(avaliacao.id)).comentario).toMatchObject({ tipo: 'RECLAMACAO' })
  })

  it('no banco, cada gravação confere de novo que a avaliação está aberta: a concluída no meio do caminho não muda', async () => {
    const { turno, recepcao } = await cenario()
    const avaliacao = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
    )
    // Outro pedido conclui a avaliação depois que este já conferiu o token no service.
    await gravarNota(avaliacao.id, avaliacao.tokenComplemento, 9).expect(200)
    const agora = new Date()
    const hash = hashDoToken(avaliacao.tokenComplemento)

    for (const mudanca of [
      { tipo: 'apagar', perguntaId: recepcao.id },
      { tipo: 'nota', nps: 0 },
    ] as const) {
      const gravada = await pesquisaRepository.mudar(
        avaliacao.id,
        hash,
        agora,
        new Date(agora.getTime() + TRINTA_MINUTOS_MS),
        mudanca,
        () => 'BAIXISSIMA',
      )
      expect(gravada).toBeNull()
    }
    expect(await noBanco(avaliacao.id)).toMatchObject({
      nps: 9,
      classificacao: 'NORMAL',
      itens: [{ perguntaId: recepcao.id }],
    })
  })

  it('a avaliação sem a nota conta nas notas de 1 a 5 e nas notas baixas, e não no NPS', async () => {
    const { turno, recepcao } = await cenario()
    const interrompida = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 1 }]),
    )
    await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 5 }], { nps: 10 }),
    )
    const painel = await tokenDoPainel()
    const periodo = { inicio: '2026-11-20', fim: '2026-11-20', base: 'ATENDIMENTO' }

    const resumo = await request(app)
      .get('/api/v1/dashboard/resumo')
      .query(periodo)
      .set('Authorization', bearer(painel))

    expect(resumo.status, JSON.stringify(resumo.body)).toBe(200)
    expect(dados(resumo)).toMatchObject({
      nps: 100,
      total: 1,
      avaliacoes: 2,
      promotores: 1,
      notasBaixas: 1,
      baixissimas: 1,
      mediaEscala: 3,
    })
    const interrompidas = await request(app)
      .get('/api/v1/respostas')
      .query({ ...periodo, situacao: 'INTERROMPIDA' })
      .set('Authorization', bearer(painel))
    expect((interrompidas.body as { data: { id: number }[] }).data.map(({ id }) => id)).toEqual([
      interrompida.id,
    ])
  })
})

describe('a mesma chave e o envio com tudo de uma vez', () => {
  it('o reenvio da primeira resposta devolve a mesma avaliação, com um token novo, que substitui o anterior', async () => {
    const { turno, recepcao, espera } = await cenario()
    const corpo = primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }])
    const primeira = await criada('pronto-atendimento', corpo)

    const reenviada = await criada('pronto-atendimento', corpo)

    expect(reenviada).toMatchObject({ id: primeira.id, classificacao: 'NORMAL', concluida: false })
    expect(reenviada.tokenComplemento).not.toBe(primeira.tokenComplemento)
    await gravarItem(primeira.id, espera.id, primeira.tokenComplemento, { valorNumero: 3 }).expect(401)
    await gravarItem(primeira.id, espera.id, reenviada.tokenComplemento, { valorNumero: 3 }).expect(200)
    expect(await prisma.resposta.count()).toBe(1)
  })

  it('na nota, o envio com tudo completa a avaliação aberta: troca as respostas, tira as que não vieram e conclui', async () => {
    const { turno, recepcao, espera, horario } = await cenario()
    const corpo = primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }])
    const avaliacao = await criada('pronto-atendimento', corpo)
    await gravarItem(avaliacao.id, espera.id, avaliacao.tokenComplemento, { valorNumero: 2 }).expect(200)

    // A pessoa trocou a recepção para 1 e pulou a espera, mas essas gravações falharam: tudo vai na nota.
    const tudo = {
      ...corpo,
      itens: [
        { perguntaId: recepcao.id, valorNumero: 1, motivo: 'Ninguém me atendeu.' },
        { perguntaId: horario.id, valorTexto: 'SIM' },
      ],
      nps: 7,
    }
    const concluida = await criada('pronto-atendimento', tudo)

    expect(concluida).toMatchObject({ id: avaliacao.id, classificacao: 'BAIXISSIMA', concluida: true })
    const noFim = await noBanco(avaliacao.id)
    expect(noFim).toMatchObject({
      nps: 7,
      classificacao: 'BAIXISSIMA',
      itens: [
        { perguntaId: recepcao.id, valorNumero: 1, motivo: 'Ninguém me atendeu.' },
        { perguntaId: horario.id, valorTexto: 'SIM' },
      ],
    })
    expect(noFim.concluidaEm).not.toBeNull()

    // De novo, com a avaliação concluída: nada muda.
    const outraVez = await criada('pronto-atendimento', { ...tudo, itens: [], nps: 0 })
    expect(outraVez).toMatchObject({ id: avaliacao.id, classificacao: 'BAIXISSIMA', concluida: true })
    expect(await noBanco(avaliacao.id)).toMatchObject({ nps: 7, itens: noFim.itens })
  })

  it('a chave já usada noutro setor dá 409, e o reenvio com um item errado na avaliação aberta, 400', async () => {
    const { turno, recepcao, exame } = await cenario()
    const corpo = primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }])
    const avaliacao = await criada('pronto-atendimento', corpo)

    const noRaioX = await criar('raio-x', { ...corpo, itens: [{ perguntaId: exame.id, valorNumero: 4 }] })
    expect(noRaioX.status).toBe(409)
    expect(erroDe(noRaioX).mensagem).toBe(MENSAGEM_JA_ENVIADA)

    const errado = await criar('pronto-atendimento', {
      ...corpo,
      itens: [{ perguntaId: exame.id, valorNumero: 4 }],
    })
    expect(errado.status).toBe(400)
    expect(erroDe(errado).detalhes).toEqual([
      { campo: 'itens.0', mensagem: MENSAGENS_DOS_ITENS.foraDaPesquisa },
    ])
    expect(await noBanco(avaliacao.id)).toMatchObject({ nps: null, itens: [{ valorNumero: 4 }] })
  })
})

describe('pesquisa geral', () => {
  it('a avaliação de cada setor nasce na primeira resposta dele, e a nota conclui as que nasceram e cria as outras', async () => {
    const { turno, recepcao, espera, exame } = await cenario()
    await criarSetor({ nome: 'Laboratório', slug: 'laboratorio' })
    const chaveDaPesquisaGeral = randomUUID()
    const chaves = { pronto: randomUUID(), raioX: randomUUID(), laboratorio: randomUUID() }
    const doPronto = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 2 }], {
        chaveIdempotencia: chaves.pronto,
        chaveDaPesquisaGeral,
      }),
    )
    const doRaioX = await criada(
      'raio-x',
      primeiraResposta(turno.id, [{ perguntaId: exame.id, valorNumero: 5 }], {
        chaveIdempotencia: chaves.raioX,
        chaveDaPesquisaGeral,
      }),
    )
    await gravarItem(doPronto.id, espera.id, doPronto.tokenComplemento, { valorNumero: 4 }).expect(200)

    const envio = {
      canal: 'WEB',
      dataAtendimento: '2026-11-20',
      turnoId: turno.id,
      nps: 8,
      chaveDaPesquisaGeral,
      setores: [
        {
          slug: 'pronto-atendimento',
          chaveIdempotencia: chaves.pronto,
          itens: [
            { perguntaId: recepcao.id, valorNumero: 2 },
            { perguntaId: espera.id, valorNumero: 4 },
          ],
        },
        {
          slug: 'raio-x',
          chaveIdempotencia: chaves.raioX,
          itens: [{ perguntaId: exame.id, valorNumero: 5 }],
        },
        { slug: 'laboratorio', chaveIdempotencia: chaves.laboratorio, itens: [] },
      ],
    }
    const resposta = await enviarGeral(envio)

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
    const criadas = dados<(Criada & { slug: string })[]>(resposta)
    expect(
      criadas.map(({ slug, id, classificacao, concluida }) => ({ slug, id, classificacao, concluida })),
    ).toEqual([
      { slug: 'pronto-atendimento', id: doPronto.id, classificacao: 'BAIXA', concluida: true },
      { slug: 'raio-x', id: doRaioX.id, classificacao: 'NORMAL', concluida: true },
      { slug: 'laboratorio', id: expect.any(Number) as number, classificacao: 'NORMAL', concluida: true },
    ])
    const gravadas = await prisma.resposta.findMany({ orderBy: { id: 'asc' }, include: { itens: true } })
    expect(gravadas.map(({ nps, concluidaEm, itens }) => [nps, concluidaEm !== null, itens.length])).toEqual([
      [8, true, 2],
      [8, true, 1],
      [8, true, 0],
    ])

    // O reenvio, com as três concluídas, as devolve como foram gravadas.
    const reenvio = await enviarGeral(envio)
    expect(reenvio.status).toBe(201)
    expect(dados<Criada[]>(reenvio).map(({ id }) => id)).toEqual(criadas.map(({ id }) => id))
    expect(await prisma.resposta.count()).toBe(3)
  })

  it('no totem da pesquisa geral, o canal TOTEM fica em todos os setores: nos que nasceram aos poucos e nos que a nota cria', async () => {
    const { pronto, raioX, turno, recepcao, espera, exame } = await cenario()
    const laboratorio = await criarSetor({ nome: 'Laboratório', slug: 'laboratorio' })
    const chaveDaPesquisaGeral = randomUUID()
    const chaves = { pronto: randomUUID(), raioX: randomUUID(), laboratorio: randomUUID() }
    const doPronto = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 5 }], {
        canal: 'TOTEM',
        chaveIdempotencia: chaves.pronto,
        chaveDaPesquisaGeral,
      }),
    )
    await gravarItem(doPronto.id, espera.id, doPronto.tokenComplemento, { valorNumero: 4 }).expect(200)
    await criada(
      'raio-x',
      primeiraResposta(turno.id, [{ perguntaId: exame.id, valorNumero: 5 }], {
        canal: 'TOTEM',
        chaveIdempotencia: chaves.raioX,
        chaveDaPesquisaGeral,
      }),
    )

    const resposta = await enviarGeral({
      canal: 'TOTEM',
      dataAtendimento: '2026-11-20',
      turnoId: turno.id,
      nps: 10,
      chaveDaPesquisaGeral,
      setores: [
        {
          slug: 'pronto-atendimento',
          chaveIdempotencia: chaves.pronto,
          itens: [
            { perguntaId: recepcao.id, valorNumero: 5 },
            { perguntaId: espera.id, valorNumero: 4 },
          ],
        },
        {
          slug: 'raio-x',
          chaveIdempotencia: chaves.raioX,
          itens: [{ perguntaId: exame.id, valorNumero: 5 }],
        },
        { slug: 'laboratorio', chaveIdempotencia: chaves.laboratorio, itens: [] },
      ],
    })

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
    const gravadas = await prisma.resposta.findMany({ orderBy: { id: 'asc' } })
    expect(
      gravadas.map(({ setorId, canal, nps, concluidaEm }) => [setorId, canal, nps, concluidaEm !== null]),
    ).toEqual([
      [pronto.id, 'TOTEM', 10, true],
      [raioX.id, 'TOTEM', 10, true],
      [laboratorio.id, 'TOTEM', 10, true],
    ])
  })

  it('só parte das avaliações concluída dá 409, sem gravar nada', async () => {
    const { turno, recepcao, exame } = await cenario()
    const chaves = { pronto: randomUUID(), raioX: randomUUID() }
    const aberta = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }], {
        chaveIdempotencia: chaves.pronto,
      }),
    )
    await criada(
      'raio-x',
      primeiraResposta(turno.id, [{ perguntaId: exame.id, valorNumero: 4 }], {
        chaveIdempotencia: chaves.raioX,
        nps: 9,
      }),
    )

    const resposta = await enviarGeral({
      canal: 'WEB',
      dataAtendimento: '2026-11-20',
      turnoId: turno.id,
      nps: 6,
      setores: [
        { slug: 'pronto-atendimento', chaveIdempotencia: chaves.pronto, itens: [] },
        { slug: 'raio-x', chaveIdempotencia: chaves.raioX, itens: [] },
      ],
    })

    expect(resposta.status).toBe(409)
    expect(erroDe(resposta).mensagem).toBe(MENSAGEM_JA_ENVIADA)
    expect(await noBanco(aberta.id)).toMatchObject({ nps: null, itens: [{ perguntaId: recepcao.id }] })
  })
})

describe('limite por IP', () => {
  it('a pesquisa geral conta uma vez, mesmo criando cada setor numa chamada; as gravações pelo token não contam', async () => {
    const { turno, recepcao, espera, exame } = await cenario()

    // 29 criações recusadas contam; a pesquisa geral, com a chave dela, conta uma vez: a 30ª.
    for (let criacoes = 0; criacoes < 29; criacoes += 1) await criar('raio-x', {}).expect(400)
    const chaveDaPesquisaGeral = randomUUID()
    const chaves = { pronto: randomUUID(), raioX: randomUUID() }
    const doPronto = await criada(
      'pronto-atendimento',
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }], {
        chaveIdempotencia: chaves.pronto,
        chaveDaPesquisaGeral,
      }),
    )
    await criada(
      'raio-x',
      primeiraResposta(turno.id, [{ perguntaId: exame.id, valorNumero: 4 }], {
        chaveIdempotencia: chaves.raioX,
        chaveDaPesquisaGeral,
      }),
    )
    for (let gravacoes = 0; gravacoes < 3; gravacoes += 1) {
      await gravarItem(doPronto.id, espera.id, doPronto.tokenComplemento, { valorNumero: 3 }).expect(200)
    }
    await enviarGeral({
      canal: 'WEB',
      dataAtendimento: '2026-11-20',
      turnoId: turno.id,
      nps: 9,
      chaveDaPesquisaGeral,
      setores: [
        { slug: 'pronto-atendimento', chaveIdempotencia: chaves.pronto, itens: [] },
        { slug: 'raio-x', chaveIdempotencia: chaves.raioX, itens: [] },
      ],
    }).expect(201)

    // A próxima criação, sem chave ou com outra pesquisa geral, passa do limite.
    for (const corpo of [
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }]),
      primeiraResposta(turno.id, [{ perguntaId: recepcao.id, valorNumero: 4 }], {
        chaveDaPesquisaGeral: randomUUID(),
      }),
    ]) {
      const bloqueada = await criar('pronto-atendimento', corpo)
      expect(bloqueada.status).toBe(429)
      expect(erroDe(bloqueada)).toMatchObject({ codigo: 'LIMITE_ATINGIDO', mensagem: LIMITE })
    }
    expect(await prisma.resposta.count()).toBe(2)
  })
})
