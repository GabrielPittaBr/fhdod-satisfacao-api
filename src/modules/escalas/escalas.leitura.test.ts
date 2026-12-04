import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { corrigirCaminhos, LINHAS_MAXIMAS, lerPlanilha, MENSAGENS_DA_LEITURA } from './escalas.leitura'
import { gerarModelo } from './escalas.modelo'

// Nomes e registros inventados, como os de docs/escalas.md.

/** Um `.xlsx` em memória, com as abas na ordem dada e as linhas de cada uma. */
async function xlsx(abas: Record<string, ExcelJS.CellValue[][]>): Promise<Buffer> {
  const livro = new ExcelJS.Workbook()
  for (const [nome, linhas] of Object.entries(abas)) {
    const aba = livro.addWorksheet(nome)
    for (const linha of linhas) aba.addRow(linha)
  }
  return Buffer.from(await livro.xlsx.writeBuffer())
}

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

/** A hora do Excel, que o exceljs lê como uma data de 30/12/1899. */
function horaDoExcel(horas: number): Date {
  return new Date(Date.UTC(1899, 11, 30, horas))
}

function erroDoArquivo(mensagem: string) {
  return { codigo: 'VALIDACAO', message: mensagem, detalhes: [{ campo: 'arquivo', mensagem }] }
}

describe('lerPlanilha: colunas e valores', () => {
  it('acha a aba e as colunas pelo nome, sem diferença de maiúsculas, acentos e espaços', async () => {
    const arquivo = await xlsx({
      Instruções: [['Leia antes'], ['Esta aba não é a da escala.']],
      'Plantões de dezembro': [
        [
          'DIA',
          'turno',
          'Hora de início',
          'Saída',
          ' SETOR ',
          'Médico responsável',
          'Especialidade',
          'CRM',
          'Observação',
        ],
        ['seg', 'Manhã', '7h', '13h', 'Internação', 'Carla Menezes', 'Enfermeira', 'COREN-RS 000101', 'x'],
        [],
        [
          'Terça-feira',
          'Noite',
          '19:00:00',
          '07h00',
          'Pronto Atendimento',
          '  Sérgio   Damasceno ',
          '—',
          '-',
        ],
        // 13:00 e 19:00 como fração do dia, numa célula sem formato.
        ['SÁBADO', 'Tarde', 13 / 24, 19 / 24, 'Internação', 'Paula Rezende'],
        [
          'Domingo',
          'Manhã',
          horaDoExcel(7),
          new Date(Date.UTC(2026, 11, 6, 13)),
          'Internação',
          'Tiago Lemos',
        ],
      ],
    })

    const lida = await lerPlanilha(arquivo)

    expect(lida).toMatchObject({ tipo: 'SEMANAL', aba: 'Plantões de dezembro', setores: [] })
    const comum = { data: null, funcao: null, registro: null, problemas: [] }
    expect(lida.linhas).toEqual([
      {
        ...comum,
        linha: 2,
        diaDaSemana: 1,
        turno: 'Manhã',
        inicio: '07:00',
        fim: '13:00',
        setor: 'Internação',
        profissional: 'Carla Menezes',
        funcao: 'Enfermeira',
        registro: 'COREN-RS 000101',
      },
      // A linha 3, vazia, é pulada; o número das outras é o da planilha.
      {
        ...comum,
        linha: 4,
        diaDaSemana: 2,
        turno: 'Noite',
        inicio: '19:00',
        fim: '07:00',
        setor: 'Pronto Atendimento',
        profissional: 'Sérgio Damasceno',
      },
      {
        ...comum,
        linha: 5,
        diaDaSemana: 6,
        turno: 'Tarde',
        inicio: '13:00',
        fim: '19:00',
        setor: 'Internação',
        profissional: 'Paula Rezende',
      },
      {
        ...comum,
        linha: 6,
        diaDaSemana: 7,
        turno: 'Manhã',
        inicio: '07:00',
        fim: '13:00',
        setor: 'Internação',
        profissional: 'Tiago Lemos',
      },
    ])
  })

  it('com a coluna Data preenchida, a escala é de datas, e o dia da semana não conta', async () => {
    const arquivo = await xlsx({
      Escala: [
        ['Data', ...CABECALHO],
        ['07/12/2026', 'Quarta-feira', 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        [new Date(Date.UTC(2026, 11, 8)), null, 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        ['2026-12-09', null, 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        // O número de série do Excel: 46366 é 10/12/2026.
        [46366, null, 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        ['11/12/26', null, 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        ['31/02/2026', null, 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        [null, 'Sábado', 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
      ],
    })

    const lida = await lerPlanilha(arquivo)

    expect(lida.tipo).toBe('DATAS')
    expect(lida.linhas.map(({ data, diaDaSemana, problemas }) => [data, diaDaSemana, problemas])).toEqual([
      ['2026-12-07', null, []],
      ['2026-12-08', null, []],
      ['2026-12-09', null, []],
      ['2026-12-10', null, []],
      ['2026-12-11', null, []],
      [null, null, ['A data não se lê: "31/02/2026". Use dd/mm/aaaa.']],
      [null, null, ['Sem a data.']],
    ])
  })

  it('cada linha volta com os problemas dela, e as outras seguem', async () => {
    const arquivo = await xlsx({
      Escala: [
        CABECALHO,
        ['Segundo', 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes'],
        [null, 'Manhã', 'manhã', null, null, null, 'Enfermeira'],
        ['Segunda-feira', 'Manhã', '25:00', '7:60', 'Internação', 'Carla Menezes'],
        ['Segunda-feira', null, '24:00', '07:00', 'Internação', 'Carla Menezes'],
      ],
    })

    const lida = await lerPlanilha(arquivo)

    expect(lida.linhas.map(({ linha, problemas }) => [linha, problemas])).toEqual([
      [2, ['O dia da semana não se lê: "Segundo". Use de Segunda-feira a Domingo.']],
      [
        3,
        [
          'Sem o dia da semana.',
          'O início não é uma hora: "manhã". Use como 07:00.',
          'Sem o término.',
          'Sem o setor.',
          'Sem o profissional.',
        ],
      ],
      [
        4,
        [
          'O início não é uma hora: "25:00". Use como 07:00.',
          'O término não é uma hora: "7:60". Use como 07:00.',
        ],
      ],
      // Sem o turno a linha se lê: o horário diz o turno.
      [5, []],
    ])
    expect(lida.linhas[3]).toMatchObject({ turno: '', inicio: '00:00', fim: '07:00' })
  })

  it('a aba Médicos completa o registro e a função; a aba Setores vem inteira', async () => {
    const arquivo = await xlsx({
      Escala: [
        CABECALHO,
        ['Segunda-feira', 'Manhã', '07:00', '13:00', 'UTI Adulto', 'Dr. Rodrigo Pires'],
        [
          'Segunda-feira',
          'Tarde',
          '13:00',
          '19:00',
          'UTI Adulto',
          'Bianca Torres',
          'Intensivista',
          'CRM-RS 000999',
        ],
      ],
      Médicos: [
        ['Nome do médico', 'Especialidade', 'Registro fictício'],
        ['dr rodrigo pires', 'Clínico geral', 'CRM-RS 000201'],
        ['Bianca Torres', 'Pediatra', 'CRM-RS 000202'],
      ],
      Setores: [
        ['Setor', 'Unidade', 'Descrição'],
        ['UTI Adulto', 'Unidade de Terapia Intensiva', 'Leitos de terapia intensiva para adultos.'],
        ['Cardiologia', 'Ambulatório', null],
        [null, 'Ambulatório', 'Sem o nome, a linha é pulada.'],
      ],
    })

    const lida = await lerPlanilha(arquivo)

    expect(lida.linhas.map(({ profissional, funcao, registro }) => [profissional, funcao, registro])).toEqual(
      [
        ['Dr. Rodrigo Pires', 'Clínico geral', 'CRM-RS 000201'],
        // O que está na linha vale mais que a aba Médicos.
        ['Bianca Torres', 'Intensivista', 'CRM-RS 000999'],
      ],
    )
    expect(lida.setores).toEqual([
      {
        nome: 'UTI Adulto',
        unidade: 'Unidade de Terapia Intensiva',
        descricao: 'Leitos de terapia intensiva para adultos.',
      },
      { nome: 'Cardiologia', unidade: 'Ambulatório', descricao: null },
    ])
  })
})

describe('lerPlanilha: os arquivos que não servem', () => {
  it('o que não é .xlsx, e o .xlsx cortado, dão 400 no campo arquivo', async () => {
    await expect(lerPlanilha(Buffer.from('Dia;Turno;Início\n'))).rejects.toMatchObject(
      erroDoArquivo(MENSAGENS_DA_LEITURA.naoEXlsx),
    )
    const inteiro = await xlsx({ Escala: [CABECALHO] })
    await expect(lerPlanilha(inteiro.subarray(0, inteiro.length / 2))).rejects.toMatchObject(
      erroDoArquivo(MENSAGENS_DA_LEITURA.naoEXlsx),
    )
  })

  it('sem a aba da escala, a mensagem diz as colunas que faltam', async () => {
    const arquivo = await xlsx({
      Resumo: [['Total'], [12]],
      Escala: [['Dia', 'Turno', 'Setor', 'Nome']],
    })

    await expect(lerPlanilha(arquivo)).rejects.toMatchObject(
      erroDoArquivo(
        'A planilha não tem a aba da escala: faltam as colunas Início, Término, na primeira linha.',
      ),
    )
  })

  it('o modelo vazio não tem linhas', async () => {
    await expect(lerPlanilha(await gerarModelo())).rejects.toMatchObject(
      erroDoArquivo(MENSAGENS_DA_LEITURA.semLinhas),
    )
  })

  it(`mais de ${LINHAS_MAXIMAS} linhas dão 400`, async () => {
    const linha = ['Segunda-feira', 'Manhã', '07:00', '13:00', 'Internação', 'Carla Menezes']
    const arquivo = await xlsx({
      Escala: [CABECALHO, ...Array.from({ length: LINHAS_MAXIMAS + 1 }, () => linha)],
    })

    await expect(lerPlanilha(arquivo)).rejects.toMatchObject(erroDoArquivo(MENSAGENS_DA_LEITURA.linhasDemais))
  })

  it('o zip que cresce demais ao descompactar dá 400', async () => {
    const zip = new JSZip()
    zip.file('xl/worksheets/sheet1.xml', '0'.repeat(51 * 1024 * 1024))
    const arquivo = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })

    await expect(lerPlanilha(arquivo)).rejects.toMatchObject(erroDoArquivo(MENSAGENS_DA_LEITURA.grandeDemais))
  })
})

describe('corrigirCaminhos', () => {
  /** A planilha simulada como ela veio (seção 12 de docs/escalas.md): as tabelas com o caminho absoluto. */
  async function simuladaComoVeio(): Promise<Buffer> {
    const zip = await JSZip.loadAsync(await readFile('docs/modelos/escala-medica-simulada.xlsx'))
    for (const nome of Object.keys(zip.files).filter(
      (caminho) => caminho.startsWith('xl/worksheets/_rels/') && caminho.endsWith('.rels'),
    )) {
      const xml = await zip.file(nome)!.async('string')
      zip.file(nome, xml.replaceAll('Target="../tables/', 'Target="/xl/tables/'))
    }
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
  }

  const ligacoes = async (arquivo: Buffer, nome: string) =>
    (await JSZip.loadAsync(arquivo)).file(nome)!.async('string')

  it('troca os caminhos absolutos pelos relativos: a planilha que o exceljs sozinho não abre se lê', async () => {
    const comoVeio = await simuladaComoVeio()
    await expect(new ExcelJS.Workbook().xlsx.load(new Uint8Array(comoVeio).buffer)).rejects.toThrow()

    const corrigida = await corrigirCaminhos(comoVeio)
    expect(await ligacoes(corrigida, 'xl/worksheets/_rels/sheet2.xml.rels')).toContain(
      'Target="../tables/table1.xml"',
    )
    const doLivro = await ligacoes(corrigida, 'xl/_rels/workbook.xml.rels')
    expect(doLivro).toContain('Target="worksheets/sheet1.xml"')
    expect(doLivro).not.toContain('Target="/')

    const lida = await lerPlanilha(comoVeio)
    expect(lida).toMatchObject({ tipo: 'SEMANAL', aba: 'Escala semanal' })
    expect(lida.linhas).toHaveLength(60)
    expect(lida.linhas.every(({ problemas }) => problemas.length === 0)).toBe(true)
    expect(lida.setores).toHaveLength(10)
    // A aba Médicos completa o registro de quem está na escala.
    expect(lida.linhas[0]).toMatchObject({ profissional: 'Dra. Helena Martins', registro: 'CRM-RS 000001' })
  })

  it('sem caminho absoluto, o arquivo volta como veio', async () => {
    const arquivo = await xlsx({ Escala: [CABECALHO] })

    expect(await corrigirCaminhos(arquivo)).toBe(arquivo)
  })
})
