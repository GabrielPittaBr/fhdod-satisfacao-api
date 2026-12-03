import ExcelJS from 'exceljs'

// O modelo básico da planilha de escala (docs/escalas.md, seção 9), para quem não tem planilha: o mesmo de
// docs/modelos/escala-modelo.xlsx, sem as linhas do exemplo. Gerado aqui porque a imagem de produção não leva a
// pasta docs/.

export const NOME_DO_MODELO = 'modelo-de-escala.xlsx'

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
const LARGURAS = [16, 10, 10, 10, 22, 22, 24, 18]

/** Linhas com as listas dos dias e dos turnos e o formato de texto nos horários. */
const LINHAS_PREPARADAS = 500

const FUNDO_DO_CABECALHO: ExcelJS.Fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5F8B' } }

const LEIA_ME: [string, string][] = [
  [
    'Para que serve',
    'A escala diz quem trabalha em cada setor, em cada dia da semana e turno. O sistema liga cada avaliação à ' +
      'equipe do plantão daquele setor, dia e turno, nunca a um profissional sozinho.',
  ],
  [
    'Uma linha por',
    'Profissional, dia da semana, turno e setor. A mesma pessoa em dois turnos ocupa duas linhas.',
  ],
  [
    'Dia da semana',
    'De Segunda-feira a Domingo. A semana se repete: na importação, você escolhe a partir de quando a escala ' +
      'vale, e ela vale até a próxima importação.',
  ],
  ['Turno', 'Manhã (07:00 às 13:00), Tarde (13:00 às 19:00) ou Noite (19:00 às 07:00 do dia seguinte).'],
  [
    'Início e Término',
    'O horário do plantão, como 07:00. Plantão de 12 horas: escreva o horário inteiro (07:00 e 19:00) e o turno ' +
      'em que ele começa. Ele vale para a Manhã e a Tarde.',
  ],
  [
    'Setor',
    'O nome do setor como está no sistema. Um setor que o sistema não tem aparece na prévia, para criar ou juntar ' +
      'a outro.',
  ],
  ['Profissional', 'O nome de quem está no plantão.'],
  ['Função', 'Opcional. Por exemplo: Enfermeira, Técnico de enfermagem, Médico plantonista.'],
  [
    'Registro',
    'Opcional. O registro no conselho, como CRM-RS ou COREN-RS. Ajuda o sistema a reconhecer a mesma pessoa de ' +
      'uma importação para outra.',
  ],
  [
    'Antes de gravar',
    'O sistema mostra uma prévia com os avisos e as mudanças propostas nos turnos e nos setores. Nada muda até ' +
      'você confirmar.',
  ],
]

function destacarCabecalho(linha: ExcelJS.Row) {
  linha.height = 20
  linha.eachCell((celula) => {
    celula.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    celula.fill = FUNDO_DO_CABECALHO
    celula.alignment = { vertical: 'middle' }
  })
}

/** O modelo pronto, em memória: são poucos kB. */
export async function gerarModelo(): Promise<Buffer> {
  const livro = new ExcelJS.Workbook()
  livro.creator = 'Sistema de Satisfação Hospitalar'

  const escala = livro.addWorksheet('Escala', { views: [{ state: 'frozen', ySplit: 1 }] })
  escala.columns = LARGURAS.map((width) => ({ width }))
  destacarCabecalho(escala.addRow(CABECALHO))
  escala.autoFilter = 'A1:H1'
  for (let linha = 2; linha <= LINHAS_PREPARADAS; linha += 1) {
    escala.getCell(`A${linha}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Segunda-feira,Terça-feira,Quarta-feira,Quinta-feira,Sexta-feira,Sábado,Domingo"'],
      showErrorMessage: true,
      errorTitle: 'Dia da semana',
      error: 'Escolha um dia da lista, de Segunda-feira a Domingo.',
    }
    escala.getCell(`B${linha}`).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Manhã,Tarde,Noite"'],
      showErrorMessage: true,
      errorTitle: 'Turno',
      error: 'Escolha Manhã, Tarde ou Noite.',
    }
    // Os horários como texto: o Excel não troca 07:00 por uma fração do dia.
    escala.getCell(`C${linha}`).numFmt = '@'
    escala.getCell(`D${linha}`).numFmt = '@'
  }

  const leiaMe = livro.addWorksheet('Leia-me', { views: [{ state: 'frozen', ySplit: 1 }] })
  leiaMe.columns = [{ width: 18 }, { width: 100 }]
  destacarCabecalho(leiaMe.addRow(['Campo', 'Como preencher']))
  for (const [campo, texto] of LEIA_ME) {
    const linha = leiaMe.addRow([campo, texto])
    linha.getCell(1).font = { bold: true }
    linha.eachCell((celula) => {
      celula.alignment = { vertical: 'top', wrapText: true }
    })
  }

  return Buffer.from(await livro.xlsx.writeBuffer())
}
