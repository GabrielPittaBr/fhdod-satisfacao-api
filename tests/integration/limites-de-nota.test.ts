import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import { CABECALHO_DO_COMPLEMENTO } from '../../src/modules/pesquisa/pesquisa.schemas'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarCategoria } from '../factories/categorias'
import { criarPergunta } from '../factories/perguntas'
import { criarResposta } from '../factories/respostas'
import { criarSetor } from '../factories/setores'
import { criarTurno } from '../factories/turnos'
import { criarUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer } from '../helpers/sessao'

// Ticket 35: cada avaliação guarda os limites de nota com que nasceu. Mudar um limite pelo painel vale para as novas,
// e nunca para as que já existem: nem na classificação gravada, nem na de cada nota do detalhe.

const app = createApp()
const COM_OS_PADROES = {
  npsLimiteBaixa: 6,
  npsLimiteBaixissima: 2,
  escalaLimiteBaixa: 3,
  escalaLimiteBaixissima: 1,
}
/** Bem diferentes dos padrões: a nota 4 vira baixa, e a 8, também. */
const NOVOS = { npsLimiteBaixa: 8, npsLimiteBaixissima: 7, escalaLimiteBaixa: 4, escalaLimiteBaixissima: 3 }

let admin: string

beforeEach(async () => {
  await limparBanco()
  admin = await emitirTokenDeAcesso((await criarUsuario({ perfil: 'SUPER_ADMIN' })).id)
})

afterAll(async () => {
  await prisma.$disconnect()
})

interface Criada {
  id: number
  classificacao: string
  tokenComplemento: string
}

function dados<T>(resposta: request.Response, status: number): T {
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(status)
  return (resposta.body as { data: T }).data
}

async function configurar(corpo: object) {
  const resposta = await request(app)
    .patch('/api/v1/configuracoes')
    .set('Authorization', bearer(admin))
    .send(corpo)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
}

/** Dois setores, cada um com uma pergunta de 1 a 5, e um turno. */
async function cenario() {
  const [pronto, raioX, turno, categoria] = await Promise.all([
    criarSetor({ slug: 'pronto-atendimento' }),
    criarSetor({ slug: 'raio-x' }),
    criarTurno(),
    criarCategoria(),
  ])
  const recepcao = await criarPergunta({ setorId: pronto.id, categoriaId: categoria.id, ordem: 1 })
  const espera = await criarPergunta({ setorId: pronto.id, categoriaId: categoria.id, ordem: 2 })
  const exame = await criarPergunta({ setorId: raioX.id, categoriaId: categoria.id })
  return { pronto, raioX, turno, categoria, recepcao, espera, exame }
}

/** O que todo envio leva. */
function envio(turnoId: number, mudancas: object) {
  return { canal: 'WEB', dataAtendimento: '2026-11-20', turnoId, ...mudancas }
}

/** A avaliação que nasce num setor, com estas respostas e, se vier, a nota de 0 a 10. */
async function criar(slug: string, turnoId: number, mudancas: object) {
  const corpo = { chaveIdempotencia: randomUUID(), ...envio(turnoId, mudancas) }
  const resposta = await request(app).post(`/api/v1/publico/setores/${slug}/respostas`).send(corpo)
  return { ...dados<Criada>(resposta, 201), corpo }
}

async function gravarItem({ id, tokenComplemento }: Criada, perguntaId: number, corpo: object) {
  const resposta = await request(app)
    .put(`/api/v1/publico/respostas/${id}/itens/${perguntaId}`)
    .set(CABECALHO_DO_COMPLEMENTO, tokenComplemento)
    .send(corpo)
  return dados<Criada>(resposta, 200).classificacao
}

async function concluir({ id, tokenComplemento }: Criada, nps: number) {
  const resposta = await request(app)
    .put(`/api/v1/publico/respostas/${id}/nps`)
    .set(CABECALHO_DO_COMPLEMENTO, tokenComplemento)
    .send({ nps })
  return dados<Criada>(resposta, 200).classificacao
}

/** A classificação da avaliação e a de cada nota, como o painel as mostra. */
async function noPainel(id: number) {
  const resposta = await request(app).get(`/api/v1/respostas/${id}`).set('Authorization', bearer(admin))
  const { classificacao, itens } = dados<{ classificacao: string; itens: { classificacao: string }[] }>(
    resposta,
    200,
  )
  return { classificacao, notas: itens.map((item) => item.classificacao) }
}

function limitesNoBanco(id: number) {
  return prisma.resposta.findUniqueOrThrow({
    where: { id },
    select: {
      npsLimiteBaixa: true,
      npsLimiteBaixissima: true,
      escalaLimiteBaixa: true,
      escalaLimiteBaixissima: true,
    },
  })
}

describe('mudar um limite não reclassifica o passado', () => {
  it('a avaliação de antes continua igual, na classificação e em cada nota do detalhe; a nova usa os novos', async () => {
    const { turno, recepcao } = await cenario()
    const respostas = { itens: [{ perguntaId: recepcao.id, valorNumero: 4 }], nps: 9 }
    const antiga = await criar('pronto-atendimento', turno.id, respostas)
    expect(antiga.classificacao).toBe('NORMAL')

    await configurar({ notas: NOVOS })
    const nova = await criar('pronto-atendimento', turno.id, respostas)

    expect(await noPainel(antiga.id)).toEqual({ classificacao: 'NORMAL', notas: ['NORMAL'] })
    expect(await limitesNoBanco(antiga.id)).toEqual(COM_OS_PADROES)
    expect(nova.classificacao).toBe('BAIXA')
    expect(await noPainel(nova.id)).toEqual({ classificacao: 'BAIXA', notas: ['BAIXA'] })
    expect(await limitesNoBanco(nova.id)).toEqual(NOVOS)
  })

  it('começada antes e terminada depois: cada resposta, a apagada e a nota usam os limites de quando nasceu', async () => {
    const { turno, recepcao, espera } = await cenario()
    const avaliacao = await criar('pronto-atendimento', turno.id, {
      itens: [{ perguntaId: recepcao.id, valorNumero: 4 }],
    })

    await configurar({ notas: NOVOS })

    expect(await gravarItem(avaliacao, espera.id, { valorNumero: 2 })).toBe('BAIXA')
    expect(await gravarItem(avaliacao, espera.id, { valorNumero: 4 })).toBe('NORMAL')
    const apagada = await request(app)
      .delete(`/api/v1/publico/respostas/${avaliacao.id}/itens/${espera.id}`)
      .set(CABECALHO_DO_COMPLEMENTO, avaliacao.tokenComplemento)
    expect(dados<Criada>(apagada, 200).classificacao).toBe('NORMAL')
    expect(await concluir(avaliacao, 8)).toBe('NORMAL')
    expect(await noPainel(avaliacao.id)).toEqual({ classificacao: 'NORMAL', notas: ['NORMAL'] })
    expect(await limitesNoBanco(avaliacao.id)).toEqual(COM_OS_PADROES)
  })

  it('o reenvio com tudo de uma vez completa a avaliação com os limites dela', async () => {
    const { turno, recepcao } = await cenario()
    const itens = [{ perguntaId: recepcao.id, valorNumero: 4 }]
    const { corpo } = await criar('pronto-atendimento', turno.id, { itens })

    await configurar({ notas: NOVOS })
    const completada = await criar('pronto-atendimento', turno.id, { ...corpo, nps: 8 })

    expect(completada.classificacao).toBe('NORMAL')
    expect(await limitesNoBanco(completada.id)).toEqual(COM_OS_PADROES)
  })

  it('na pesquisa geral, cada avaliação usa os seus: a que já nasceu, os antigos; a criada na nota, os novos', async () => {
    const { turno, recepcao, exame } = await cenario()
    const itens = [{ perguntaId: recepcao.id, valorNumero: 4 }]
    const { corpo } = await criar('pronto-atendimento', turno.id, { itens })

    await configurar({ notas: NOVOS })
    const resposta = await request(app)
      .post('/api/v1/publico/respostas')
      .send(
        envio(turno.id, {
          nps: 9,
          setores: [
            { slug: 'pronto-atendimento', chaveIdempotencia: corpo.chaveIdempotencia, itens },
            {
              slug: 'raio-x',
              chaveIdempotencia: randomUUID(),
              itens: [{ perguntaId: exame.id, valorNumero: 4 }],
            },
          ],
        }),
      )

    const [doPronto, doRaioX] = dados<Criada[]>(resposta, 201)
    expect(doPronto!.classificacao).toBe('NORMAL')
    expect(await limitesNoBanco(doPronto!.id)).toEqual(COM_OS_PADROES)
    expect(doRaioX!.classificacao).toBe('BAIXA')
    expect(await limitesNoBanco(doRaioX!.id)).toEqual(NOVOS)
  })
})

describe('quem está com a pesquisa aberta na hora da mudança', () => {
  it('termina com o texto, o motivo e o comentário que a tela dela aceitava, mesmo que os limites baixem', async () => {
    const { pronto, turno, categoria, recepcao } = await cenario()
    const livre = await criarPergunta({ setorId: pronto.id, categoriaId: categoria.id, tipo: 'TEXTO' })
    await configurar({ notas: { escalaMotivoAteNota: 4 }, textos: { limiteCaracteres: 1000 } })
    const abrir = async () => {
      const resposta = await request(app).get('/api/v1/publico/setores/pronto-atendimento/pesquisa')
      const pesquisa = dados<{
        textoLimiteCaracteres: number
        perguntas: { motivo: { ateNota: number } | null }[]
      }>(resposta, 200)
      return [pesquisa.textoLimiteCaracteres, pesquisa.perguntas[0]!.motivo?.ateNota]
    }
    expect(await abrir()).toEqual([1000, 4])
    const texto = 'x'.repeat(1000)

    await configurar({ notas: { escalaMotivoAteNota: 1 }, textos: { limiteCaracteres: 200 } })

    const avaliacao = await criar('pronto-atendimento', turno.id, {
      itens: [{ perguntaId: recepcao.id, valorNumero: 4, motivo: texto }],
    })
    await gravarItem(avaliacao, livre.id, { valorTexto: texto })
    await concluir(avaliacao, 9)
    await request(app)
      .post(`/api/v1/publico/respostas/${avaliacao.id}/complemento`)
      .set(CABECALHO_DO_COMPLEMENTO, avaliacao.tokenComplemento)
      .send({ comentario: { tipo: 'OUTRO', texto } })
      .expect(204)
    // Quem abre agora já recebe os novos.
    expect(await abrir()).toEqual([200, 1])
  })
})

describe('a migration dos limites', () => {
  const PASTA = path.resolve('prisma/migrations')
  const SQL = readFileSync(
    path.join(
      PASTA,
      readdirSync(PASTA).find((nome) => nome.endsWith('_limites_de_nota_em_cada_avaliacao'))!,
      'migration.sql',
    ),
    'utf8',
  )

  /** Interrompe a transação de propósito: no PostgreSQL, o `ALTER TABLE` também volta atrás. */
  class Desfazer extends Error {}

  /** Volta `respostas` a como era antes da migration, aplica-a e devolve as avaliações; no fim, desfaz tudo. */
  async function migrar() {
    let depois: Record<string, unknown>[] = []
    await prisma
      .$transaction(async (tx) => {
        await tx.$executeRaw`
          ALTER TABLE respostas DROP COLUMN nps_limite_baixa, DROP COLUMN nps_limite_baixissima,
            DROP COLUMN escala_limite_baixa, DROP COLUMN escala_limite_baixissima`
        for (const comando of SQL.split(/;\s*$/m).filter((parte) => /^[A-Z]/m.test(parte))) {
          await tx.$executeRawUnsafe(comando)
        }
        depois = await tx.$queryRaw`
          SELECT id, classificacao::text, atualizado_em, nps_limite_baixa, nps_limite_baixissima, escala_limite_baixa,
            escala_limite_baixissima
          FROM respostas ORDER BY id`
        throw new Desfazer()
      })
      .catch((erro: unknown) => {
        if (!(erro instanceof Desfazer)) throw erro
      })
    return depois
  }

  it('preenche as avaliações antigas com o que está gravado, ou o padrão, sem mexer na classificação', async () => {
    const setor = await criarSetor()
    // A BAIXISSIMA com nota 9 não bate com limite nenhum: se a migration reclassificasse, ela mudaria.
    const antigas = [
      await criarResposta({ setorId: setor.id }),
      await criarResposta({ setorId: setor.id, classificacao: 'BAIXISSIMA' }),
    ]
    const linhas = (limites: object) =>
      antigas.map(({ id, classificacao, atualizadoEm }) => ({
        id,
        classificacao,
        atualizado_em: atualizadoEm,
        ...limites,
      }))

    expect(await migrar()).toEqual(
      linhas({
        nps_limite_baixa: 6,
        nps_limite_baixissima: 2,
        escala_limite_baixa: 3,
        escala_limite_baixissima: 1,
      }),
    )

    // Um valor gravado vale; em texto, quebrado ou sem a linha, o padrão, como na leitura das configurações.
    await prisma.configuracao.createMany({
      data: [
        { chave: 'nps_limite_baixa', valor: 7 },
        { chave: 'nps_limite_baixissima', valor: '4' },
        { chave: 'escala_limite_baixa', valor: 3.5 },
        { chave: 'nps_texto', valor: 'De 0 a 10?' },
      ],
    })
    expect(await migrar()).toEqual(
      linhas({
        nps_limite_baixa: 7,
        nps_limite_baixissima: 2,
        escala_limite_baixa: 3,
        escala_limite_baixissima: 1,
      }),
    )
  })

  it('os quatro limites são obrigatórios e sem padrão: uma gravação que os esqueça falha', async () => {
    const colunas = await prisma.$queryRaw`
      SELECT column_name, is_nullable, column_default FROM information_schema.columns
      WHERE table_name = 'respostas' AND column_name LIKE '%limite_baix%' ORDER BY column_name`

    expect(colunas).toEqual(
      ['escala_limite_baixa', 'escala_limite_baixissima', 'nps_limite_baixa', 'nps_limite_baixissima'].map(
        (nome) => ({ column_name: nome, is_nullable: 'NO', column_default: null }),
      ),
    )
  })
})

it('uma configuração com número quebrado, mexida direto no banco, vale o padrão e não para a pesquisa', async () => {
  const { turno } = await cenario()
  await prisma.configuracao.create({ data: { chave: 'nps_limite_baixa', valor: 7.5 } })

  const avaliacao = await criar('pronto-atendimento', turno.id, { itens: [], nps: 7 })

  expect(avaliacao.classificacao).toBe('NORMAL')
  expect(await limitesNoBanco(avaliacao.id)).toEqual(COM_OS_PADROES)
})
