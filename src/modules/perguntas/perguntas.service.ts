import { autorDe } from '../../database/auditoria'
import { TIPOS_DE_COMENTARIO } from '../../shared/constants/tipos-de-comentario'
import { TIPO_COM_OPCOES, TIPO_ESCALA } from '../../shared/constants/tipos-de-pergunta'
import { AppError } from '../../shared/errors/app-error'
import {
  MENSAGEM_FORA_DO_SETOR,
  podeAcessarSetor,
  type UsuarioAutenticado,
} from '../../shared/security/acesso'
import { MENSAGEM_SETOR_NAO_ENCONTRADO } from '../setores/setores.schemas'
import { perguntasRepository, type SetorDasPerguntas } from './perguntas.repository'
import {
  MENSAGEM_CATEGORIA_INATIVA,
  MENSAGEM_ESCOLHA_UMA_CATEGORIA,
  MENSAGEM_LISTA_INCOMPLETA,
  MENSAGEM_LISTA_INCOMPLETA_DAS_GERAIS,
  MENSAGEM_PERGUNTA_NAO_ENCONTRADA,
  MENSAGEM_SO_TODOS_OS_SETORES,
  MENSAGEM_TIPO_TRAVADO,
  type ConteudoDaPergunta,
  type DadosDaPergunta,
  type Pergunta,
  type PerguntaNps,
  type SugestoesDoComentario,
} from './perguntas.schemas'

/**
 * O setor da rota existe; o `null` das perguntas gerais sempre existe. Para o Gestor, o `setorScope` já barrou o
 * setor que não é dele; aqui sobra o Super Admin.
 */
async function exigirSetor(setorId: SetorDasPerguntas): Promise<void> {
  if (setorId !== null && !(await perguntasRepository.setorExiste(setorId))) {
    throw AppError.naoEncontrado(MENSAGEM_SETOR_NAO_ENCONTRADO)
  }
}

/** O que vale para todos os setores (`null`) só muda por quem enxerga todos eles: 403 para os outros. */
function exigirTodosOsSetores(usuario: UsuarioAutenticado): void {
  if (!podeAcessarSetor(usuario, null)) throw AppError.semPermissao(MENSAGEM_SO_TODOS_OS_SETORES)
}

/**
 * A categoria existe e está ativa. Na edição, a categoria que a pergunta já tem continua valendo mesmo
 * desativada: a pessoa pode mudar o texto sem trocar a categoria.
 */
async function exigirCategoria(categoriaId: number, categoriaAtual?: number): Promise<void> {
  const categoria = await perguntasRepository.buscarCategoria(categoriaId)
  if (!categoria) {
    throw AppError.validacao([{ campo: 'categoriaId', mensagem: MENSAGEM_ESCOLHA_UMA_CATEGORIA }])
  }
  if (!categoria.ativa && categoriaId !== categoriaAtual) {
    throw AppError.validacao([{ campo: 'categoriaId', mensagem: MENSAGEM_CATEGORIA_INATIVA }])
  }
}

/**
 * A pergunta pelo ID, se a pessoa pode mudá-la: 404 se não existir, 403 se for de outro setor ou, para quem não
 * enxerga todos os setores, geral.
 */
async function buscarNoEscopo(usuario: UsuarioAutenticado, id: number): Promise<Pergunta> {
  const pergunta = await perguntasRepository.buscar(id)
  if (!pergunta) throw AppError.naoEncontrado(MENSAGEM_PERGUNTA_NAO_ENCONTRADA)
  if (pergunta.setorId === null) exigirTodosOsSetores(usuario)
  else if (!podeAcessarSetor(usuario, pergunta.setorId)) throw AppError.semPermissao(MENSAGEM_FORA_DO_SETOR)
  return pergunta
}

/**
 * O conteúdo validado no formato do contrato: fora da múltipla escolha, `opcoes` é `null`; fora da escala de 1 a
 * 5, `sugestoes` é a lista vazia. As sugestões que não vieram são as `atuais`: nenhuma na criação, as da pergunta
 * na edição, para quem ainda não manda o campo não apagá-las ao mudar o texto.
 */
function conteudoDe(
  { texto, categoriaId, tipo, opcoes, sugestoes }: DadosDaPergunta,
  atuais: readonly string[] = [],
): ConteudoDaPergunta {
  return {
    texto,
    categoriaId,
    tipo,
    opcoes: tipo === TIPO_COM_OPCOES ? (opcoes ?? []) : null,
    sugestoes: tipo === TIPO_ESCALA ? (sugestoes ?? [...atuais]) : [],
  }
}

function mesmaLista(a: readonly string[] | null, b: readonly string[] | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}

function mesmoConteudo(atual: ConteudoDaPergunta, novo: ConteudoDaPergunta): boolean {
  return (
    atual.texto === novo.texto &&
    atual.categoriaId === novo.categoriaId &&
    atual.tipo === novo.tipo &&
    mesmaLista(atual.opcoes, novo.opcoes) &&
    mesmaLista(atual.sugestoes, novo.sugestoes)
  )
}

function mesmasSugestoesDoComentario(atuais: SugestoesDoComentario, novas: SugestoesDoComentario): boolean {
  return TIPOS_DE_COMENTARIO.every((tipo) => mesmaLista(atuais[tipo], novas[tipo]))
}

/**
 * A lista tem cada pergunta do setor uma vez só, e nenhuma outra. Com o mesmo tamanho e todas as do setor
 * dentro, não sobra lugar para uma repetida nem para uma de fora.
 */
function temTodas(doSetor: readonly { id: number }[], ids: readonly number[]): boolean {
  const recebidos = new Set(ids)
  return ids.length === doSetor.length && doSetor.every(({ id }) => recebidos.has(id))
}

// Quem pode chamar cada função já passou pelo `authorize('perguntas:gerenciar')`. Nas rotas com `:setorId`, o
// `setorScope` barrou o setor de fora; nas rotas pelo ID da pergunta e nas gerais (o setor `null`), quem confere
// é o service. As gerais e as sugestões do comentário valem para todos os setores: o Gestor só as lê.
// Um pedido que não muda nada responde como os outros, mas não grava nem vai para a auditoria.

export const perguntasService = {
  /** As perguntas do setor, ou as gerais (`null`), ativas e inativas, na ordem. Setor inexistente dá 404. */
  async listar(setorId: SetorDasPerguntas): Promise<Pergunta[]> {
    await exigirSetor(setorId)
    return perguntasRepository.listar(setorId)
  },

  /** Cria a pergunta, ativa, no fim da ordem do setor, ou das gerais (`null`). */
  async criar(
    usuario: UsuarioAutenticado,
    setorId: SetorDasPerguntas,
    dados: DadosDaPergunta,
    ip: string | null,
  ): Promise<Pergunta> {
    if (setorId === null) exigirTodosOsSetores(usuario)
    await exigirSetor(setorId)
    await exigirCategoria(dados.categoriaId)
    return perguntasRepository.criar(setorId, conteudoDe(dados), autorDe(usuario, ip))
  },

  /**
   * Troca o texto, a categoria, o tipo, as opções e as sugestões; a ordem e a situação não mudam. Quem já
   * respondeu viu a pergunta com o tipo de agora, então, com respostas gravadas, o tipo não muda: 409.
   */
  async editar(
    usuario: UsuarioAutenticado,
    id: number,
    dados: DadosDaPergunta,
    ip: string | null,
  ): Promise<Pergunta> {
    const atual = await buscarNoEscopo(usuario, id)
    await exigirCategoria(dados.categoriaId, atual.categoriaId)
    if (atual.temRespostas && dados.tipo !== atual.tipo) throw AppError.conflito(MENSAGEM_TIPO_TRAVADO)

    const nova = conteudoDe(dados, atual.sugestoes)
    if (mesmoConteudo(atual, nova)) return atual
    return perguntasRepository.editar(atual, nova, autorDe(usuario, ip))
  },

  /**
   * Salva a nova ordem. A lista traz todas as perguntas do setor, ou todas as gerais (`null`), ativas e inativas,
   * cada uma uma vez: faltando alguma, sobrando ou repetindo, dá 400 em `ids`.
   */
  async ordenar(
    usuario: UsuarioAutenticado,
    setorId: SetorDasPerguntas,
    ids: number[],
    ip: string | null,
  ): Promise<void> {
    if (setorId === null) exigirTodosOsSetores(usuario)
    await exigirSetor(setorId)
    const atuais = await perguntasRepository.posicoes(setorId)
    if (!temTodas(atuais, ids)) {
      const mensagem = setorId === null ? MENSAGEM_LISTA_INCOMPLETA_DAS_GERAIS : MENSAGEM_LISTA_INCOMPLETA
      throw AppError.validacao([{ campo: 'ids', mensagem }])
    }
    if (atuais.every(({ id }, indice) => id === ids[indice])) return
    await perguntasRepository.ordenar(setorId, atuais, ids, autorDe(usuario, ip))
  },

  /** As sugestões do comentário, uma lista por tipo, as mesmas em todos os setores. */
  lerSugestoesDoComentario(): Promise<SugestoesDoComentario> {
    return perguntasRepository.sugestoesDoComentario()
  },

  /**
   * Substitui as sugestões do comentário pelas quatro listas do pedido, já conferidas pelo schema, e devolve as
   * gravadas. Valem para todos os setores, então só quem enxerga todos eles muda. A troca vai para a auditoria,
   * com o antes e o depois.
   */
  async trocarSugestoesDoComentario(
    usuario: UsuarioAutenticado,
    novas: SugestoesDoComentario,
    ip: string | null,
  ): Promise<SugestoesDoComentario> {
    exigirTodosOsSetores(usuario)
    const atuais = await perguntasRepository.sugestoesDoComentario()
    if (mesmasSugestoesDoComentario(atuais, novas)) return atuais
    await perguntasRepository.trocarSugestoesDoComentario(atuais, novas, autorDe(usuario, ip))
    return novas
  },

  /** A pergunta de 0 a 10, a mesma em todos os setores. */
  lerPerguntaNps(): Promise<PerguntaNps> {
    return perguntasRepository.perguntaNps()
  },

  /**
   * Troca o texto da pergunta de 0 a 10. Vale para todos os setores, então só quem enxerga todos eles muda. A troca
   * vai para a auditoria, com o antes e o depois.
   */
  async trocarPerguntaNps(
    usuario: UsuarioAutenticado,
    nova: PerguntaNps,
    ip: string | null,
  ): Promise<PerguntaNps> {
    exigirTodosOsSetores(usuario)
    const atual = await perguntasRepository.perguntaNps()
    if (atual.texto === nova.texto) return atual
    await perguntasRepository.trocarPerguntaNps(atual.texto, nova.texto, autorDe(usuario, ip))
    return nova
  },

  /** Ativa ou desativa. Nada é apagado: a pergunta inativa sai da pesquisa, e as respostas dela continuam. */
  async alterarStatus(
    usuario: UsuarioAutenticado,
    id: number,
    ativa: boolean,
    ip: string | null,
  ): Promise<void> {
    const pergunta = await buscarNoEscopo(usuario, id)
    if (pergunta.ativa === ativa) return
    await perguntasRepository.alterarStatus(pergunta, ativa, autorDe(usuario, ip))
  },
}
