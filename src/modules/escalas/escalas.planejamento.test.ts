import { describe, expect, it } from 'vitest'
import type { LinhaDaPlanilha, PlanilhaLida } from './escalas.leitura'
import { assinaturaDasPropostas, planejar, type Contexto } from './escalas.planejamento'

// Nomes e registros inventados, como os de docs/escalas.md.

const MANHA = { id: 1, nome: 'Manhã', horaInicio: '07:00', horaFim: '13:00' }
const TARDE = { id: 2, nome: 'Tarde', horaInicio: '13:00', horaFim: '19:00' }
const NOITE = { id: 3, nome: 'Noite', horaInicio: '19:00', horaFim: '07:00' }

const PRONTO = { id: 10, nome: 'Pronto Atendimento', slug: 'pronto-atendimento', ativo: true }
const INTERNACAO = { id: 11, nome: 'Internação', slug: 'internacao', ativo: true }
const AMBULATORIO = { id: 12, nome: 'Ambulatório', slug: 'ambulatorio', ativo: true }
const MATERNIDADE = { id: 13, nome: 'Maternidade', slug: 'maternidade', ativo: false }

const SUPER_ADMIN: Contexto = {
  turnos: [MANHA, TARDE, NOITE],
  setores: [PRONTO, INTERNACAO, AMBULATORIO, MATERNIDADE],
  profissionais: [],
  setorIds: null,
  propoeTurnos: true,
  propoeSetores: true,
}

const GESTOR_DA_INTERNACAO: Contexto = {
  ...SUPER_ADMIN,
  setorIds: [INTERNACAO.id],
  propoeTurnos: false,
  propoeSetores: false,
}

let proxima = 2

function linha(dados: Partial<LinhaDaPlanilha> = {}): LinhaDaPlanilha {
  proxima += 1
  return {
    linha: proxima,
    diaDaSemana: 1,
    data: null,
    turno: 'Manhã',
    inicio: '07:00',
    fim: '13:00',
    setor: 'Internação',
    profissional: 'Carla Menezes',
    funcao: 'Enfermeira',
    registro: 'COREN-RS 000101',
    problemas: [],
    ...dados,
  }
}

function planilha(linhas: LinhaDaPlanilha[], setores: PlanilhaLida['setores'] = []): PlanilhaLida {
  return { tipo: 'SEMANAL', aba: 'Escala', linhas, setores }
}

/** Os turnos de cada plantão, por linha, como `[linha, [ids]]`. */
function turnosPorLinha(plano: ReturnType<typeof planejar>) {
  const porLinha = new Map<number, unknown[]>()
  for (const { linha: numero, turno } of plano.plantoes) {
    porLinha.set(numero, [...(porLinha.get(numero) ?? []), 'id' in turno ? turno.id : turno.chave])
  }
  return porLinha
}

describe('planejar: turnos', () => {
  it('o plantão de 12 horas vale para cada turno que cobre por inteiro, qualquer que seja o nome', () => {
    const doze = linha({ turno: 'Manhã', inicio: '07:00', fim: '19:00' })
    const plantao12h = linha({
      turno: 'Plantão 12h',
      inicio: '07:00',
      fim: '19:00',
      profissional: 'Rodrigo Pires',
      registro: null,
    })
    const noite = linha({ turno: 'Noite', inicio: '19:00', fim: '07:00' })
    const vinteEQuatro = linha({
      turno: 'Manhã',
      inicio: '07:00',
      fim: '07:00',
      profissional: 'Bianca Torres',
      registro: null,
    })

    const porLinha = turnosPorLinha(planejar(planilha([doze, plantao12h, noite, vinteEQuatro]), SUPER_ADMIN))

    expect(porLinha.get(doze.linha)).toEqual([MANHA.id, TARDE.id])
    expect(porLinha.get(plantao12h.linha)).toEqual([MANHA.id, TARDE.id])
    expect(porLinha.get(noite.linha)).toEqual([NOITE.id])
    expect(porLinha.get(vinteEQuatro.linha)).toEqual([MANHA.id, TARDE.id, NOITE.id])
  })

  it('acha o turno pelo nome sem acento e pela inicial; o nome que o sistema não tem vale pelo horário', () => {
    const semAcento = linha({ turno: 'manha' })
    const inicial = linha({ turno: 'T', inicio: '13:00', fim: '19:00' })
    const outroNome = linha({
      turno: 'Vespertino',
      inicio: '13:00',
      fim: '19:00',
      profissional: 'Paula Rezende',
      registro: null,
    })

    const plano = planejar(planilha([semAcento, inicial, outroNome]), SUPER_ADMIN)

    expect(Object.fromEntries(turnosPorLinha(plano))).toEqual({
      [semAcento.linha]: [MANHA.id],
      [inicial.linha]: [TARDE.id],
      [outroNome.linha]: [TARDE.id],
    })
    expect(plano.propostas.turnos).toEqual([])
  })

  it('o horário que mais aparece, diferente do sistema, vira a proposta de ajuste; a linha diferente, um aviso', () => {
    const linhas = [
      linha({ inicio: '07:00', fim: '12:00' }),
      linha({ inicio: '07:00', fim: '12:00', profissional: 'Tiago Lemos', registro: null }),
      linha({ inicio: '07:00', fim: '13:00', profissional: 'Paula Rezende', registro: null }),
      // O plantão de 12 horas não conta no horário da Manhã.
      linha({ inicio: '07:00', fim: '19:00', profissional: 'Rodrigo Pires', registro: null }),
      linha({ inicio: '07:00', fim: '19:00', profissional: 'Bianca Torres', registro: null }),
    ]

    const plano = planejar(planilha(linhas), SUPER_ADMIN)

    expect(plano.propostas.turnos).toEqual([
      {
        chave: `turno-${MANHA.id}`,
        tipo: 'AJUSTAR',
        turnoId: MANHA.id,
        nome: 'Manhã',
        sistema: { inicio: '07:00', fim: '13:00' },
        planilha: { inicio: '07:00', fim: '12:00' },
        linhas: 2,
      },
    ])
    expect(plano.avisos).toEqual([
      {
        linha: linhas[2]!.linha,
        mensagem: 'Nesta linha, a Manhã vai das 07:00 às 13:00, e nas outras, das 07:00 às 12:00.',
      },
    ])
  })

  it('o Gestor não recebe a proposta de ajuste: só o aviso de que o Super Admin ajusta', () => {
    const linhas = [
      linha({ fim: '12:00' }),
      linha({ fim: '12:00', profissional: 'Tiago Lemos', registro: null }),
    ]

    const plano = planejar(planilha(linhas), GESTOR_DA_INTERNACAO)

    expect(plano.propostas.turnos).toEqual([])
    expect(plano.avisos.map(({ mensagem }) => mensagem)).toEqual([
      'Na planilha, a Manhã vai das 07:00 às 12:00; no sistema, das 07:00 às 13:00. Só o Super Admin ajusta os turnos.',
    ])
    expect(plano.plantoes).toHaveLength(2)
  })

  it('o turno que o sistema não tem e não cobre um turno inteiro vira a proposta de um turno novo', () => {
    const madrugada = linha({ turno: 'Madrugada', inicio: '01:00', fim: '07:00' })
    const noite = linha({
      turno: 'Noite',
      inicio: '19:00',
      fim: '07:00',
      profissional: 'Sérgio Damasceno',
      registro: null,
    })
    const contexto = SUPER_ADMIN

    const comTurnoNovo = planejar(planilha([madrugada, noite]), contexto)
    expect(comTurnoNovo.propostas.turnos).toEqual([
      {
        chave: 'novo-madrugada',
        tipo: 'CRIAR',
        nome: 'Madrugada',
        planilha: { inicio: '01:00', fim: '07:00' },
        linhas: 1,
      },
    ])
    // Com o turno novo, a Noite das 19:00 às 07:00 cobre também a Madrugada.
    expect(Object.fromEntries(turnosPorLinha(comTurnoNovo))).toEqual({
      [madrugada.linha]: ['novo-madrugada'],
      [noite.linha]: [NOITE.id, 'novo-madrugada'],
    })

    const semTurnoNovo = planejar(planilha([madrugada, noite]), contexto, {
      turnos: new Map([['novo-madrugada', false]]),
    })
    expect(semTurnoNovo.problemas).toEqual([
      { linha: madrugada.linha, mensagem: 'O turno Madrugada não existe no sistema e não vai ser criado.' },
    ])
    expect(semTurnoNovo.linhasComProblema).toBe(1)
    expect(Object.fromEntries(turnosPorLinha(semTurnoNovo))).toEqual({ [noite.linha]: [NOITE.id] })
  })

  it('o plantão de mais de um turno usa os horários já ajustados', () => {
    // Na planilha, a Manhã vai das 07:00 às 12:00 e a Tarde, das 12:00 às 18:00.
    const linhas = [
      linha({ turno: 'Manhã', inicio: '07:00', fim: '12:00' }),
      linha({ turno: 'Manhã', inicio: '07:00', fim: '12:00', profissional: 'Tiago Lemos', registro: null }),
      linha({ turno: 'Tarde', inicio: '12:00', fim: '18:00', profissional: 'Paula Rezende', registro: null }),
      linha({
        turno: 'Diurno',
        inicio: '07:00',
        fim: '18:00',
        profissional: 'Rodrigo Pires',
        registro: null,
      }),
    ]
    const diurno = linhas[3]!.linha

    const ajustado = planejar(planilha(linhas), SUPER_ADMIN)
    expect(ajustado.propostas.turnos.map(({ chave, planilha: horario }) => [chave, horario])).toEqual([
      [`turno-${MANHA.id}`, { inicio: '07:00', fim: '12:00' }],
      [`turno-${TARDE.id}`, { inicio: '12:00', fim: '18:00' }],
    ])
    expect(turnosPorLinha(ajustado).get(diurno)).toEqual([MANHA.id, TARDE.id])

    // Sem os ajustes, das 07:00 às 18:00 cobre só a Manhã do sistema (07:00 às 13:00).
    const semAjuste = planejar(planilha(linhas), SUPER_ADMIN, {
      turnos: new Map([
        [`turno-${MANHA.id}`, false],
        [`turno-${TARDE.id}`, false],
      ]),
    })
    expect(turnosPorLinha(semAjuste).get(diurno)).toEqual([MANHA.id])
  })
})

describe('planejar: setores', () => {
  it('o setor que o sistema não tem: juntar ao setor da unidade da aba Setores, ou criar', () => {
    const linhas = [
      linha({ setor: 'Cardiologia', turno: 'Manhã' }),
      linha({ setor: 'cardiologia', turno: 'Tarde', inicio: '13:00', fim: '19:00' }),
      linha({ setor: 'UTI Adulto', turno: 'Noite', inicio: '19:00', fim: '07:00' }),
      linha({ setor: 'pronto atendimento' }),
    ]
    const abaSetores = [
      { nome: 'Cardiologia', unidade: 'Ambulatório', descricao: 'Consultas de cardiologia.' },
      { nome: 'UTI Adulto', unidade: 'Unidade de Terapia Intensiva', descricao: 'Leitos de UTI.' },
    ]

    const plano = planejar(planilha(linhas, abaSetores), SUPER_ADMIN)

    expect(plano.propostas.setoresNovos).toEqual([
      {
        chave: 'cardiologia',
        nome: 'Cardiologia',
        unidade: 'Ambulatório',
        descricao: 'Consultas de cardiologia.',
        linhas: 2,
        sugestao: { acao: 'JUNTAR', setorId: AMBULATORIO.id, nome: 'Ambulatório' },
      },
      {
        chave: 'utiadulto',
        nome: 'UTI Adulto',
        unidade: 'Unidade de Terapia Intensiva',
        descricao: 'Leitos de UTI.',
        linhas: 1,
        sugestao: { acao: 'CRIAR' },
      },
    ])
    // A Internação não aparece; o Ambulatório recebe a Cardiologia; a Maternidade já está desativada.
    expect(plano.propostas.setoresAusentes).toEqual([{ setorId: INTERNACAO.id, nome: 'Internação' }])
    expect(plano.plantoes.map(({ setor }) => setor)).toEqual([
      { id: AMBULATORIO.id },
      { id: AMBULATORIO.id },
      { chave: 'utiadulto' },
      { id: PRONTO.id },
    ])
  })

  it('o setor deixado de fora tira as linhas dele, cada uma com o problema', () => {
    const linhas = [linha({ setor: 'UTI Adulto' }), linha({ setor: 'Internação' })]

    const plano = planejar(planilha(linhas), SUPER_ADMIN, {
      setoresNovos: new Map([['utiadulto', { acao: 'DEIXAR_DE_FORA' }]]),
    })

    expect(plano.problemas).toEqual([
      { linha: linhas[0]!.linha, mensagem: 'O setor UTI Adulto fica de fora.' },
    ])
    expect(plano.plantoes.map(({ setor }) => setor)).toEqual([{ id: INTERNACAO.id }])
  })

  it('o Gestor fica só com as linhas dos setores dele, sem propostas, e as outras saem com um aviso', () => {
    const linhas = [
      linha({ setor: 'Internação' }),
      linha({ setor: 'Pronto Atendimento' }),
      linha({ setor: 'UTI Adulto' }),
    ]

    const plano = planejar(planilha(linhas), GESTOR_DA_INTERNACAO)

    expect(plano.plantoes.map(({ setor }) => setor)).toEqual([{ id: INTERNACAO.id }])
    expect(plano.propostas).toEqual({ turnos: [], setoresNovos: [], setoresAusentes: [] })
    expect(plano.avisos).toEqual([
      { linha: null, mensagem: '2 linhas de setores que não são seus ficaram de fora.' },
    ])
    expect(plano.linhasComProblema).toBe(0)
  })
})

describe('planejar: profissionais e problemas', () => {
  it('a mesma pessoa pelo registro, e a linha só com o nome vai para a pessoa de registro com o mesmo nome', () => {
    const linhas = [
      linha({ profissional: 'Rodrigo Pires', registro: null, funcao: null }),
      linha({
        profissional: 'Rodrigo Pires',
        registro: 'CRM-RS 000201',
        funcao: 'Médico plantonista',
        diaDaSemana: 2,
      }),
      linha({ profissional: 'RODRIGO PIRES', registro: 'crm rs 000201', funcao: null, diaDaSemana: 3 }),
      linha({ profissional: 'Carla Menezes', registro: 'COREN-RS 000101' }),
    ]

    const plano = planejar(planilha(linhas), SUPER_ADMIN)

    expect(plano.pessoas).toEqual([
      {
        chave: 'registro:CRMRS000201',
        nome: 'Rodrigo Pires',
        registro: 'CRM-RS 000201',
        funcao: 'Médico plantonista',
        profissionalId: null,
      },
      {
        chave: 'registro:CORENRS000101',
        nome: 'Carla Menezes',
        registro: 'COREN-RS 000101',
        funcao: 'Enfermeira',
        profissionalId: null,
      },
    ])
    expect(new Set(plano.plantoes.map(({ pessoa }) => pessoa)).size).toBe(2)
  })

  it('acha o profissional que já existe pelo registro ou pelo nome; registro diferente é outra pessoa', () => {
    const contexto: Contexto = {
      ...SUPER_ADMIN,
      profissionais: [
        { id: 1, nome: 'Carla Menezes', registro: 'COREN-RS 000101' },
        { id: 2, nome: 'Tiago Lemos', registro: null },
        { id: 3, nome: 'Paula Rezende', registro: 'COREN-RS 000999' },
      ],
    }
    const linhas = [
      linha({ profissional: 'Carla M.', registro: 'COREN-RS 000101' }),
      linha({ profissional: 'Tiago Lemos', registro: 'COREN-RS 000102' }),
      linha({ profissional: 'Paula Rezende', registro: 'COREN-RS 000103' }),
    ]

    const plano = planejar(planilha(linhas), contexto)

    expect(plano.pessoas.map(({ nome, profissionalId }) => [nome, profissionalId])).toEqual([
      ['Carla M.', 1],
      ['Tiago Lemos', 2],
      ['Paula Rezende', null],
    ])
  })

  it('as linhas com problema de leitura ficam de fora, e as outras entram', () => {
    const ruim = linha({
      inicio: null,
      problemas: ['O início não é uma hora: "manhã". Use como 07:00.', 'Sem o profissional.'],
    })
    const boa = linha()

    const plano = planejar(planilha([ruim, boa]), SUPER_ADMIN)

    expect(plano.problemas).toEqual([
      { linha: ruim.linha, mensagem: 'O início não é uma hora: "manhã". Use como 07:00.' },
      { linha: ruim.linha, mensagem: 'Sem o profissional.' },
    ])
    expect(plano.linhasComProblema).toBe(1)
    expect(plano.plantoes.map(({ linha: numero }) => numero)).toEqual([boa.linha])
  })

  it('a linha repetida não vira dois plantões', () => {
    const plano = planejar(planilha([linha(), linha()]), SUPER_ADMIN)

    expect(plano.plantoes).toHaveLength(1)
  })

  it('a assinatura das propostas muda quando o sistema muda', () => {
    const linhas = [linha({ setor: 'UTI Adulto' })]
    const antes = assinaturaDasPropostas(planejar(planilha(linhas), SUPER_ADMIN).propostas)
    const comUti = {
      ...SUPER_ADMIN,
      setores: [...SUPER_ADMIN.setores, { id: 20, nome: 'UTI Adulto', slug: 'uti', ativo: false }],
    }

    expect(assinaturaDasPropostas(planejar(planilha(linhas), SUPER_ADMIN).propostas)).toBe(antes)
    expect(assinaturaDasPropostas(planejar(planilha(linhas), comUti).propostas)).not.toBe(antes)
  })
})
