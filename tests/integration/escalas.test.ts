import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import request from 'supertest'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../../src/app'
import { prisma } from '../../src/database/prisma'
import { MENSAGENS_DA_LEITURA } from '../../src/modules/escalas/escalas.leitura'
import {
  MENSAGEM_ESCALA_JA_CONFIRMADA,
  MENSAGEM_ESCALA_NAO_ENCONTRADA,
  MENSAGEM_NADA_PARA_GRAVAR,
  MENSAGEM_PREVIA_DESATUALIZADA,
  MENSAGEM_SEM_ARQUIVO,
  MENSAGENS_DA_CONFIRMACAO,
} from '../../src/modules/escalas/escalas.schemas'
import { TIPO_XLSX } from '../../src/modules/exportacao/exportacao.schemas'
import type { Perfil } from '../../src/shared/constants/perfis'
import { emitirTokenDeAcesso } from '../../src/shared/security/tokens'
import { criarResposta } from '../factories/respostas'
import { criarSetor } from '../factories/setores'
import { criarTurno } from '../factories/turnos'
import { criarUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer } from '../helpers/sessao'

// Nomes e registros inventados, como os de docs/escalas.md.

const app = createApp()

beforeEach(async () => {
  await limparBanco()
})

afterAll(async () => {
  await prisma.$disconnect()
})

interface ErroDaApi {
  codigo: string
  mensagem: string
  detalhes: { campo: string; mensagem: string }[]
}

function erroDe(resposta: request.Response): ErroDaApi {
  return (resposta.body as { erro: ErroDaApi }).erro
}

function dadosDe<T = Record<string, unknown>>(resposta: request.Response): T {
  return (resposta.body as { data: T }).data
}

function pedir(metodo: 'get' | 'post', caminho: string, token?: string) {
  const pedido = request(app)[metodo](`/api/v1${caminho}`)
  return token ? pedido.set('Authorization', bearer(token)) : pedido
}

// ---------- A planilha ----------

const CABECALHO = [
  'Dia da semana',
  'Turno',
  'Início',
  'Término',
  'Setor',
  'Profissional',
  'Função',
  'Registro',
]

type Linha = (string | null)[]

async function planilha(linhas: Linha[], cabecalho: string[] = CABECALHO): Promise<Buffer> {
  const livro = new ExcelJS.Workbook()
  const aba = livro.addWorksheet('Escala')
  aba.addRow(cabecalho)
  for (const linha of linhas) aba.addRow(linha)
  return Buffer.from(await livro.xlsx.writeBuffer())
}

/**
 * A escala do exemplo: a Manhã das 07:00 às 12:00 (no sistema, até as 13:00), um plantão de 12 horas no Pronto
 * Atendimento, a Madrugada e a UTI Adulto, que o sistema não tem, e uma linha sem o profissional (a 7).
 */
const ESCALA: Linha[] = [
  [
    'Segunda-feira',
    'Manhã',
    '07:00',
    '12:00',
    'Internação',
    'Carla Menezes',
    'Enfermeira',
    'COREN-RS 000101',
  ],
  ['Terça-feira', 'Manhã', '07:00', '12:00', 'Internação', 'Carla Menezes', 'Enfermeira', 'COREN-RS 000101'],
  [
    'Segunda-feira',
    'Noite',
    '19:00',
    '07:00',
    'Internação',
    'Sérgio Damasceno',
    'Técnico de enfermagem',
    null,
  ],
  [
    'Segunda-feira',
    'Manhã',
    '07:00',
    '19:00',
    'Pronto Atendimento',
    'Rodrigo Pires',
    'Médico plantonista',
    'CRM-RS 000201',
  ],
  [
    'Segunda-feira',
    'Madrugada',
    '01:00',
    '07:00',
    'UTI Adulto',
    'Bianca Torres',
    'Intensivista',
    'CRM-RS 000202',
  ],
  ['Quarta-feira', 'Tarde', '13:00', '19:00', 'Internação', null, null, null],
]

/** A planilha simulada como ela veio (seção 12 de docs/escalas.md): as tabelas com o caminho absoluto. */
async function simuladaComoVeio(): Promise<Buffer> {
  const zip = await JSZip.loadAsync(await readFile('docs/modelos/escala-medica-simulada.xlsx'))
  for (const nome of Object.keys(zip.files)) {
    if (!nome.startsWith('xl/worksheets/_rels/') || !nome.endsWith('.rels')) continue
    const xml = await zip.file(nome)!.async('string')
    zip.file(nome, xml.replaceAll('Target="../tables/', 'Target="/xl/tables/'))
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

function importar(token: string, arquivo: Buffer | string, nome?: string, tipo = TIPO_XLSX) {
  const consulta = nome === undefined ? '' : `?arquivo=${encodeURIComponent(nome)}`
  return pedir('post', `/escalas/importar${consulta}`, token).set('Content-Type', tipo).send(arquivo)
}

async function rascunho(
  token: string,
  linhas: Linha[] = ESCALA,
  nome = 'escala-dezembro.xlsx',
  cabecalho = CABECALHO,
) {
  const resposta = await importar(token, await planilha(linhas, cabecalho), nome)
  expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
  return dadosDe<Previa>(resposta)
}

function confirmar(token: string, id: number, corpo: object = {}) {
  return pedir('post', `/escalas/${id}/confirmar`, token).send(corpo)
}

interface Previa {
  id: number
  propostas: {
    turnos: { chave: string }[]
    setoresNovos: { chave: string; sugestao: { acao: string; setorId: number | null } }[]
    setoresAusentes: { setorId: number; nome: string }[]
  }
  resumo: { linhas: number; linhasComProblema: number; plantoes: number; setores: unknown[] }
  avisos: { linha: number | null; mensagem: string }[]
  problemas: { linha: number; mensagem: string }[]
}

// ---------- O cenário ----------

async function tokenDe(perfil: Perfil, setorIds: number[] = []) {
  const usuario = await criarUsuario({ perfil, setorIds })
  return { usuario, token: await emitirTokenDeAcesso(usuario.id) }
}

/** Os três turnos, os setores e as duas pessoas que importam: o Super Admin e o Gestor da Internação. */
async function cenario() {
  const manha = await criarTurno({ nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00', ordem: 1 })
  const tarde = await criarTurno({ nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00', ordem: 2 })
  const noite = await criarTurno({ nome: 'Noite', horaInicio: '19:00', horaFim: '07:00', ordem: 3 })
  const internacao = await criarSetor({ nome: 'Internação', slug: 'internacao' })
  const pronto = await criarSetor({ nome: 'Pronto Atendimento', slug: 'pronto-atendimento' })
  const raioX = await criarSetor({ nome: 'Raio-X', slug: 'raio-x' })
  // Desativado: não entra entre os setores fora da planilha.
  await criarSetor({ nome: 'Maternidade', slug: 'maternidade', ativo: false })
  const admin = await tokenDe('SUPER_ADMIN')
  const gestor = await tokenDe('GESTOR', [internacao.id])
  return { manha, tarde, noite, internacao, pronto, raioX, admin, gestor }
}

/** As ações da auditoria, na ordem em que foram gravadas. */
async function acoes() {
  return (await prisma.auditoria.findMany({ orderBy: { id: 'asc' }, select: { acao: true } })).map(
    ({ acao }) => acao,
  )
}

function horarios() {
  return prisma.turno.findMany({
    orderBy: { ordem: 'asc' },
    select: { nome: true, horaInicio: true, horaFim: true, ordem: true },
  })
}

// ---------- Acesso ----------

describe('acesso às rotas de escalas', () => {
  const ROTAS: [method: 'get' | 'post', caminho: string][] = [
    ['get', '/escalas'],
    ['get', '/escalas/modelo.xlsx'],
    ['post', '/escalas/importar'],
    ['post', '/escalas/1/confirmar'],
  ]

  it('sem login: 401', async () => {
    for (const [metodo, caminho] of ROTAS) {
      const resposta = await pedir(metodo, caminho)
      expect(resposta.status, caminho).toBe(401)
      expect(erroDe(resposta).codigo).toBe('NAO_AUTENTICADO')
    }
  })

  it('a Ouvidoria e o Visualizador: 403', async () => {
    for (const perfil of ['OUVIDORIA', 'VISUALIZADOR'] as const) {
      const { token } = await tokenDe(perfil)
      for (const [metodo, caminho] of ROTAS) {
        const resposta = await pedir(metodo, caminho, token)
        expect(resposta.status, `${perfil} ${caminho}`).toBe(403)
        expect(erroDe(resposta).codigo).toBe('SEM_PERMISSAO')
      }
    }
  })
})

// ---------- O modelo ----------

describe('GET /escalas/modelo.xlsx', () => {
  it('baixa o modelo vazio, com a aba Escala e o Leia-me; enviado como está, não tem linhas', async () => {
    const { token } = await tokenDe('GESTOR')

    const resposta = await pedir('get', '/escalas/modelo.xlsx', token)
      .buffer(true)
      .parse((corpo, pronto) => {
        const partes: Buffer[] = []
        corpo.on('data', (parte: Buffer) => partes.push(parte))
        corpo.on('end', () => pronto(null, Buffer.concat(partes)))
      })

    expect(resposta.status).toBe(200)
    expect(resposta.headers['content-type']).toContain(TIPO_XLSX)
    expect(resposta.headers['content-disposition']).toContain('modelo-de-escala.xlsx')
    const modelo = resposta.body as Buffer
    const livro = new ExcelJS.Workbook()
    await livro.xlsx.load(new Uint8Array(modelo).buffer)
    expect(livro.worksheets.map(({ name }) => name)).toEqual(['Escala', 'Leia-me'])
    expect((livro.getWorksheet('Escala')?.getRow(1).values as unknown[]).slice(1)).toEqual(CABECALHO)

    const enviado = await importar(token, modelo)
    expect(enviado.status).toBe(400)
    expect(erroDe(enviado)).toMatchObject({
      mensagem: MENSAGENS_DA_LEITURA.semLinhas,
      detalhes: [{ campo: 'arquivo', mensagem: MENSAGENS_DA_LEITURA.semLinhas }],
    })
  })
})

// ---------- A prévia ----------

describe('POST /escalas/importar', () => {
  it('o Super Admin recebe a prévia com as propostas, e nada muda até a confirmação', async () => {
    const { manha, tarde, noite, internacao, pronto, raioX, admin } = await cenario()

    const resposta = await importar(admin.token, await planilha(ESCALA), 'escala-dezembro.xlsx')

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
    const previa = dadosDe(resposta)
    expect(previa).toEqual({
      id: expect.any(Number) as number,
      arquivoNome: 'escala-dezembro.xlsx',
      tipo: 'SEMANAL',
      importadoEm: expect.any(String) as string,
      periodo: { vigenteDesde: null, vigenteAte: null },
      resumo: {
        linhas: 6,
        linhasComProblema: 1,
        // A Noite das 19:00 às 07:00 vale também para a Madrugada nova; o de 12 horas, para a Manhã e a Tarde.
        plantoes: 7,
        profissionaisNovos: 4,
        profissionaisExistentes: 0,
        setores: [
          {
            id: internacao.id,
            nome: 'Internação',
            plantoes: 4,
            turnos: [
              { id: manha.id, nome: 'Manhã', plantoes: 2 },
              { id: noite.id, nome: 'Noite', plantoes: 1 },
              { id: null, nome: 'Madrugada', plantoes: 1 },
            ],
          },
          {
            id: pronto.id,
            nome: 'Pronto Atendimento',
            plantoes: 2,
            turnos: [
              { id: manha.id, nome: 'Manhã', plantoes: 1 },
              { id: tarde.id, nome: 'Tarde', plantoes: 1 },
            ],
          },
          {
            id: null,
            nome: 'UTI Adulto',
            plantoes: 1,
            turnos: [{ id: null, nome: 'Madrugada', plantoes: 1 }],
          },
        ],
      },
      propostas: {
        turnos: [
          {
            chave: `turno-${manha.id}`,
            tipo: 'AJUSTAR',
            turnoId: manha.id,
            nome: 'Manhã',
            sistema: { inicio: '07:00', fim: '13:00' },
            planilha: { inicio: '07:00', fim: '12:00' },
            linhas: 2,
          },
          {
            chave: 'novo-madrugada',
            tipo: 'CRIAR',
            turnoId: null,
            nome: 'Madrugada',
            sistema: null,
            planilha: { inicio: '01:00', fim: '07:00' },
            linhas: 1,
          },
        ],
        setoresNovos: [
          {
            chave: 'utiadulto',
            nome: 'UTI Adulto',
            unidade: null,
            descricao: null,
            linhas: 1,
            sugestao: { acao: 'CRIAR', setorId: null, nome: null },
          },
        ],
        setoresAusentes: [{ setorId: raioX.id, nome: 'Raio-X' }],
      },
      profissionais: {
        novos: [
          { id: null, nome: 'Bianca Torres', funcao: 'Intensivista', registro: 'CRM-RS 000202' },
          { id: null, nome: 'Carla Menezes', funcao: 'Enfermeira', registro: 'COREN-RS 000101' },
          { id: null, nome: 'Rodrigo Pires', funcao: 'Médico plantonista', registro: 'CRM-RS 000201' },
          { id: null, nome: 'Sérgio Damasceno', funcao: 'Técnico de enfermagem', registro: null },
        ],
        existentes: [],
      },
      problemas: [{ linha: 7, mensagem: 'Sem o profissional.' }],
      avisos: [],
    })

    // Só o rascunho e a linha da auditoria.
    const id = (previa as { id: number }).id
    expect(await prisma.escala.findUniqueOrThrow({ where: { id } })).toMatchObject({
      status: 'RASCUNHO',
      tipo: 'SEMANAL',
      arquivoNome: 'escala-dezembro.xlsx',
      confirmadoEm: null,
    })
    expect(await horarios()).toEqual([
      { nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00', ordem: 1 },
      { nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00', ordem: 2 },
      { nome: 'Noite', horaInicio: '19:00', horaFim: '07:00', ordem: 3 },
    ])
    expect(await prisma.setor.count()).toBe(4)
    expect(await prisma.profissional.count()).toBe(0)
    expect(await prisma.plantao.count()).toBe(0)
    expect(await prisma.auditoria.findMany()).toMatchObject([
      {
        usuarioId: admin.usuario.id,
        acao: 'importacao_de_escala',
        entidade: 'escalas',
        entidadeId: String(id),
        setoresDaAcao: [internacao.id, pronto.id],
        dados: {
          arquivoNome: 'escala-dezembro.xlsx',
          tipo: 'SEMANAL',
          vigenteDesde: null,
          vigenteAte: null,
          linhas: 6,
          linhasComProblema: 1,
          plantoes: 7,
        },
      },
    ])
  })

  it('o Gestor fica só com as linhas dos setores dele, sem propostas nos turnos e nos setores', async () => {
    const { manha, noite, internacao, gestor } = await cenario()

    const previa = await rascunho(gestor.token)

    expect(previa.propostas).toEqual({ turnos: [], setoresNovos: [], setoresAusentes: [] })
    expect(previa.avisos).toEqual([
      { linha: null, mensagem: '2 linhas de setores que não são seus ficaram de fora.' },
      {
        linha: null,
        mensagem:
          'Na planilha, a Manhã vai das 07:00 às 12:00; no sistema, das 07:00 às 13:00. Só o Super Admin ajusta os turnos.',
      },
    ])
    expect(previa.resumo).toMatchObject({
      linhas: 6,
      linhasComProblema: 1,
      plantoes: 3,
      setores: [
        {
          id: internacao.id,
          nome: 'Internação',
          plantoes: 3,
          turnos: [
            { id: manha.id, nome: 'Manhã', plantoes: 2 },
            { id: noite.id, nome: 'Noite', plantoes: 1 },
          ],
        },
      ],
    })
    expect(previa.problemas).toEqual([{ linha: 7, mensagem: 'Sem o profissional.' }])
  })

  it('o modelo básico com o exemplo: os setores e os turnos já existem, e nada a propor', async () => {
    const { internacao, pronto, raioX, admin } = await cenario()
    const modelo = await readFile('docs/modelos/escala-modelo.xlsx')

    const resposta = await importar(admin.token, modelo, 'escala-modelo.xlsx')

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
    const previa = dadosDe<Previa>(resposta)
    // Os plantões de 12 horas do Pronto Atendimento valem para a Manhã e a Tarde; Rodrigo Pires é um só.
    expect(previa.resumo).toMatchObject({
      linhas: 10,
      linhasComProblema: 0,
      plantoes: 12,
      profissionaisNovos: 7,
      setores: [
        { id: internacao.id, plantoes: 6 },
        { id: pronto.id, plantoes: 6 },
      ],
    })
    expect(previa.propostas).toEqual({
      turnos: [],
      setoresNovos: [],
      setoresAusentes: [{ setorId: raioX.id, nome: 'Raio-X' }],
    })
    expect(previa.problemas).toEqual([])
    expect(previa.avisos).toEqual([])
  })

  it('a planilha gravada com os caminhos absolutos se lê; o setor da unidade vira a sugestão de juntar', async () => {
    const { internacao, raioX, admin } = await cenario()
    const ambulatorio = await criarSetor({ nome: 'Ambulatório', slug: 'ambulatorio' })
    const simulada = await simuladaComoVeio()

    // Sem o nome do arquivo, vale o padrão; o application/octet-stream também serve.
    const resposta = await importar(admin.token, simulada, undefined, 'application/octet-stream')

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(201)
    const previa = dadosDe<Previa & { arquivoNome: string }>(resposta)
    expect(previa.arquivoNome).toBe('escala.xlsx')
    expect(previa.resumo).toMatchObject({ linhas: 60, linhasComProblema: 0 })
    const sugestoes = Object.fromEntries(
      previa.propostas.setoresNovos.map(({ chave, sugestao }) => [chave, sugestao]),
    )
    expect(sugestoes).toMatchObject({
      cardiologia: { acao: 'JUNTAR', setorId: ambulatorio.id, nome: 'Ambulatório' },
      clinicamedica: { acao: 'JUNTAR', setorId: ambulatorio.id, nome: 'Ambulatório' },
      utiadulto: { acao: 'CRIAR', setorId: null, nome: null },
      cirurgiageral: { acao: 'CRIAR', setorId: null, nome: null },
    })
    expect(sugestoes).not.toHaveProperty('prontoatendimento')
    // O Ambulatório, que recebe as linhas, não está fora da planilha; a Maternidade, desativada, também não.
    expect(previa.propostas.setoresAusentes).toEqual([
      { setorId: internacao.id, nome: 'Internação' },
      { setorId: raioX.id, nome: 'Raio-X' },
    ])
  })

  it('o arquivo que não serve: 400 no campo arquivo, sem gravar nada', async () => {
    const { admin } = await cenario()
    const casos: [arquivo: Buffer | string, tipo: string, mensagem: string][] = [
      ['', TIPO_XLSX, MENSAGEM_SEM_ARQUIVO],
      ['Dia;Turno;Início', 'text/csv', MENSAGEM_SEM_ARQUIVO],
      ['Dia;Turno;Início', TIPO_XLSX, MENSAGENS_DA_LEITURA.naoEXlsx],
      [Buffer.alloc(5 * 1024 * 1024 + 1), TIPO_XLSX, MENSAGENS_DA_LEITURA.arquivoGrande],
      [
        await planilha(
          [['Segunda-feira', 'Manhã', 'Internação', 'Carla Menezes']],
          ['Dia', 'Turno', 'Setor', 'Nome'],
        ),
        TIPO_XLSX,
        'A planilha não tem a aba da escala: faltam as colunas Início, Término, na primeira linha.',
      ],
    ]

    for (const [arquivo, tipo, mensagem] of casos) {
      const resposta = await importar(admin.token, arquivo, 'escala.xlsx', tipo)
      expect(resposta.status, mensagem).toBe(400)
      expect(erroDe(resposta)).toMatchObject({
        codigo: 'VALIDACAO',
        mensagem,
        detalhes: [{ campo: 'arquivo', mensagem }],
      })
    }
    expect(await prisma.escala.count()).toBe(0)
    expect(await prisma.auditoria.count()).toBe(0)
  })
})

// ---------- A confirmação ----------

describe('POST /escalas/:id/confirmar', () => {
  it('com as sugestões: ajusta e cria o turno, cria o setor desativado e grava os plantões', async () => {
    const { internacao, pronto, raioX, admin } = await cenario()
    const { id } = await rascunho(admin.token)

    const resposta = await confirmar(admin.token, id, { vigenteDesde: '2026-11-16' })

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    const uti = await prisma.setor.findFirstOrThrow({ where: { nome: 'UTI Adulto' } })
    expect(uti).toMatchObject({ slug: 'uti-adulto', descricao: null, ativo: false })
    expect(dadosDe(resposta)).toEqual({
      id,
      tipo: 'SEMANAL',
      status: 'CONFIRMADA',
      vigenteDesde: '2026-11-16',
      vigenteAte: null,
      arquivoNome: 'escala-dezembro.xlsx',
      setores: [
        { id: internacao.id, nome: 'Internação' },
        { id: pronto.id, nome: 'Pronto Atendimento' },
        { id: uti.id, nome: 'UTI Adulto' },
      ],
      plantoes: 7,
      importadoPor: { id: admin.usuario.id, nome: admin.usuario.nome },
      importadoEm: expect.any(String) as string,
      confirmadoEm: expect.any(String) as string,
      linhasDeFora: 1,
      avaliacoesVinculadas: 0,
    })

    expect(await horarios()).toEqual([
      { nome: 'Manhã', horaInicio: '07:00', horaFim: '12:00', ordem: 1 },
      { nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00', ordem: 2 },
      { nome: 'Noite', horaInicio: '19:00', horaFim: '07:00', ordem: 3 },
      { nome: 'Madrugada', horaInicio: '01:00', horaFim: '07:00', ordem: 4 },
    ])
    // O setor fora da planilha só sai com a escolha de desativá-lo.
    expect((await prisma.setor.findUniqueOrThrow({ where: { id: raioX.id } })).ativo).toBe(true)
    expect(
      await prisma.profissional.findMany({
        orderBy: { nome: 'asc' },
        select: { nome: true, funcao: true, registro: true, ativo: true },
      }),
    ).toEqual([
      { nome: 'Bianca Torres', funcao: 'Intensivista', registro: 'CRM-RS 000202', ativo: true },
      { nome: 'Carla Menezes', funcao: 'Enfermeira', registro: 'COREN-RS 000101', ativo: true },
      { nome: 'Rodrigo Pires', funcao: 'Médico plantonista', registro: 'CRM-RS 000201', ativo: true },
      { nome: 'Sérgio Damasceno', funcao: 'Técnico de enfermagem', registro: null, ativo: true },
    ])
    const doze = await prisma.plantao.findMany({
      where: { setorId: pronto.id },
      select: { turno: { select: { nome: true } }, diaDaSemana: true, inicio: true, fim: true },
      orderBy: { turnoId: 'asc' },
    })
    expect(doze).toEqual([
      { turno: { nome: 'Manhã' }, diaDaSemana: 1, inicio: '07:00', fim: '19:00' },
      { turno: { nome: 'Tarde' }, diaDaSemana: 1, inicio: '07:00', fim: '19:00' },
    ])

    expect(await acoes()).toEqual([
      'importacao_de_escala',
      'edicao_de_turno',
      'criacao_de_turno',
      'criacao_de_setor',
      'confirmacao_de_escala',
    ])
    const auditoria = await prisma.auditoria.findMany({ orderBy: { id: 'asc' }, skip: 1 })
    expect(auditoria).toMatchObject([
      {
        entidade: 'turnos',
        dados: {
          antes: { nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00' },
          depois: { nome: 'Manhã', horaInicio: '07:00', horaFim: '12:00' },
        },
      },
      { entidade: 'turnos', dados: { nome: 'Madrugada', horaInicio: '01:00', horaFim: '07:00' } },
      {
        entidade: 'setores',
        entidadeId: String(uti.id),
        setoresDaAcao: [uti.id],
        dados: { nome: 'UTI Adulto', slug: 'uti-adulto', descricao: null, ativo: false },
      },
      {
        entidade: 'escalas',
        entidadeId: String(id),
        setoresDaAcao: [internacao.id, pronto.id, uti.id],
        dados: {
          arquivoNome: 'escala-dezembro.xlsx',
          tipo: 'SEMANAL',
          vigenteDesde: '2026-11-16',
          vigenteAte: null,
          plantoes: 7,
          linhasDeFora: 1,
        },
      },
    ])
  })

  it('com as escolhas: mantém o turno, junta o setor novo a outro e desativa o setor fora da planilha', async () => {
    const { manha, internacao, pronto, raioX, admin } = await cenario()
    const { id } = await rascunho(admin.token)

    const resposta = await confirmar(admin.token, id, {
      vigenteDesde: '2026-11-16',
      turnos: [{ chave: `turno-${manha.id}`, aplicar: false }],
      setoresNovos: [{ chave: 'utiadulto', acao: 'JUNTAR', setorId: pronto.id }],
      desativarSetores: [raioX.id],
    })

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    expect(dadosDe(resposta)).toMatchObject({
      setores: [
        { id: internacao.id, nome: 'Internação' },
        { id: pronto.id, nome: 'Pronto Atendimento' },
      ],
      plantoes: 7,
      linhasDeFora: 1,
    })
    expect(await horarios()).toEqual([
      { nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00', ordem: 1 },
      { nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00', ordem: 2 },
      { nome: 'Noite', horaInicio: '19:00', horaFim: '07:00', ordem: 3 },
      { nome: 'Madrugada', horaInicio: '01:00', horaFim: '07:00', ordem: 4 },
    ])
    expect(await prisma.setor.findFirst({ where: { nome: 'UTI Adulto' } })).toBeNull()
    expect((await prisma.setor.findUniqueOrThrow({ where: { id: raioX.id } })).ativo).toBe(false)
    // A linha da UTI Adulto foi para o Pronto Atendimento, na Madrugada.
    expect(
      await prisma.plantao.findMany({
        where: { setorId: pronto.id, turno: { nome: 'Madrugada' } },
        select: { profissional: { select: { nome: true } } },
      }),
    ).toEqual([{ profissional: { nome: 'Bianca Torres' } }])
    expect(await acoes()).toEqual([
      'importacao_de_escala',
      'criacao_de_turno',
      'alteracao_de_status_de_setor',
      'confirmacao_de_escala',
    ])
    expect(
      await prisma.auditoria.findFirst({ where: { acao: 'alteracao_de_status_de_setor' } }),
    ).toMatchObject({
      entidade: 'setores',
      entidadeId: String(raioX.id),
      setoresDaAcao: [raioX.id],
      dados: { ativo: false },
    })
  })

  it('a escolha que não está na prévia: 400, e nada muda', async () => {
    const { manha, internacao, raioX, admin } = await cenario()
    const { id } = await rascunho(admin.token)
    const casos: [corpo: object, campo: string, mensagem: string][] = [
      [
        { turnos: [{ chave: 'turno-999', aplicar: true }] },
        'turnos.0.chave',
        MENSAGENS_DA_CONFIRMACAO.chaveDesconhecida,
      ],
      [
        { setoresNovos: [{ chave: 'cardiologia', acao: 'CRIAR' }] },
        'setoresNovos.0.chave',
        MENSAGENS_DA_CONFIRMACAO.chaveDesconhecida,
      ],
      [
        { setoresNovos: [{ chave: 'utiadulto', acao: 'JUNTAR', setorId: 999_999 }] },
        'setoresNovos.0.setorId',
        MENSAGENS_DA_CONFIRMACAO.setorInexistente,
      ],
      [
        { setoresNovos: [{ chave: 'utiadulto', acao: 'JUNTAR' }] },
        'setoresNovos.0.setorId',
        MENSAGENS_DA_CONFIRMACAO.setorDoJuntar,
      ],
      [
        { desativarSetores: [internacao.id] },
        'desativarSetores.0',
        MENSAGENS_DA_CONFIRMACAO.desativarForaDaPrevia,
      ],
      [
        {
          setoresNovos: [{ chave: 'utiadulto', acao: 'JUNTAR', setorId: raioX.id }],
          desativarSetores: [raioX.id],
        },
        'desativarSetores',
        MENSAGENS_DA_CONFIRMACAO.juntarADesativado,
      ],
      [{ vigenteDesde: '16/11/2026' }, 'vigenteDesde', MENSAGENS_DA_CONFIRMACAO.vigenteDesde],
    ]

    for (const [corpo, campo, mensagem] of casos) {
      const resposta = await confirmar(admin.token, id, corpo)
      expect(resposta.status, campo).toBe(400)
      expect(erroDe(resposta).detalhes).toEqual([{ campo, mensagem }])
    }
    expect((await prisma.escala.findUniqueOrThrow({ where: { id } })).status).toBe('RASCUNHO')
    expect(await prisma.turno.findUniqueOrThrow({ where: { id: manha.id } })).toMatchObject({
      horaFim: '13:00',
    })
    expect((await prisma.setor.findUniqueOrThrow({ where: { id: raioX.id } })).ativo).toBe(true)
    expect(await prisma.plantao.count()).toBe(0)
  })

  it('sem nenhuma linha para gravar: 400', async () => {
    const { admin } = await cenario()
    const { id } = await rascunho(admin.token, [
      ['Segunda-feira', 'Manhã', '07:00', '13:00', 'UTI Adulto', 'Bianca Torres', null, null],
    ])

    const resposta = await confirmar(admin.token, id, {
      setoresNovos: [{ chave: 'utiadulto', acao: 'DEIXAR_DE_FORA' }],
    })

    expect(resposta.status).toBe(400)
    expect(erroDe(resposta).mensagem).toBe(MENSAGEM_NADA_PARA_GRAVAR)
  })

  it('a escala com datas vale nos dias dela: a data de início não vai', async () => {
    const { admin } = await cenario()
    const { id } = await rascunho(
      admin.token,
      [
        ['21/11/2026', 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        ['20/11/2026', 'Noite', '19:00', '07:00', 'Internação', 'Sérgio Damasceno'],
      ],
      'escala-com-datas.xlsx',
      ['Data', 'Turno', 'Início', 'Término', 'Setor', 'Profissional'],
    )

    const comInicio = await confirmar(admin.token, id, { vigenteDesde: '2026-11-16' })
    expect(comInicio.status).toBe(400)
    expect(erroDe(comInicio).detalhes).toEqual([
      { campo: 'vigenteDesde', mensagem: MENSAGENS_DA_CONFIRMACAO.vigenteDesdeNaEscalaComDatas },
    ])

    const resposta = await confirmar(admin.token, id)
    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    expect(dadosDe(resposta)).toMatchObject({
      tipo: 'DATAS',
      vigenteDesde: '2026-11-20',
      vigenteAte: '2026-11-21',
      plantoes: 2,
    })
  })

  it('confirmar de novo, ou depois de os turnos e os setores mudarem: 409', async () => {
    const { admin } = await cenario()
    const primeira = await rascunho(admin.token)
    const segunda = await rascunho(admin.token)

    expect((await confirmar(admin.token, primeira.id)).status).toBe(200)
    const deNovo = await confirmar(admin.token, primeira.id)
    expect(deNovo.status).toBe(409)
    expect(erroDe(deNovo).mensagem).toBe(MENSAGEM_ESCALA_JA_CONFIRMADA)

    // A primeira criou a UTI Adulto e a Madrugada e ajustou a Manhã: as propostas da segunda não valem mais.
    const desatualizada = await confirmar(admin.token, segunda.id)
    expect(desatualizada.status).toBe(409)
    expect(erroDe(desatualizada).mensagem).toBe(MENSAGEM_PREVIA_DESATUALIZADA)
    expect((await prisma.escala.findUniqueOrThrow({ where: { id: segunda.id } })).status).toBe('RASCUNHO')
  })

  it('só quem importou confirma: para os outros, e para o ID que não existe, 404', async () => {
    const { admin, gestor } = await cenario()
    const doAdmin = await rascunho(admin.token)
    const doGestor = await rascunho(gestor.token)

    for (const [token, id] of [
      [gestor.token, doAdmin.id],
      [admin.token, doGestor.id],
      [admin.token, 999_999],
    ] as const) {
      const resposta = await confirmar(token, id)
      expect(resposta.status).toBe(404)
      expect(erroDe(resposta).mensagem).toBe(MENSAGEM_ESCALA_NAO_ENCONTRADA)
    }
  })

  it('o Gestor grava só os plantões dos setores dele, sem mudar os turnos', async () => {
    const { internacao, gestor } = await cenario()
    const { id } = await rascunho(gestor.token)

    const resposta = await confirmar(gestor.token, id, { vigenteDesde: '2026-11-16' })

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    expect(dadosDe(resposta)).toMatchObject({
      setores: [{ id: internacao.id, nome: 'Internação' }],
      plantoes: 3,
      linhasDeFora: 1,
    })
    expect(await horarios()).toHaveLength(3)
    expect(await prisma.setor.count()).toBe(4)
    expect(await acoes()).toEqual(['importacao_de_escala', 'confirmacao_de_escala'])
    expect(await prisma.auditoria.findFirst({ where: { acao: 'confirmacao_de_escala' } })).toMatchObject({
      setoresDaAcao: [internacao.id],
      setoresDoAutor: [internacao.id],
    })
  })
})

// ---------- A lista ----------

describe('GET /escalas', () => {
  it('as confirmadas do escopo e os próprios rascunhos, da importação mais recente para a mais antiga', async () => {
    const { internacao, pronto, admin, gestor } = await cenario()
    const confirmada = await rascunho(admin.token)
    expect((await confirmar(admin.token, confirmada.id, { vigenteDesde: '2026-11-16' })).status).toBe(200)
    const uti = await prisma.setor.findFirstOrThrow({ where: { nome: 'UTI Adulto' } })
    const doAdmin = await rascunho(
      admin.token,
      [['Segunda-feira', 'Tarde', '13:00', '19:00', 'Pronto Atendimento', 'Rodrigo Pires', null, null]],
      'escala-janeiro.xlsx',
    )
    const doGestor = await rascunho(
      gestor.token,
      [['Segunda-feira', 'Tarde', '13:00', '19:00', 'Internação', 'Paula Rezende', null, null]],
      'escala-da-internacao.xlsx',
    )

    const doSuperAdmin = await pedir('get', '/escalas', admin.token)
    expect(doSuperAdmin.status).toBe(200)
    expect(doSuperAdmin.body).toMatchObject({
      data: [
        {
          id: doAdmin.id,
          status: 'RASCUNHO',
          arquivoNome: 'escala-janeiro.xlsx',
          vigenteDesde: null,
          setores: [{ id: pronto.id, nome: 'Pronto Atendimento' }],
          plantoes: 1,
          confirmadoEm: null,
        },
        {
          id: confirmada.id,
          status: 'CONFIRMADA',
          vigenteDesde: '2026-11-16',
          setores: [
            { id: internacao.id, nome: 'Internação' },
            { id: pronto.id, nome: 'Pronto Atendimento' },
            { id: uti.id, nome: 'UTI Adulto' },
          ],
          plantoes: 7,
        },
      ],
      meta: { pagina: 1, total: 2 },
    })

    // O Gestor vê a confirmada só com a Internação, e o rascunho dele; o do Super Admin, não.
    const doGestorDaInternacao = await pedir('get', '/escalas', gestor.token)
    expect(doGestorDaInternacao.body).toMatchObject({
      data: [
        { id: doGestor.id, status: 'RASCUNHO', setores: [{ id: internacao.id, nome: 'Internação' }] },
        {
          id: confirmada.id,
          status: 'CONFIRMADA',
          setores: [{ id: internacao.id, nome: 'Internação' }],
          plantoes: 4,
        },
      ],
      meta: { total: 2 },
    })
    const paginada = await pedir('get', '/escalas?porPagina=1&pagina=2', gestor.token)
    expect(paginada.body).toMatchObject({ data: [{ id: confirmada.id }], meta: { pagina: 2, porPagina: 1 } })
  })
})

// ---------- Os vínculos ----------

/** A escala dos vínculos: a Manhã e a Noite da segunda na Internação, e um plantão de 12 horas no Pronto. */
const ESCALA_DOS_VINCULOS: Linha[] = [
  [
    'Segunda-feira',
    'Manhã',
    '07:00',
    '13:00',
    'Internação',
    'Carla Menezes',
    'Enfermeira',
    'COREN-RS 000101',
  ],
  ['Segunda-feira', 'Manhã', '07:00', '13:00', 'Internação', 'Tiago Lemos', 'Técnico de enfermagem', null],
  [
    'Segunda-feira',
    'Noite',
    '19:00',
    '07:00',
    'Internação',
    'Sérgio Damasceno',
    'Técnico de enfermagem',
    null,
  ],
  [
    'Segunda-feira',
    'Plantão 12h',
    '07:00',
    '19:00',
    'Pronto Atendimento',
    'Rodrigo Pires',
    'Médico plantonista',
    null,
  ],
]

describe('o vínculo das avaliações com a equipe do plantão', () => {
  async function equipeDe(token: string, respostaId: number) {
    const resposta = await pedir('get', `/respostas/${respostaId}`, token)
    expect(resposta.status).toBe(200)
    return dadosDe<{ equipe: unknown }>(resposta).equipe
  }

  function membro(nome: string, funcao: string, inicio: string, fim: string, daVespera = false) {
    return { nome, funcao, inicio, fim, daVespera }
  }

  it('liga as avaliações dos dias da escala; a que chega depois e a escala nova também', async () => {
    const { manha, tarde, noite, internacao, pronto, raioX, admin } = await cenario()
    // 16/11/2026 é uma segunda-feira.
    const avaliacao = (setorId: number, turnoId: number, dataAtendimento: string) =>
      criarResposta({ setorId, turnoId, dataAtendimento })
    const manhaDeSegunda = await avaliacao(internacao.id, manha.id, '2026-11-16')
    const tardeDeSegunda = await avaliacao(internacao.id, tarde.id, '2026-11-16')
    const noiteDeSegunda = await avaliacao(internacao.id, noite.id, '2026-11-16')
    const noiteDeTerca = await avaliacao(internacao.id, noite.id, '2026-11-17')
    const doPronto = await avaliacao(pronto.id, tarde.id, '2026-11-16')
    const antes = await avaliacao(internacao.id, manha.id, '2026-11-13')
    const doRaioX = await avaliacao(raioX.id, manha.id, '2026-11-16')

    const { id } = await rascunho(admin.token, ESCALA_DOS_VINCULOS)
    const resposta = await confirmar(admin.token, id, { vigenteDesde: '2026-11-16' })

    expect(resposta.status, JSON.stringify(resposta.body)).toBe(200)
    expect(dadosDe(resposta)).toMatchObject({ plantoes: 5, avaliacoesVinculadas: 5 })

    const carla = membro('Carla Menezes', 'Enfermeira', '07:00', '13:00')
    const tiago = membro('Tiago Lemos', 'Técnico de enfermagem', '07:00', '13:00')
    expect(await equipeDe(admin.token, manhaDeSegunda.id)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [carla, tiago],
    })
    // O dia tem escala, mas a Tarde da Internação não tem plantão.
    expect(await equipeDe(admin.token, tardeDeSegunda.id)).toEqual({
      status: 'NAO_VINCULADA',
      profissionais: [],
    })
    expect(await equipeDe(admin.token, noiteDeSegunda.id)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [membro('Sérgio Damasceno', 'Técnico de enfermagem', '19:00', '07:00')],
    })
    // A avaliação da noite de terça pega a madrugada: o plantão da noite de segunda.
    expect(await equipeDe(admin.token, noiteDeTerca.id)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [membro('Sérgio Damasceno', 'Técnico de enfermagem', '19:00', '07:00', true)],
    })
    expect(await equipeDe(admin.token, doPronto.id)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [membro('Rodrigo Pires', 'Médico plantonista', '07:00', '19:00')],
    })
    // Antes da escala, e no setor que ela não cobre: sem vínculo.
    expect(await equipeDe(admin.token, antes.id)).toBeNull()
    expect(await equipeDe(admin.token, doRaioX.id)).toBeNull()

    // A avaliação que chega pela pesquisa depois da confirmação já entra ligada. 23/11/2026 é segunda-feira.
    const enviada = await request(app)
      .post(`/api/v1/publico/setores/${internacao.slug}/respostas`)
      .set('X-Forwarded-For', '198.51.100.7')
      .send({
        chaveIdempotencia: randomUUID(),
        canal: 'WEB',
        dataAtendimento: '2026-11-23',
        turnoId: manha.id,
        itens: [],
        nps: 9,
      })
    expect(enviada.status, JSON.stringify(enviada.body)).toBe(201)
    const daPesquisa = dadosDe<{ id: number }>(enviada).id
    expect(await equipeDe(admin.token, daPesquisa)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [carla, tiago],
    })

    // A escala nova vale do dia dela em diante; antes, segue a anterior.
    const nova = await rascunho(admin.token, [
      ['Segunda-feira', 'Manhã', '07:00', '13:00', 'Internação', 'Paula Rezende', 'Enfermeira', null],
    ])
    const confirmada = await confirmar(admin.token, nova.id, { vigenteDesde: '2026-11-23' })
    expect(dadosDe(confirmada)).toMatchObject({ avaliacoesVinculadas: 1 })
    expect(await equipeDe(admin.token, daPesquisa)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [membro('Paula Rezende', 'Enfermeira', '07:00', '13:00')],
    })
    expect(await equipeDe(admin.token, manhaDeSegunda.id)).toEqual({
      status: 'VINCULADA_EQUIPE',
      profissionais: [carla, tiago],
    })
  })
})
