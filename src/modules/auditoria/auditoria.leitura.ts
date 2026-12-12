import type { AcaoDaAuditoria } from '../../shared/constants/acoes-da-auditoria'
import type { Perfil } from '../../shared/constants/perfis'
import type { BaseData } from '../../shared/http/filtros-do-painel'
import type { Canal } from '../../shared/http/canal'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import type { LinhaGravada } from './auditoria.repository'
import type {
  AcaoRegistrada,
  Alvo,
  CampoDaMudanca,
  ExportacaoAuditada,
  Mudanca,
  TipoDoAlvo,
  ValorDaMudanca,
} from './auditoria.schemas'

// Como cada ação guarda o que fez em `dados` (ver "Auditoria", no AGENTS.md), e como isso vira a linha do registro:
// o alvo, as mudanças e, nas exportações, os filtros. As funções daqui não leem o banco: primeiro dizem quais IDs
// precisam de nome (`referenciasDasLinhas`), o service busca os nomes, e depois montam cada linha (`montarAcao`).
// Uma linha antiga com um formato inesperado não quebra a consulta: o que não se lê fica de fora.

/** Os registros que têm nome, além das pessoas: o que um campo ou o alvo pode citar pelo ID. */
type Cadastro = 'setores' | 'categorias' | 'perguntas' | 'turnos' | 'telas'

/** Os IDs que as linhas citam, por tipo de registro, para o service buscar os nomes de uma vez. */
export type Referencias = Record<Cadastro | 'usuarios', Set<number>>

/** Os nomes de hoje de cada registro citado. */
export interface Nomes extends Record<Cadastro, Map<number, string>> {
  usuarios: Map<number, { nome: string; perfil: Perfil }>
}

// ---------- Leitura do JSON, sem confiar no formato ----------

type Objeto = Record<string, unknown>

function objeto(valor: unknown): Objeto {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor) ? (valor as Objeto) : {}
}

function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isInteger(valor) ? valor : null
}

function numeros(valor: unknown): number[] {
  return Array.isArray(valor) ? valor.filter((item): item is number => numero(item) !== null) : []
}

function texto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null
}

function booleano(valor: unknown): boolean | null {
  return typeof valor === 'boolean' ? valor : null
}

/** Um valor gravado como ele é: texto, número, sim ou não, uma lista de textos ou nada. */
function valorSimples(valor: unknown): ValorDaMudanca {
  if (typeof valor === 'string' || typeof valor === 'number' || typeof valor === 'boolean') return valor
  if (Array.isArray(valor)) return valor.filter((item): item is string => typeof item === 'string')
  return null
}

function mesmoValor(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

// ---------- Os campos e o que cada ação guarda ----------

/** Um campo de `dados`. Com `cadastro`, o valor é o ID (ou a lista de IDs) de um registro, que vira o nome. */
interface Campo {
  campo: CampoDaMudanca
  chave: string
  cadastro?: Cadastro
  /** Numa lista de IDs, põe os nomes em ordem alfabética; sem isto, a ordem é a gravada (a das perguntas). */
  emOrdemAlfabetica?: boolean
}

const campo = (nome: CampoDaMudanca, extra: Partial<Campo> = {}): Campo => ({
  campo: nome,
  chave: nome,
  ...extra,
})

const DA_PERGUNTA = [
  campo('texto'),
  campo('categoria', { chave: 'categoriaId', cadastro: 'categorias' }),
  campo('tipo'),
  campo('opcoes'),
  campo('sugestoes'),
]
/** As quatro listas das sugestões do comentário, gravadas pelo tipo do comentário. */
const DAS_SUGESTOES_DO_COMENTARIO = [
  campo('sugestoesDeElogio', { chave: 'ELOGIO' }),
  campo('sugestoesDeReclamacao', { chave: 'RECLAMACAO' }),
  campo('sugestoesDeSugestao', { chave: 'SUGESTAO' }),
  campo('sugestoesDeOutro', { chave: 'OUTRO' }),
]
const DO_USUARIO_CRIADO = [campo('nome'), campo('email'), campo('perfil')]
const DO_SETOR = [campo('nome'), campo('slug'), campo('descricao')]
const DA_CATEGORIA = [campo('nome'), campo('ativa')]
const DO_TURNO = [campo('nome'), campo('horaInicio'), campo('horaFim')]
const DA_TELA = [campo('nome')]
/** As configurações que mudam pelo painel, gravadas pela chave da tabela; todas são números. */
const DAS_CONFIGURACOES = [
  campo('totemReinicioSegundos', { chave: 'totem_reinicio_segundos' }),
  campo('totemInatividadeSegundos', { chave: 'totem_inatividade_segundos' }),
  campo('npsLimiteBaixa', { chave: 'nps_limite_baixa' }),
  campo('npsLimiteBaixissima', { chave: 'nps_limite_baixissima' }),
  campo('escalaLimiteBaixa', { chave: 'escala_limite_baixa' }),
  campo('escalaLimiteBaixissima', { chave: 'escala_limite_baixissima' }),
  campo('escalaMotivoAteNota', { chave: 'escala_motivo_ate_nota' }),
  campo('textoLimiteCaracteres', { chave: 'texto_limite_caracteres' }),
]

/** Como ler as mudanças de cada ação. */
type Leitura =
  /**
   * Nada mudou num registro: o login, as senhas, o convite, o código de uma tela de TV, a revelação do
   * telefone. A exclusão de uma tela de TV também:
   * o que a tela era fica em `dados`, e o nome dela, no alvo. O atendimento de um pedido de retorno guarda em
   * `dados` os status e o resultado ou o desfecho, sem os textos; quem pode ver o pedido os lê no histórico dele. Nas escalas, a importação e a confirmação guardam
   * em `dados` o arquivo, o tipo, a data de início e as contagens, e os setores ficam nos setores da ação; as
   * mudanças nos turnos e nos setores que a confirmação aplica têm as linhas delas.
   */
  | { tipo: 'nada' }
  /** `dados` traz o que foi criado, campo a campo; o que ficou vazio (`null` ou a lista vazia) não entra. */
  | { tipo: 'criacao'; campos: Campo[] }
  /** `dados.antes` e `dados.depois` trazem os campos editáveis; só os que mudaram entram. */
  | { tipo: 'edicao'; campos: Campo[] }
  /** `dados.antes` e `dados.depois` são o valor de um campo só. */
  | { tipo: 'troca'; campo: Campo }
  /** `dados[chave]` é a situação nova; a de antes é a outra. */
  | { tipo: 'situacao'; campo: 'ativa' | 'ativo' }
  /** `dados` traz os filtros do arquivo e se ele levou telefones. */
  | { tipo: 'exportacao' }

const NADA: Leitura = { tipo: 'nada' }
const EXPORTACAO: Leitura = { tipo: 'exportacao' }

const LEITURAS: Record<AcaoDaAuditoria, Leitura> = {
  login: NADA,
  troca_de_senha: NADA,
  aceite_de_convite: NADA,
  criacao_de_pergunta: { tipo: 'criacao', campos: DA_PERGUNTA },
  edicao_de_pergunta: { tipo: 'edicao', campos: DA_PERGUNTA },
  reordenacao_de_perguntas: { tipo: 'troca', campo: campo('ordem', { cadastro: 'perguntas' }) },
  alteracao_de_status_de_pergunta: { tipo: 'situacao', campo: 'ativa' },
  edicao_de_sugestoes_do_comentario: { tipo: 'edicao', campos: DAS_SUGESTOES_DO_COMENTARIO },
  edicao_da_pergunta_nps: { tipo: 'troca', campo: campo('texto') },
  exportacao_de_resumo: EXPORTACAO,
  exportacao_de_resumo_em_pdf: EXPORTACAO,
  exportacao_de_respostas: EXPORTACAO,
  revelacao_de_telefone: NADA,
  assumiu_pedido_de_retorno: NADA,
  registrou_ligacao: NADA,
  devolveu_pedido_de_retorno: NADA,
  encerrou_pedido_de_retorno: NADA,
  criacao_de_usuario: { tipo: 'criacao', campos: DO_USUARIO_CRIADO },
  alteracao_de_nome_do_usuario: { tipo: 'troca', campo: campo('nome') },
  alteracao_de_perfil: { tipo: 'troca', campo: campo('perfil') },
  alteracao_de_status_de_usuario: { tipo: 'situacao', campo: 'ativo' },
  redefinicao_de_senha: NADA,
  geracao_de_convite: NADA,
  alteracao_de_setores_do_usuario: {
    tipo: 'troca',
    campo: campo('setores', { cadastro: 'setores', emOrdemAlfabetica: true }),
  },
  criacao_de_setor: { tipo: 'criacao', campos: DO_SETOR },
  edicao_de_setor: { tipo: 'edicao', campos: DO_SETOR },
  alteracao_de_status_de_setor: { tipo: 'situacao', campo: 'ativo' },
  criacao_de_categoria: { tipo: 'criacao', campos: DA_CATEGORIA },
  edicao_de_categoria: { tipo: 'edicao', campos: DA_CATEGORIA },
  criacao_de_turno: { tipo: 'criacao', campos: DO_TURNO },
  edicao_de_turno: { tipo: 'edicao', campos: DO_TURNO },
  criacao_de_tela_de_tv: { tipo: 'criacao', campos: DA_TELA },
  alteracao_de_status_de_tela_de_tv: { tipo: 'situacao', campo: 'ativa' },
  exclusao_de_tela_de_tv: NADA,
  geracao_de_codigo_de_tela_de_tv: NADA,
  edicao_de_configuracoes: { tipo: 'edicao', campos: DAS_CONFIGURACOES },
  importacao_de_escala: NADA,
  confirmacao_de_escala: NADA,
}

function leituraDa(acao: string): Leitura {
  return (LEITURAS as Record<string, Leitura | undefined>)[acao] ?? NADA
}

/** O tipo do alvo pela tabela da linha. */
const ALVO_DA_ENTIDADE: Record<string, Exclude<TipoDoAlvo, 'resposta'> | undefined> = {
  usuarios: 'usuario',
  perguntas: 'pergunta',
  setores: 'setor',
  categorias: 'categoria',
  turnos: 'turno',
  tv_telas: 'tela_de_tv',
}

/** De onde vem o nome de cada tipo de alvo; a resposta não tem nome. */
const CADASTRO_DO_ALVO: Record<TipoDoAlvo, Cadastro | 'usuarios' | null> = {
  usuario: 'usuarios',
  pergunta: 'perguntas',
  setor: 'setores',
  categoria: 'categorias',
  turno: 'turnos',
  tela_de_tv: 'telas',
  resposta: null,
}

/**
 * Sobre o que a ação foi, ainda sem o nome. A nova ordem das perguntas mexe em várias: o alvo é o setor delas. A
 * revelação do telefone e o atendimento ficam na tabela dos pedidos de retorno, mas o alvo é a resposta do pedido,
 * que o painel abre.
 */
function alvoDaLinha({
  acao,
  entidade,
  entidadeId,
  dados,
}: LinhaGravada): { tipo: TipoDoAlvo; id: number } | null {
  const doDado = (tipo: TipoDoAlvo, chave: string) => {
    const id = numero(objeto(dados)[chave])
    return id === null ? null : { tipo, id }
  }
  if (acao === 'reordenacao_de_perguntas') return doDado('setor', 'setorId')
  if (entidade === 'contatos_retorno') return doDado('resposta', 'respostaId')

  const tipo = ALVO_DA_ENTIDADE[entidade]
  const id = entidadeId !== null && /^[1-9]\d*$/.test(entidadeId) ? Number(entidadeId) : null
  return tipo && id !== null ? { tipo, id } : null
}

// ---------- Referências: os IDs que precisam de nome ----------

export function referenciasVazias(): Referencias {
  return {
    usuarios: new Set(),
    setores: new Set(),
    categorias: new Set(),
    perguntas: new Set(),
    turnos: new Set(),
    telas: new Set(),
  }
}

function citar(referencias: Referencias, { cadastro }: Campo, valor: unknown): void {
  if (!cadastro) return
  const ids = Array.isArray(valor) ? numeros(valor) : [numero(valor)]
  for (const id of ids) if (id !== null) referencias[cadastro].add(id)
}

/** Os IDs que as linhas citam: os autores, os alvos, os setores e os registros que aparecem em `dados`. */
export function referenciasDasLinhas(linhas: readonly LinhaGravada[]): Referencias {
  const referencias = referenciasVazias()
  for (const linha of linhas) {
    if (linha.usuarioId !== null) referencias.usuarios.add(linha.usuarioId)
    for (const setorId of linha.setoresDaAcao) referencias.setores.add(setorId)

    const alvo = alvoDaLinha(linha)
    const cadastroDoAlvo = alvo && CADASTRO_DO_ALVO[alvo.tipo]
    if (alvo && cadastroDoAlvo) referencias[cadastroDoAlvo].add(alvo.id)

    const dados = objeto(linha.dados)
    const leitura = leituraDa(linha.acao)
    if (leitura.tipo === 'criacao') {
      for (const campoLido of leitura.campos) citar(referencias, campoLido, dados[campoLido.chave])
    } else if (leitura.tipo === 'edicao') {
      for (const campoLido of leitura.campos) {
        citar(referencias, campoLido, objeto(dados.antes)[campoLido.chave])
        citar(referencias, campoLido, objeto(dados.depois)[campoLido.chave])
      }
    } else if (leitura.tipo === 'troca') {
      citar(referencias, leitura.campo, dados.antes)
      citar(referencias, leitura.campo, dados.depois)
    } else if (leitura.tipo === 'exportacao') {
      const filtros = objeto(dados.filtros)
      const setorId = numero(filtros.setorId)
      const turnoId = numero(filtros.turnoId)
      if (setorId !== null) referencias.setores.add(setorId)
      if (turnoId !== null) referencias.turnos.add(turnoId)
    }
  }
  return referencias
}

// ---------- Montagem da linha do registro ----------

/** O valor de um campo, com os IDs trocados pelos nomes de hoje. */
function valorDoCampo({ cadastro, emOrdemAlfabetica }: Campo, valor: unknown, nomes: Nomes): ValorDaMudanca {
  if (!cadastro) return valorSimples(valor)
  const mapa = nomes[cadastro]
  if (Array.isArray(valor)) {
    const nomeados = numeros(valor).flatMap((id) => {
      const nome = mapa.get(id)
      return nome === undefined ? [] : [{ id, nome }]
    })
    if (emOrdemAlfabetica) nomeados.sort(porNome)
    return nomeados.map(({ nome }) => nome)
  }
  const id = numero(valor)
  return id === null ? null : (mapa.get(id) ?? null)
}

function mudancasDa(leitura: Leitura, dados: Objeto, nomes: Nomes): Mudanca[] {
  switch (leitura.tipo) {
    case 'criacao':
      return leitura.campos.flatMap((campoLido) => {
        const depois = valorDoCampo(campoLido, dados[campoLido.chave], nomes)
        const vazio = depois === null || (Array.isArray(depois) && depois.length === 0)
        return vazio ? [] : [{ campo: campoLido.campo, antes: null, depois }]
      })
    case 'edicao': {
      const antes = objeto(dados.antes)
      const depois = objeto(dados.depois)
      return leitura.campos.flatMap((campoLido) => {
        const { chave } = campoLido
        if (!(chave in antes) || !(chave in depois) || mesmoValor(antes[chave], depois[chave])) return []
        return [
          {
            campo: campoLido.campo,
            antes: valorDoCampo(campoLido, antes[chave], nomes),
            depois: valorDoCampo(campoLido, depois[chave], nomes),
          },
        ]
      })
    }
    case 'troca':
      if (!('antes' in dados) || !('depois' in dados)) return []
      return [
        {
          campo: leitura.campo.campo,
          antes: valorDoCampo(leitura.campo, dados.antes, nomes),
          depois: valorDoCampo(leitura.campo, dados.depois, nomes),
        },
      ]
    case 'situacao': {
      const situacao = booleano(dados[leitura.campo])
      return situacao === null ? [] : [{ campo: leitura.campo, antes: !situacao, depois: situacao }]
    }
    case 'nada':
    case 'exportacao':
      return []
  }
}

function nomeado(id: number | null, mapa: Map<number, string>): { id: number; nome: string } | null {
  if (id === null) return null
  const nome = mapa.get(id)
  return nome === undefined ? null : { id, nome }
}

/** Os filtros de um arquivo exportado, com os nomes, e se ele levou telefones. */
function exportacaoDa(dados: Objeto, nomes: Nomes): ExportacaoAuditada {
  const filtros = objeto(dados.filtros)
  return {
    filtros: {
      inicio: texto(filtros.inicio) ?? '',
      fim: texto(filtros.fim) ?? '',
      base: (texto(filtros.base) ?? 'ATENDIMENTO') as BaseData,
      setor: nomeado(numero(filtros.setorId), nomes.setores),
      turno: nomeado(numero(filtros.turnoId), nomes.turnos),
      canal: texto(filtros.canal) as Canal | null,
    },
    respostas: numero(dados.respostas) ?? 0,
    comTelefones: booleano(dados.comTelefones) ?? false,
    telefones: numero(dados.telefones),
  }
}

function alvoComNome(linha: LinhaGravada, nomes: Nomes): Alvo | null {
  const alvo = alvoDaLinha(linha)
  if (!alvo) return null
  const cadastro = CADASTRO_DO_ALVO[alvo.tipo]
  const nome =
    cadastro === null
      ? null
      : cadastro === 'usuarios'
        ? (nomes.usuarios.get(alvo.id)?.nome ?? null)
        : (nomes[cadastro].get(alvo.id) ?? null)
  return { ...alvo, nome }
}

/**
 * A linha do registro, com os nomes de hoje no lugar dos IDs. O `ip` só vai para quem pode vê-lo: para os outros,
 * o campo não existe.
 */
export function montarAcao(linha: LinhaGravada, nomes: Nomes, { comIp }: { comIp: boolean }): AcaoRegistrada {
  const dados = objeto(linha.dados)
  const leitura = leituraDa(linha.acao)
  const autor = linha.usuarioId === null ? undefined : nomes.usuarios.get(linha.usuarioId)
  const setores = linha.setoresDaAcao.flatMap((id) => nomeado(id, nomes.setores) ?? []).sort(porNome)

  return {
    id: linha.id,
    criadoEm: linha.criadoEm.toISOString(),
    acao: linha.acao as AcaoDaAuditoria,
    autor: autor && linha.usuarioId !== null ? { id: linha.usuarioId, ...autor } : null,
    alvo: alvoComNome(linha, nomes),
    setores,
    mudancas: mudancasDa(leitura, dados, nomes),
    exportacao: leitura.tipo === 'exportacao' ? exportacaoDa(dados, nomes) : null,
    ...(comIp && { ip: linha.ip }),
  }
}
