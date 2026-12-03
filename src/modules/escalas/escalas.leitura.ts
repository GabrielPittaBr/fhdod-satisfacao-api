import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { posix } from 'node:path'
import { AppError } from '../../shared/errors/app-error'
import { horaDosMinutos, normalizar } from './escalas.texto'

// A leitura da planilha de escala (docs/escalas.md, seções 2 e 12): acha a aba da escala e as colunas pelo nome
// da primeira linha, lê as abas Médicos e Setores, se existirem, e devolve cada linha com o que a escala precisa.
// O arquivo fica só na memória: nada passa pelo disco do servidor.

/** O tamanho máximo do arquivo enviado: o limite do corpo da rota. */
export const TAMANHO_MAXIMO_DO_ARQUIVO = '5mb'

/** O máximo de linhas da aba da escala: um mês do hospital inteiro, com folga. */
export const LINHAS_MAXIMAS = 10_000

/** O máximo que o arquivo pode ter depois de descompactado: um `.xlsx` é um zip, e o zip pode crescer muito. */
const DESCOMPACTADO_MAXIMO = 50 * 1024 * 1024

export const MENSAGENS_DA_LEITURA = {
  naoEXlsx: 'Envie a planilha em .xlsx, como o modelo.',
  ilegivel: 'Não foi possível ler a planilha. Abra-a no Excel, salve de novo em .xlsx e envie outra vez.',
  arquivoGrande: `A planilha passa de ${TAMANHO_MAXIMO_DO_ARQUIVO.toUpperCase()}.`,
  grandeDemais: 'A planilha passa do tamanho permitido.',
  semLinhas: 'A aba da escala não tem nenhuma linha preenchida.',
  linhasDemais: `A escala passa de ${LINHAS_MAXIMAS.toLocaleString('pt-BR')} linhas.`,
} as const

/** O 400 de um arquivo que não serve, com a mensagem no topo e no campo `arquivo`. */
export function erroDoArquivo(mensagem: string): AppError {
  return AppError.validacao([{ campo: 'arquivo', mensagem }], mensagem)
}

export type TipoDaEscala = 'SEMANAL' | 'DATAS'

/** Uma linha da aba da escala, com o que a importação precisa e os problemas de leitura dela. */
export interface LinhaDaPlanilha {
  /** O número da linha na planilha: a primeira, do cabeçalho, é a 1. */
  linha: number
  /** De 1 (segunda) a 7 (domingo), na escala semanal. */
  diaDaSemana: number | null
  /** `AAAA-MM-DD`, na escala com datas. */
  data: string | null
  /** O turno como está na planilha, sem os espaços das pontas. */
  turno: string
  /** `HH:mm`, ou `null` quando a célula não é uma hora. */
  inicio: string | null
  fim: string | null
  setor: string
  profissional: string
  funcao: string | null
  registro: string | null
  /** O que impede a linha de entrar na escala; vazia quando ela foi lida inteira. */
  problemas: string[]
}

/** Uma linha da aba Setores: a unidade sugere o setor do sistema, e a descrição vai para o setor criado. */
export interface SetorDaAbaSetores {
  nome: string
  unidade: string | null
  descricao: string | null
}

export interface PlanilhaLida {
  tipo: TipoDaEscala
  /** O nome da aba da escala. */
  aba: string
  linhas: LinhaDaPlanilha[]
  setores: SetorDaAbaSetores[]
}

// ---------- Colunas ----------

/** Os nomes aceitos de cada coluna, já normalizados, na ordem de preferência (seção 2). */
const COLUNAS_DA_ESCALA = {
  diaDaSemana: ['diadasemana', 'diasemana', 'dia'],
  data: ['data', 'datadoplantao'],
  turno: ['turno'],
  inicio: ['inicio', 'horadeinicio', 'horainicio', 'horariodeinicio', 'entrada'],
  fim: ['termino', 'fim', 'horadetermino', 'horadefim', 'horafim', 'horariodetermino', 'saida'],
  setor: ['setor'],
  profissional: ['medicoresponsavel', 'profissional', 'medico', 'nomedoprofissional', 'nome'],
  funcao: ['especialidade', 'funcao', 'cargo'],
  registro: ['registro', 'registroficticio', 'registronoconselho', 'crm', 'coren'],
} as const

type ColunaDaEscala = keyof typeof COLUNAS_DA_ESCALA

/** Os nomes que a mensagem de coluna que falta mostra. */
const NOMES_DAS_COLUNAS: Record<'dia' | 'turno' | 'inicio' | 'fim' | 'setor' | 'profissional', string> = {
  dia: 'Dia da semana (ou Data)',
  turno: 'Turno',
  inicio: 'Início',
  fim: 'Término',
  setor: 'Setor',
  profissional: 'Profissional (ou Médico responsável)',
}

const COLUNAS_DOS_MEDICOS = {
  nome: ['nomedomedico', 'nomedoprofissional', 'nome', 'medico', 'profissional'],
  registro: ['registro', 'registroficticio', 'registronoconselho', 'crm', 'coren'],
  funcao: ['especialidade', 'funcao', 'cargo'],
} as const

const COLUNAS_DOS_SETORES = {
  nome: ['setor', 'nomedosetor'],
  unidade: ['unidade'],
  descricao: ['descricao'],
} as const

/** A coluna (1, 2...) de cada campo, achada pelo primeiro nome aceito que aparece no cabeçalho. */
function acharColunas<C extends Record<string, readonly string[]>>(
  cabecalho: Map<string, number>,
  colunas: C,
): Partial<Record<keyof C, number>> {
  const achadas: Partial<Record<keyof C, number>> = {}
  for (const campo of Object.keys(colunas) as (keyof C)[]) {
    const coluna = colunas[campo]?.map((nome) => cabecalho.get(nome)).find((numero) => numero !== undefined)
    if (coluna !== undefined) achadas[campo] = coluna
  }
  return achadas
}

/** O cabeçalho de uma aba: o nome normalizado de cada coluna da primeira linha e o número dela. */
function cabecalhoDa(aba: ExcelJS.Worksheet): Map<string, number> {
  const cabecalho = new Map<string, number>()
  aba.getRow(1).eachCell((celula, coluna) => {
    const nome = normalizar(texto(celula.value))
    if (nome && !cabecalho.has(nome)) cabecalho.set(nome, coluna)
  })
  return cabecalho
}

/** As colunas obrigatórias que faltam numa aba candidata a escala. */
function obrigatoriasQueFaltam(colunas: Partial<Record<ColunaDaEscala, number>>): string[] {
  const faltam: string[] = []
  if (colunas.diaDaSemana === undefined && colunas.data === undefined) faltam.push(NOMES_DAS_COLUNAS.dia)
  for (const campo of ['turno', 'inicio', 'fim', 'setor', 'profissional'] as const) {
    if (colunas[campo] === undefined) faltam.push(NOMES_DAS_COLUNAS[campo])
  }
  return faltam
}

// ---------- Células ----------

type Valor = string | number | boolean | Date | null

/** O valor de uma célula sem os envelopes do exceljs: texto com formatação, fórmula, link e erro. */
function valor(celula: ExcelJS.CellValue): Valor {
  if (celula === null || celula === undefined) return null
  if (typeof celula === 'string' || typeof celula === 'number' || typeof celula === 'boolean') return celula
  if (celula instanceof Date) return celula
  if ('richText' in celula) return celula.richText.map(({ text }) => text).join('')
  if ('formula' in celula || 'sharedFormula' in celula) {
    const { result } = celula as { result?: ExcelJS.CellValue }
    return result === undefined || (typeof result === 'object' && result !== null && 'error' in result)
      ? null
      : valor(result)
  }
  if ('text' in celula) return valor(celula.text as ExcelJS.CellValue)
  return null
}

/** A célula como texto, sem os espaços das pontas; vazia vira `''`. */
function texto(celula: ExcelJS.CellValue): string {
  const lido = valor(celula)
  if (lido === null) return ''
  if (lido instanceof Date) return lido.toISOString()
  return String(lido).replace(/\s+/g, ' ').trim()
}

/** O texto da célula, ou `null` quando ela está vazia ou só tem um traço (`—`, `-`). */
function textoOpcional(celula: ExcelJS.CellValue): string | null {
  const lido = texto(celula)
  return lido === '' || /^[-–—]+$/.test(lido) ? null : lido
}

const INICIO_DO_EXCEL = Date.UTC(1899, 11, 30)
const MS_POR_MINUTO = 60_000
const MS_POR_DIA = 86_400_000

/**
 * A hora em `HH:mm`. Vale o texto (`07:00`, `7:00`, `7h`, `07h30`, `07:00:00`), a hora do Excel, que o exceljs lê
 * como uma data de 1899, e a fração do dia de uma célula sem formato. `null` quando não é uma hora.
 */
function hora(celula: ExcelJS.CellValue): string | null {
  const lido = valor(celula)
  if (lido instanceof Date) {
    const minutos = Math.round((lido.getTime() - Date.UTC(1899, 11, 30)) / MS_POR_MINUTO)
    return horaDosMinutos(minutos)
  }
  if (typeof lido === 'number') {
    return lido >= 0 && lido <= 1 ? horaDosMinutos(Math.round(lido * 1440)) : null
  }
  if (typeof lido !== 'string') return null
  const partes = /^(\d{1,2})\s*(?:[:hH.]\s*(\d{2})?\s*(?::\s*\d{2})?)?\s*(?:h|hs|horas)?$/i.exec(lido.trim())
  if (!partes) return null
  const horas = Number(partes[1])
  const minutos = Number(partes[2] ?? 0)
  if (horas > 24 || minutos > 59 || (horas === 24 && minutos > 0)) return null
  return horaDosMinutos(horas * 60 + minutos)
}

/** `AAAA-MM-DD` de um dia que existe, ou `null`. */
function diaValido(ano: number, mes: number, dia: number): string | null {
  const data = new Date(Date.UTC(ano, mes - 1, dia))
  if (data.getUTCFullYear() !== ano || data.getUTCMonth() !== mes - 1 || data.getUTCDate() !== dia)
    return null
  return data.toISOString().slice(0, 10)
}

/** A data em `AAAA-MM-DD`: data do Excel, número de série ou texto (`dd/mm/aaaa`, `dd/mm/aa` ou `aaaa-mm-dd`). */
function data(celula: ExcelJS.CellValue): string | null {
  const lido = valor(celula)
  if (lido instanceof Date) {
    return lido.getUTCFullYear() >= 1900 ? lido.toISOString().slice(0, 10) : null
  }
  if (typeof lido === 'number') {
    if (!Number.isInteger(lido) || lido < 1) return null
    return new Date(INICIO_DO_EXCEL + lido * MS_POR_DIA).toISOString().slice(0, 10)
  }
  if (typeof lido !== 'string') return null
  const brasileira = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(lido)
  if (brasileira) {
    const ano = Number(brasileira[3])
    return diaValido(ano < 100 ? 2000 + ano : ano, Number(brasileira[2]), Number(brasileira[1]))
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(lido)
  return iso ? diaValido(Number(iso[1]), Number(iso[2]), Number(iso[3])) : null
}

/** Os dias da semana pelo nome normalizado, de 1 (segunda) a 7 (domingo), como o ISODOW do PostgreSQL. */
const DIAS_DA_SEMANA = new Map<string, number>([
  ...['segundafeira', 'segunda', 'seg'].map((nome) => [nome, 1] as const),
  ...['tercafeira', 'terca', 'ter'].map((nome) => [nome, 2] as const),
  ...['quartafeira', 'quarta', 'qua'].map((nome) => [nome, 3] as const),
  ...['quintafeira', 'quinta', 'qui'].map((nome) => [nome, 4] as const),
  ...['sextafeira', 'sexta', 'sex'].map((nome) => [nome, 5] as const),
  ...['sabado', 'sab'].map((nome) => [nome, 6] as const),
  ...['domingo', 'dom'].map((nome) => [nome, 7] as const),
])

// ---------- O arquivo ----------

/** O tamanho descompactado que o zip declara, somado; `0` para a entrada sem o número. */
function tamanhoDescompactado(zip: JSZip): number {
  return Object.values(zip.files).reduce((total, entrada) => {
    const declarado = (entrada as unknown as { _data?: { uncompressedSize?: unknown } })._data
      ?.uncompressedSize
    return total + (typeof declarado === 'number' ? declarado : 0)
  }, 0)
}

/**
 * Troca os caminhos absolutos das ligações internas (`/xl/tables/table1.xml`) pelos relativos
 * (`../tables/table1.xml`), os que o Excel grava. O exceljs 4.4.0 só segue o relativo, e a planilha gravada por
 * outro programa, como o openpyxl, pode vir com o absoluto (seção 12). Sem nada para trocar, o arquivo volta como
 * veio.
 */
export async function corrigirCaminhos(arquivo: Buffer): Promise<Buffer> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(arquivo)
  } catch {
    throw erroDoArquivo(MENSAGENS_DA_LEITURA.naoEXlsx)
  }
  if (tamanhoDescompactado(zip) > DESCOMPACTADO_MAXIMO) {
    throw erroDoArquivo(MENSAGENS_DA_LEITURA.grandeDemais)
  }

  let mudou = false
  for (const [nome, entrada] of Object.entries(zip.files)) {
    if (entrada.dir || !nome.endsWith('.rels')) continue
    // As ligações de `xl/worksheets/_rels/sheet1.xml.rels` partem de `xl/worksheets`.
    const base = `/${posix.dirname(posix.dirname(nome))}`.replace(/\/\.$/, '/')
    const xml = await entrada.async('string')
    const corrigido = xml.replace(/<Relationship\b[^>]*>/g, (ligacao) => {
      if (/\bTargetMode="External"/.test(ligacao)) return ligacao
      return ligacao.replace(/\bTarget="(\/[^"]*)"/, (_tudo, alvo: string) => {
        mudou = true
        return `Target="${posix.relative(base, alvo)}"`
      })
    })
    if (corrigido !== xml) zip.file(nome, corrigido)
  }
  return mudou ? zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }) : arquivo
}

/** Começo de todo zip (e de todo `.xlsx`). */
const ASSINATURA_DO_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04])

async function abrir(arquivo: Buffer): Promise<ExcelJS.Workbook> {
  if (arquivo.length < 4 || !arquivo.subarray(0, 4).equals(ASSINATURA_DO_ZIP)) {
    throw erroDoArquivo(MENSAGENS_DA_LEITURA.naoEXlsx)
  }
  const corrigido = await corrigirCaminhos(arquivo)
  const planilha = new ExcelJS.Workbook()
  try {
    // O `load` do exceljs pede o Buffer do tipo antigo; o de hoje é compatível.
    await planilha.xlsx.load(corrigido as unknown as ArrayBuffer)
  } catch {
    throw erroDoArquivo(MENSAGENS_DA_LEITURA.ilegivel)
  }
  return planilha
}

// ---------- As abas ----------

/** A aba da escala: a primeira com as colunas obrigatórias, qualquer que seja o nome. */
function abaDaEscala(planilha: ExcelJS.Workbook) {
  let maisPerto: { faltam: string[] } | undefined
  for (const aba of planilha.worksheets) {
    const colunas = acharColunas(cabecalhoDa(aba), COLUNAS_DA_ESCALA)
    const faltam = obrigatoriasQueFaltam(colunas)
    if (faltam.length === 0) return { aba, colunas }
    if (!maisPerto || faltam.length < maisPerto.faltam.length) maisPerto = { faltam }
  }
  const faltam = maisPerto?.faltam ?? Object.values(NOMES_DAS_COLUNAS)
  throw erroDoArquivo(
    `A planilha não tem a aba da escala: faltam as colunas ${faltam.join(', ')}, na primeira linha.`,
  )
}

/** Uma aba que não é a da escala e tem as colunas pedidas, como a Médicos e a Setores. */
function abaCom<C extends Record<string, readonly string[]>>(
  planilha: ExcelJS.Workbook,
  daEscala: ExcelJS.Worksheet,
  colunas: C,
  obrigatorias: readonly (keyof C)[],
) {
  for (const aba of planilha.worksheets) {
    if (aba === daEscala) continue
    const achadas = acharColunas(cabecalhoDa(aba), colunas)
    if (obrigatorias.every((campo) => achadas[campo] !== undefined)) return { aba, colunas: achadas }
  }
  return undefined
}

/** O registro e a função de cada médico da aba Médicos, pelo nome normalizado. */
function lerMedicos(planilha: ExcelJS.Workbook, daEscala: ExcelJS.Worksheet) {
  const medicos = new Map<string, { registro: string | null; funcao: string | null }>()
  const achada = abaCom(planilha, daEscala, COLUNAS_DOS_MEDICOS, ['nome', 'registro'])
  if (!achada) return medicos
  const { aba, colunas } = achada
  aba.eachRow((linha, numero) => {
    if (numero === 1) return
    const nome = normalizar(texto(linha.getCell(colunas.nome ?? 0).value))
    if (!nome || medicos.has(nome)) return
    medicos.set(nome, {
      registro: textoOpcional(linha.getCell(colunas.registro ?? 0).value),
      funcao: colunas.funcao === undefined ? null : textoOpcional(linha.getCell(colunas.funcao).value),
    })
  })
  return medicos
}

/** As linhas da aba Setores. */
function lerSetores(planilha: ExcelJS.Workbook, daEscala: ExcelJS.Worksheet): SetorDaAbaSetores[] {
  const achada = abaCom(planilha, daEscala, COLUNAS_DOS_SETORES, ['nome', 'unidade'])
  if (!achada) return []
  const { aba, colunas } = achada
  const setores: SetorDaAbaSetores[] = []
  aba.eachRow((linha, numero) => {
    if (numero === 1) return
    const nome = texto(linha.getCell(colunas.nome ?? 0).value)
    if (!nome) return
    setores.push({
      nome,
      unidade: textoOpcional(linha.getCell(colunas.unidade ?? 0).value),
      descricao:
        colunas.descricao === undefined ? null : textoOpcional(linha.getCell(colunas.descricao).value),
    })
  })
  return setores
}

/**
 * Lê a planilha enviada: a aba da escala, com as colunas achadas pelo nome, e as abas Médicos e Setores, se
 * existirem. Cada linha volta com os problemas de leitura dela (sem profissional, dia ou horário que não se lê); a
 * linha toda vazia é pulada. Dá 400 para o arquivo que não é `.xlsx`, que não abre, que passa do tamanho, sem a aba
 * da escala, sem nenhuma linha ou com linhas demais.
 */
export async function lerPlanilha(arquivo: Buffer): Promise<PlanilhaLida> {
  const planilha = await abrir(arquivo)
  const { aba, colunas } = abaDaEscala(planilha)
  const medicos = lerMedicos(planilha, aba)
  const celula = (linha: ExcelJS.Row, campo: ColunaDaEscala): ExcelJS.CellValue => {
    const coluna = colunas[campo]
    return coluna === undefined ? null : linha.getCell(coluna).value
  }

  const brutas: { numero: number; linha: ExcelJS.Row }[] = []
  aba.eachRow((linha, numero) => {
    if (numero === 1) return
    const preenchida = (Object.keys(COLUNAS_DA_ESCALA) as ColunaDaEscala[]).some(
      (campo) => textoOpcional(celula(linha, campo)) !== null,
    )
    if (preenchida) brutas.push({ numero, linha })
  })
  if (brutas.length === 0) throw erroDoArquivo(MENSAGENS_DA_LEITURA.semLinhas)
  if (brutas.length > LINHAS_MAXIMAS) {
    throw erroDoArquivo(MENSAGENS_DA_LEITURA.linhasDemais)
  }

  // Com a coluna Data preenchida em alguma linha, a escala é de datas; senão, semanal.
  const tipo: TipoDaEscala =
    colunas.data !== undefined && brutas.some(({ linha }) => textoOpcional(celula(linha, 'data')) !== null)
      ? 'DATAS'
      : 'SEMANAL'

  const linhas = brutas.map(({ numero, linha }): LinhaDaPlanilha => {
    const problemas: string[] = []
    let diaDaSemana: number | null = null
    let dataDaLinha: string | null = null
    if (tipo === 'DATAS') {
      const bruta = texto(celula(linha, 'data'))
      dataDaLinha = data(celula(linha, 'data'))
      if (!dataDaLinha) {
        problemas.push(bruta ? `A data não se lê: "${bruta}". Use dd/mm/aaaa.` : 'Sem a data.')
      }
    } else {
      const bruto = texto(celula(linha, 'diaDaSemana'))
      diaDaSemana = DIAS_DA_SEMANA.get(normalizar(bruto)) ?? null
      if (diaDaSemana === null) {
        problemas.push(
          bruto
            ? `O dia da semana não se lê: "${bruto}". Use de Segunda-feira a Domingo.`
            : 'Sem o dia da semana.',
        )
      }
    }

    const inicio = hora(celula(linha, 'inicio'))
    const fim = hora(celula(linha, 'fim'))
    for (const [nome, lida, campo] of [
      ['O início', inicio, 'inicio'],
      ['O término', fim, 'fim'],
    ] as const) {
      if (lida !== null) continue
      const bruto = texto(celula(linha, campo))
      problemas.push(
        bruto ? `${nome} não é uma hora: "${bruto}". Use como 07:00.` : `Sem ${nome.toLowerCase()}.`,
      )
    }

    const setor = texto(celula(linha, 'setor'))
    if (!setor) problemas.push('Sem o setor.')
    const profissional = texto(celula(linha, 'profissional'))
    if (!profissional) problemas.push('Sem o profissional.')

    const medico = medicos.get(normalizar(profissional))
    return {
      linha: numero,
      diaDaSemana,
      data: dataDaLinha,
      turno: texto(celula(linha, 'turno')),
      inicio,
      fim,
      setor,
      profissional,
      funcao: textoOpcional(celula(linha, 'funcao')) ?? medico?.funcao ?? null,
      registro: textoOpcional(celula(linha, 'registro')) ?? medico?.registro ?? null,
      problemas,
    }
  })

  return { tipo, aba: aba.name, linhas, setores: lerSetores(planilha, aba) }
}
