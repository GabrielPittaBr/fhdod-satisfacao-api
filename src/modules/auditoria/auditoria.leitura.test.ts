import { describe, expect, it } from 'vitest'
import { montarAcao, referenciasDasLinhas, type Nomes } from './auditoria.leitura'
import type { LinhaGravada } from './auditoria.repository'

const CRIADO_EM = new Date('2026-11-10T15:00:00.000Z')

function linha(dados: Partial<LinhaGravada> & Pick<LinhaGravada, 'acao' | 'entidade'>): LinhaGravada {
  return {
    id: 1,
    usuarioId: 7,
    entidadeId: null,
    dados: null,
    setoresDaAcao: [],
    ip: '198.51.100.7',
    criadoEm: CRIADO_EM,
    ...dados,
  }
}

const NOMES: Nomes = {
  usuarios: new Map([[7, { nome: 'Ana Lima', perfil: 'GESTOR' }]]),
  setores: new Map([
    [1, 'Raio-X'],
    [2, 'Laboratório'],
  ]),
  categorias: new Map([
    [3, 'Atendimento'],
    [4, 'Estrutura'],
  ]),
  perguntas: new Map([
    [10, 'O exame foi explicado?'],
    [11, 'A sala estava limpa?'],
  ]),
  turnos: new Map([[5, 'Manhã']]),
  telas: new Map(),
}

describe('referenciasDasLinhas', () => {
  it('junta os IDs que precisam de nome: autores, alvos, setores e os registros citados em dados', () => {
    const referencias = referenciasDasLinhas([
      linha({
        acao: 'edicao_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '10',
        setoresDaAcao: [1],
        dados: { setorId: 1, antes: { categoriaId: 3 }, depois: { categoriaId: 4 } },
      }),
      linha({
        usuarioId: 8,
        acao: 'reordenacao_de_perguntas',
        entidade: 'perguntas',
        setoresDaAcao: [1],
        dados: { setorId: 1, antes: [10, 11], depois: [11, 10] },
      }),
      linha({
        acao: 'exportacao_de_respostas',
        entidade: 'respostas',
        setoresDaAcao: [2],
        dados: { filtros: { setorId: 2, turnoId: 5 } },
      }),
    ])

    expect(referencias).toEqual({
      usuarios: new Set([7, 8]),
      setores: new Set([1, 2]),
      categorias: new Set([3, 4]),
      perguntas: new Set([10, 11]),
      turnos: new Set([5]),
      telas: new Set(),
    })
  })
})

describe('montarAcao', () => {
  it('a edição traz só os campos que mudaram, com o nome da categoria', () => {
    const acao = montarAcao(
      linha({
        acao: 'edicao_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '10',
        setoresDaAcao: [1],
        dados: {
          setorId: 1,
          antes: { texto: 'O exame foi explicado?', categoriaId: 3, tipo: 'SIM_NAO', opcoes: null },
          depois: {
            texto: 'O exame foi explicado?',
            categoriaId: 4,
            tipo: 'MULTIPLA_ESCOLHA',
            opcoes: ['Sim', 'Não'],
          },
        },
      }),
      NOMES,
      { comIp: true },
    )

    expect(acao).toEqual({
      id: 1,
      criadoEm: '2026-11-10T15:00:00.000Z',
      acao: 'edicao_de_pergunta',
      autor: { id: 7, nome: 'Ana Lima', perfil: 'GESTOR' },
      alvo: { tipo: 'pergunta', id: 10, nome: 'O exame foi explicado?' },
      setores: [{ id: 1, nome: 'Raio-X' }],
      mudancas: [
        { campo: 'categoria', antes: 'Atendimento', depois: 'Estrutura' },
        { campo: 'tipo', antes: 'SIM_NAO', depois: 'MULTIPLA_ESCOLHA' },
        { campo: 'opcoes', antes: null, depois: ['Sim', 'Não'] },
      ],
      exportacao: null,
      ip: '198.51.100.7',
    })
  })

  it('as sugestões do comentário valem para todos os setores: sem alvo e sem setor, só com as listas que mudaram', () => {
    const vazias = { ELOGIO: [], RECLAMACAO: [], SUGESTAO: [], OUTRO: [] }
    const acao = montarAcao(
      linha({
        acao: 'edicao_de_sugestoes_do_comentario',
        entidade: 'configuracoes',
        entidadeId: null,
        setoresDaAcao: [],
        dados: { antes: vazias, depois: { ...vazias, RECLAMACAO: ['Esperei muito tempo'] } },
      }),
      NOMES,
      { comIp: false },
    )

    expect(acao).toMatchObject({
      alvo: null,
      setores: [],
      mudancas: [{ campo: 'sugestoesDeReclamacao', antes: [], depois: ['Esperei muito tempo'] }],
    })
  })

  it('as configurações: cada uma com o número de antes e o de depois, só o que mudou, sem alvo', () => {
    const daConfiguracao = (antes: object, depois: object) =>
      montarAcao(
        linha({
          acao: 'edicao_de_configuracoes',
          entidade: 'configuracoes',
          entidadeId: null,
          setoresDaAcao: [],
          dados: { antes, depois },
        }),
        NOMES,
        { comIp: false },
      )

    expect(
      daConfiguracao({ totem_inatividade_segundos: 60 }, { totem_inatividade_segundos: 45 }),
    ).toMatchObject({
      alvo: null,
      setores: [],
      mudancas: [{ campo: 'totemInatividadeSegundos', antes: 60, depois: 45 }],
    })
    expect(
      daConfiguracao(
        { totem_reinicio_segundos: 15, totem_inatividade_segundos: 60 },
        { totem_reinicio_segundos: 10, totem_inatividade_segundos: 90 },
      ).mudancas,
    ).toEqual([
      { campo: 'totemReinicioSegundos', antes: 15, depois: 10 },
      { campo: 'totemInatividadeSegundos', antes: 60, depois: 90 },
    ])
    expect(
      daConfiguracao(
        {
          nps_limite_baixa: 6,
          nps_limite_baixissima: 2,
          escala_limite_baixa: 3,
          escala_limite_baixissima: 1,
          escala_motivo_ate_nota: 2,
          texto_limite_caracteres: 500,
        },
        {
          nps_limite_baixa: 5,
          nps_limite_baixissima: 0,
          escala_limite_baixa: 4,
          escala_limite_baixissima: 2,
          escala_motivo_ate_nota: 3,
          texto_limite_caracteres: 800,
        },
      ).mudancas,
    ).toEqual([
      { campo: 'npsLimiteBaixa', antes: 6, depois: 5 },
      { campo: 'npsLimiteBaixissima', antes: 2, depois: 0 },
      { campo: 'escalaLimiteBaixa', antes: 3, depois: 4 },
      { campo: 'escalaLimiteBaixissima', antes: 1, depois: 2 },
      { campo: 'escalaMotivoAteNota', antes: 2, depois: 3 },
      { campo: 'textoLimiteCaracteres', antes: 500, depois: 800 },
    ])
  })

  it('as sugestões do comentário gravadas antes, por setor, continuam sobre o setor', () => {
    const vazias = { ELOGIO: [], RECLAMACAO: [], SUGESTAO: [], OUTRO: [] }
    const acao = montarAcao(
      linha({
        acao: 'edicao_de_sugestoes_do_comentario',
        entidade: 'setores',
        entidadeId: '1',
        setoresDaAcao: [1],
        dados: {
          setorId: 1,
          antes: { ...vazias, OUTRO: ['Quero falar com a ouvidoria'] },
          depois: { ...vazias, ELOGIO: ['A equipe foi atenciosa'], OUTRO: ['Quero falar com a ouvidoria'] },
        },
      }),
      NOMES,
      { comIp: false },
    )

    expect(acao).toMatchObject({
      alvo: { tipo: 'setor', id: 1, nome: 'Raio-X' },
      setores: [{ id: 1, nome: 'Raio-X' }],
      mudancas: [{ campo: 'sugestoesDeElogio', antes: [], depois: ['A equipe foi atenciosa'] }],
    })
  })

  it('a criação deixa de fora o que ficou vazio: as opções nulas e a lista de sugestões vazia', () => {
    const acao = montarAcao(
      linha({
        acao: 'criacao_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '11',
        setoresDaAcao: [1],
        dados: {
          setorId: 1,
          texto: 'A sala estava limpa?',
          categoriaId: 4,
          tipo: 'SIM_NAO',
          opcoes: null,
          sugestoes: [],
        },
      }),
      NOMES,
      { comIp: false },
    )

    expect(acao.mudancas).toEqual([
      { campo: 'texto', antes: null, depois: 'A sala estava limpa?' },
      { campo: 'categoria', antes: null, depois: 'Estrutura' },
      { campo: 'tipo', antes: null, depois: 'SIM_NAO' },
    ])
  })

  it('a nova ordem das perguntas é sobre o setor, com os textos na ordem gravada', () => {
    const acao = montarAcao(
      linha({
        acao: 'reordenacao_de_perguntas',
        entidade: 'perguntas',
        setoresDaAcao: [1],
        dados: { setorId: 1, antes: [10, 11], depois: [11, 10] },
      }),
      NOMES,
      { comIp: false },
    )

    expect(acao.alvo).toEqual({ tipo: 'setor', id: 1, nome: 'Raio-X' })
    expect(acao.mudancas).toEqual([
      {
        campo: 'ordem',
        antes: ['O exame foi explicado?', 'A sala estava limpa?'],
        depois: ['A sala estava limpa?', 'O exame foi explicado?'],
      },
    ])
  })

  it('a mudança de situação diz o antes e o depois', () => {
    const acao = montarAcao(
      linha({
        acao: 'alteracao_de_status_de_pergunta',
        entidade: 'perguntas',
        entidadeId: '11',
        dados: { setorId: 1, ativa: false },
      }),
      NOMES,
      { comIp: false },
    )

    expect(acao.mudancas).toEqual([{ campo: 'ativa', antes: true, depois: false }])
  })

  it('sem o IP, o campo não existe; os setores saem em ordem alfabética', () => {
    const acao = montarAcao(
      linha({ acao: 'exportacao_de_resumo', entidade: 'respostas', setoresDaAcao: [1, 2] }),
      NOMES,
      { comIp: false },
    )

    expect(acao).not.toHaveProperty('ip')
    expect(acao.setores).toEqual([
      { id: 2, nome: 'Laboratório' },
      { id: 1, nome: 'Raio-X' },
    ])
  })

  it('uma linha com um formato inesperado não quebra: o que não se lê fica de fora', () => {
    const acao = montarAcao(
      linha({
        usuarioId: 99,
        acao: 'acao_que_nao_existe_mais',
        entidade: 'tabela_antiga',
        entidadeId: 'abc',
        setoresDaAcao: [404],
        dados: ['lista', 'no', 'lugar', 'do', 'objeto'],
        ip: null,
      }),
      NOMES,
      { comIp: true },
    )

    expect(acao).toMatchObject({ autor: null, alvo: null, setores: [], mudancas: [], ip: null })
  })

  it('a exportação antiga sem os campos novos sai com os valores vazios', () => {
    const acao = montarAcao(
      linha({ acao: 'exportacao_de_respostas', entidade: 'respostas', dados: { filtros: 'quebrado' } }),
      NOMES,
      { comIp: false },
    )

    expect(acao.exportacao).toEqual({
      filtros: { inicio: '', fim: '', base: 'ATENDIMENTO', setor: null, turno: null, canal: null },
      respostas: 0,
      comTelefones: false,
      telefones: null,
    })
  })
})
