import { ehErroDoPrisma } from '../../database/erros'
import type { Configuracoes } from '../../shared/constants/configuracoes'
import { TIPO_COM_OPCOES, TIPO_ESCALA } from '../../shared/constants/tipos-de-pergunta'
import { AppError, type DetalheErro } from '../../shared/errors/app-error'
import { classificarNota } from '../../shared/rules/classificar-nota'
import { porNome } from '../../shared/rules/ordem-alfabetica'
import { digitosDoTelefone, finalDoTelefone } from '../../shared/rules/telefone'
import { sugestoesDoComentarioGravadas } from '../perguntas/perguntas.schemas'
import { cifrar } from '../../shared/security/crypto'
import { gerarTokenOpaco, hashDoToken } from '../../shared/security/tokens'
import {
  pesquisaRepository,
  type AvaliacaoDoEnvioGeral,
  type Classificar,
  type Mudanca,
  type NovoComplemento,
  type NovoItem,
  type PerguntaDaPesquisa,
  type RespostaGravada,
  type RespostaGravadaComChave,
} from './pesquisa.repository'
import {
  MENSAGEM_JA_ENVIADA,
  MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO,
  MENSAGEM_PESQUISA_INDISPONIVEL,
  MENSAGEM_PRAZO_DA_AVALIACAO,
  MENSAGEM_PRAZO_DO_COMPLEMENTO,
  MENSAGEM_TURNO,
  MENSAGENS_DO_COMPLEMENTO,
  MENSAGENS_DO_ENVIO_GERAL,
  MENSAGENS_DOS_ITENS,
  RESPOSTAS_SIM_NAO,
  VALIDADE_DO_TOKEN_MS,
  type AvaliacaoGravada,
  type Complemento,
  type EnvioGeral,
  type EnvioResposta,
  type PerguntaPublica,
  type PesquisaGeral,
  type PesquisaPublica,
  type RespostaCriada,
  type RespostaCriadaDoSetor,
  type RespostaDaPergunta,
} from './pesquisa.schemas'

/** O setor do endereço, se existir e estiver ativo; senão, 404 com a mensagem que o paciente vê. */
async function setorAtivo(slug: string) {
  const setor = await pesquisaRepository.buscarSetor(slug)
  if (!setor?.ativo) throw AppError.naoEncontrado(MENSAGEM_PESQUISA_INDISPONIVEL)
  return setor
}

/** O fim do prazo do token, para uma gravação feita `agora`: 30 minutos depois dela. */
function prazoDoToken(agora = new Date()): Date {
  return new Date(agora.getTime() + VALIDADE_DO_TOKEN_MS)
}

/** Um token da avaliação novo: só o hash vai para o banco; o token sai uma vez, na resposta. */
function novoToken() {
  const token = gerarTokenOpaco()
  return { token, hash: hashDoToken(token), expiraEm: prazoDoToken() }
}

function criada(
  { id, classificacao, concluidaEm }: RespostaGravada,
  { token, expiraEm }: ReturnType<typeof novoToken>,
): RespostaCriada {
  return {
    id,
    classificacao,
    concluida: concluidaEm !== null,
    tokenComplemento: token,
    expiraEm: expiraEm.toISOString(),
  }
}

/** A conta da classificação com os limites das configurações, para as gravações que a refazem no banco. */
function classificador(configuracoes: Configuracoes): Classificar {
  return (nps, notas) => classificarNota(nps, notas, configuracoes)
}

/**
 * A pergunta como o paciente a vê: as opções só na múltipla escolha, e até qual nota perguntar o motivo, com as
 * sugestões dele, só na escala de 1 a 5.
 */
function perguntaPublica(
  { id, texto, tipo, opcoes, sugestoes }: PerguntaDaPesquisa,
  { escala_motivo_ate_nota: ateNota }: Configuracoes,
): PerguntaPublica {
  return {
    id,
    texto,
    tipo,
    opcoes: tipo === TIPO_COM_OPCOES ? opcoes : null,
    motivo: tipo === TIPO_ESCALA ? { ateNota, sugestoes } : null,
  }
}

type ItemEnviado = EnvioResposta['itens'][number]
type ItemGravado = NovoItem

/** As notas de 1 a 5 dos itens, que entram na classificação com o NPS. */
function notasDosItens(itens: ItemGravado[]): number[] {
  return itens.flatMap(({ valorNumero }) => (typeof valorNumero === 'number' ? [valorNumero] : []))
}

/** O valor do item para o tipo da pergunta, ou o problema dele: o campo e a mensagem. */
function valorDoItem(
  pergunta: PerguntaDaPesquisa,
  { valorNumero, valorTexto }: ItemEnviado,
  limiteDeTexto: number,
):
  | Pick<ItemGravado, 'valorNumero' | 'valorTexto'>
  | { campo: 'valorNumero' | 'valorTexto'; mensagem: string } {
  switch (pergunta.tipo) {
    case 'ESCALA_1_5':
      return Number.isInteger(valorNumero) && valorNumero! >= 1 && valorNumero! <= 5
        ? { valorNumero, valorTexto: null }
        : { campo: 'valorNumero', mensagem: MENSAGENS_DOS_ITENS.escala }
    case 'SIM_NAO':
      return RESPOSTAS_SIM_NAO.some((resposta) => resposta === valorTexto)
        ? { valorNumero: null, valorTexto }
        : { campo: 'valorTexto', mensagem: MENSAGENS_DOS_ITENS.simNao }
    case TIPO_COM_OPCOES:
      return valorTexto !== undefined && pergunta.opcoes.includes(valorTexto)
        ? { valorNumero: null, valorTexto }
        : { campo: 'valorTexto', mensagem: MENSAGENS_DOS_ITENS.opcao }
    case 'TEXTO': {
      const texto = valorTexto?.trim() ?? ''
      return texto !== '' && texto.length <= limiteDeTexto
        ? { valorNumero: null, valorTexto: texto }
        : { campo: 'valorTexto', mensagem: MENSAGENS_DOS_ITENS.texto(limiteDeTexto) }
    }
  }
}

/**
 * O motivo do item, sem os espaços das pontas, ou o problema dele. Só a nota de 1 a 5 até o
 * `escala_motivo_ate_nota` aceita motivo; o motivo que não veio fica nulo. O motivo não entra na classificação.
 */
function motivoDoItem(
  { tipo }: PerguntaDaPesquisa,
  { valorNumero }: Pick<ItemGravado, 'valorNumero'>,
  motivo: string | undefined,
  { escala_motivo_ate_nota: ateNota, texto_limite_caracteres: limite }: Configuracoes,
): { motivo: string | null } | { mensagem: string } {
  if (motivo === undefined) return { motivo: null }
  if (tipo !== TIPO_ESCALA || typeof valorNumero !== 'number' || valorNumero > ateNota) {
    return { mensagem: MENSAGENS_DOS_ITENS.motivoForaDaNota(ateNota) }
  }
  const texto = motivo.trim()
  if (texto === '') return { mensagem: MENSAGENS_DOS_ITENS.motivoVazio }
  if (texto.length > limite) return { mensagem: MENSAGENS_DOS_ITENS.motivoLongo(limite) }
  return { motivo: texto }
}

/**
 * Os itens a gravar, cada um com o texto, a categoria e o tipo da pergunta de agora, ou todos os problemas,
 * um por item, no caminho do corpo (`itens.0`, `itens.1.valorNumero`, `itens.1.motivo`).
 */
function conferirItens(itens: ItemEnviado[], perguntas: PerguntaDaPesquisa[], configuracoes: Configuracoes) {
  const limiteDeTexto = configuracoes.texto_limite_caracteres
  const ativas = new Map(perguntas.map((pergunta) => [pergunta.id, pergunta]))
  const vistas = new Set<number>()
  const gravaveis: ItemGravado[] = []
  const detalhes: DetalheErro[] = []

  for (const [indice, item] of itens.entries()) {
    const pergunta = ativas.get(item.perguntaId)
    const repetida = pergunta !== undefined && vistas.has(pergunta.id)
    if (!pergunta || repetida) {
      const mensagem = repetida ? MENSAGENS_DOS_ITENS.repetida : MENSAGENS_DOS_ITENS.foraDaPesquisa
      detalhes.push({ campo: `itens.${indice}`, mensagem })
      continue
    }
    vistas.add(pergunta.id)

    const valor = valorDoItem(pergunta, item, limiteDeTexto)
    if ('campo' in valor) {
      detalhes.push({ campo: `itens.${indice}.${valor.campo}`, mensagem: valor.mensagem })
      continue
    }
    const motivo = motivoDoItem(pergunta, valor, item.motivo, configuracoes)
    if ('mensagem' in motivo) {
      detalhes.push({ campo: `itens.${indice}.motivo`, mensagem: motivo.mensagem })
      continue
    }
    gravaveis.push({
      perguntaId: pergunta.id,
      categoriaId: pergunta.categoriaId,
      perguntaTexto: pergunta.texto,
      tipo: pergunta.tipo,
      ...valor,
      ...motivo,
    })
  }
  return { gravaveis, detalhes }
}

/**
 * Os itens de um envio para uma avaliação do setor, conferidos com as perguntas ativas dele; com um problema,
 * 400, com todos os problemas de uma vez.
 */
async function itensConferidos(setorId: number, itens: ItemEnviado[]) {
  const [perguntas, configuracoes] = await Promise.all([
    pesquisaRepository.perguntasAtivas(setorId),
    pesquisaRepository.lerConfiguracoes(),
  ])
  const { gravaveis, detalhes } = conferirItens(itens, perguntas, configuracoes)
  if (detalhes.length > 0) throw AppError.validacao(detalhes)
  return { gravaveis, configuracoes }
}

/**
 * A mesma chave chegou de novo: um toque duplo, um reenvio depois de uma queda de rede, ou o envio com tudo de
 * uma vez, que o front manda na nota quando uma gravação no meio falhou.
 *
 * - Na avaliação ainda sem a nota, o envio entra: as respostas dele trocam as da mesma pergunta e, com a nota,
 *   a avaliação é concluída e as respostas que não vieram saem, porque o envio com a nota é a avaliação inteira.
 * - Na avaliação concluída, nada muda: ela volta como foi gravada.
 *
 * Nos dois casos, com um token novo no lugar do anterior. Com a chave usada em outro setor, ou com o
 * complemento já feito, não há o que devolver: 409.
 */
async function reenviada(
  gravada: RespostaGravada,
  setorId: number,
  envio: Pick<EnvioResposta, 'chaveIdempotencia' | 'itens' | 'nps'>,
): Promise<RespostaCriada> {
  if (gravada.setorId !== setorId) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
  const token = novoToken()

  let atual = gravada
  if (gravada.concluidaEm === null) {
    const { gravaveis, configuracoes } = await itensConferidos(setorId, envio.itens)
    const completada = await pesquisaRepository.completar(
      {
        id: gravada.id,
        itens: gravaveis,
        nps: envio.nps ?? null,
        tokenComplementoHash: token.hash,
        tokenComplementoExpiraEm: token.expiraEm,
      },
      new Date(),
      classificador(configuracoes),
    )
    if (completada) return criada(completada, token)
    // Outro pedido concluiu a avaliação no meio do caminho: ela volta como foi concluída.
    atual = (await pesquisaRepository.buscarPorChave(envio.chaveIdempotencia)) ?? gravada
  }

  if (!(await pesquisaRepository.trocarToken(atual.id, token.hash, token.expiraEm))) {
    throw AppError.conflito(MENSAGEM_JA_ENVIADA)
  }
  return criada(atual, token)
}

/** A avaliação que o token abre, ainda sem a nota; sem token, ou com um que não vale, 401; concluída, 409. */
async function avaliacaoAberta(id: number, token: string | undefined) {
  if (!token) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DA_AVALIACAO)
  const hash = hashDoToken(token)
  const agora = new Date()
  const avaliacao = await pesquisaRepository.buscarPeloToken(id, hash, agora)
  if (!avaliacao) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DA_AVALIACAO)
  if (avaliacao.concluidaEm !== null) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
  return { avaliacao, hash, agora }
}

/**
 * Grava a mudança pelo token e devolve a avaliação com a classificação refeita e o novo prazo do token. Se a
 * gravação não aconteceu, o token venceu (401) ou outro pedido concluiu a avaliação no meio do caminho (409).
 */
async function gravarPeloToken(
  id: number,
  hash: string,
  agora: Date,
  mudanca: Mudanca,
  configuracoes: Configuracoes,
): Promise<AvaliacaoGravada> {
  const expiraEm = prazoDoToken(agora)
  const gravada = await pesquisaRepository.mudar(
    id,
    hash,
    agora,
    expiraEm,
    mudanca,
    classificador(configuracoes),
  )
  if (!gravada) {
    const atual = await pesquisaRepository.buscarPeloToken(id, hash, new Date())
    if (atual?.concluidaEm) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
    throw AppError.naoAutenticado(MENSAGEM_PRAZO_DA_AVALIACAO)
  }
  return {
    id: gravada.id,
    classificacao: gravada.classificacao,
    concluida: gravada.concluidaEm !== null,
    expiraEm: expiraEm.toISOString(),
  }
}

/** Um setor do envio geral, já conferido: o que veio no pedido e o ID do setor ativo daquele endereço. */
type SetorEnviado = EnvioGeral['setores'][number] & { setorId: number }

/**
 * Os setores do envio geral, na ordem do pedido. O endereço que não existe, ou de um setor desativado depois que
 * a pessoa abriu a pesquisa, dá 400 no setor da posição (`setores.1.slug`), com todos os problemas de uma vez.
 */
async function setoresDoEnvio(enviados: EnvioGeral['setores']): Promise<SetorEnviado[]> {
  const encontrados = await pesquisaRepository.buscarSetores(enviados.map(({ slug }) => slug))
  const porSlug = new Map(encontrados.map((setor) => [setor.slug, setor]))
  const setores: SetorEnviado[] = []
  const detalhes: DetalheErro[] = []
  for (const [indice, enviado] of enviados.entries()) {
    const setor = porSlug.get(enviado.slug)
    if (setor?.ativo) setores.push({ ...enviado, setorId: setor.id })
    else
      detalhes.push({ campo: `setores.${indice}.slug`, mensagem: MENSAGENS_DO_ENVIO_GERAL.setorIndisponivel })
  }
  if (detalhes.length > 0) throw AppError.validacao(detalhes)
  return setores
}

/**
 * O envio geral chegou de novo, com todas as avaliações já concluídas (toque duplo ou reenvio depois de uma
 * queda de rede): elas voltam como foram gravadas, com tokens novos, trocados juntos. Uma avaliação já
 * complementada dá 409, sem trocar nada.
 */
async function reenviadasGerais(
  gravadas: Map<string, RespostaGravadaComChave>,
  setores: SetorEnviado[],
): Promise<RespostaCriadaDoSetor[]> {
  const trocas = setores.map(({ slug, chaveIdempotencia }) => {
    const gravada = gravadas.get(chaveIdempotencia)
    if (!gravada) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
    return { slug, gravada, token: novoToken() }
  })
  const trocou = await pesquisaRepository.trocarTokens(
    trocas.map(({ gravada, token }) => ({
      id: gravada.id,
      tokenComplementoHash: token.hash,
      tokenComplementoExpiraEm: token.expiraEm,
    })),
  )
  if (!trocou) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
  return trocas.map(({ slug, gravada, token }) => ({ slug, ...criada(gravada, token) }))
}

/** Os tempos do totem, como a pesquisa do setor e a geral os mostram. */
function temposDoTotem(configuracoes: Configuracoes): PesquisaPublica['totem'] {
  return {
    reinicioSegundos: configuracoes.totem_reinicio_segundos,
    inatividadeSegundos: configuracoes.totem_inatividade_segundos,
  }
}

export const pesquisaService = {
  /**
   * A pesquisa do setor: perguntas ativas na ordem, com as sugestões do motivo, as sugestões do comentário,
   * turnos, texto do NPS e tempos do totem.
   */
  async abrir(slug: string): Promise<PesquisaPublica> {
    const setor = await setorAtivo(slug)
    const [perguntas, turnos, configuracoes, sugestoesDoComentario] = await Promise.all([
      pesquisaRepository.perguntasAtivas(setor.id),
      pesquisaRepository.turnos(),
      pesquisaRepository.lerConfiguracoes(),
      pesquisaRepository.sugestoesDoComentario(),
    ])
    return {
      setor: {
        nome: setor.nome,
        slug: setor.slug,
        sugestoesDoComentario: sugestoesDoComentarioGravadas(sugestoesDoComentario),
      },
      perguntas: perguntas.map((pergunta) => perguntaPublica(pergunta, configuracoes)),
      turnos,
      npsTexto: configuracoes.nps_texto,
      textoLimiteCaracteres: configuracoes.texto_limite_caracteres,
      totem: temposDoTotem(configuracoes),
    }
  },

  /**
   * A pesquisa geral (`/avaliar`, e `/totem` no aparelho do hospital): os setores ativos em ordem alfabética,
   * cada um com as perguntas ativas na ordem e as sugestões do comentário, e os turnos, o texto do NPS e os
   * tempos do totem, para a pessoa escolher os setores por onde passou.
   */
  async abrirGeral(): Promise<PesquisaGeral> {
    const [setores, turnos, configuracoes, gravadas] = await Promise.all([
      pesquisaRepository.setoresAtivosComPerguntas(),
      pesquisaRepository.turnos(),
      pesquisaRepository.lerConfiguracoes(),
      pesquisaRepository.sugestoesDoComentario(),
    ])
    const sugestoesDoComentario = sugestoesDoComentarioGravadas(gravadas)
    return {
      setores: setores.sort(porNome).map(({ nome, slug, descricao, perguntas }) => ({
        nome,
        slug,
        descricao,
        perguntas: perguntas.map((pergunta) => perguntaPublica(pergunta, configuracoes)),
        sugestoesDoComentario,
      })),
      turnos,
      npsTexto: configuracoes.nps_texto,
      textoLimiteCaracteres: configuracoes.texto_limite_caracteres,
      totem: temposDoTotem(configuracoes),
    }
  },

  /**
   * Cria a avaliação na primeira resposta, ou de uma vez, com a nota de 0 a 10: classificada pelo que tem, com
   * os itens e o hash de um token da avaliação, que vale 30 minutos depois da última gravação. Sem a nota, ela
   * fica aberta; com a nota, nasce concluída. A chave de idempotência é conferida antes de tudo: o reenvio
   * segue o `reenviada`. Dois envios simultâneos com a mesma chave caem no único do banco, e o segundo também
   * segue o `reenviada`.
   */
  async enviar(slug: string, envio: EnvioResposta): Promise<RespostaCriada> {
    const setor = await setorAtivo(slug)
    const jaGravada = await pesquisaRepository.buscarPorChave(envio.chaveIdempotencia)
    if (jaGravada) return reenviada(jaGravada, setor.id, envio)

    const [perguntas, turnoExiste, configuracoes] = await Promise.all([
      pesquisaRepository.perguntasAtivas(setor.id),
      pesquisaRepository.turnoExiste(envio.turnoId),
      pesquisaRepository.lerConfiguracoes(),
    ])
    const { gravaveis, detalhes } = conferirItens(envio.itens, perguntas, configuracoes)
    if (!turnoExiste) detalhes.unshift({ campo: 'turnoId', mensagem: MENSAGEM_TURNO })
    if (detalhes.length > 0) throw AppError.validacao(detalhes)

    const token = novoToken()
    const agora = new Date()
    const nps = envio.nps ?? null
    try {
      const gravada = await pesquisaRepository.criar({
        setorId: setor.id,
        canal: envio.canal,
        dataAtendimento: new Date(`${envio.dataAtendimento}T00:00:00Z`),
        turnoId: envio.turnoId,
        nps,
        classificacao: classificarNota(nps, notasDosItens(gravaveis), configuracoes),
        enviadoEm: agora,
        concluidaEm: nps === null ? null : agora,
        chaveIdempotencia: envio.chaveIdempotencia,
        tokenComplementoHash: token.hash,
        tokenComplementoExpiraEm: token.expiraEm,
        itens: gravaveis,
      })
      return criada(gravada, token)
    } catch (erro) {
      if (!ehErroDoPrisma(erro, 'valorRepetido')) throw erro
      const gravadaAoMesmoTempo = await pesquisaRepository.buscarPorChave(envio.chaveIdempotencia)
      if (!gravadaAoMesmoTempo) throw erro
      return reenviada(gravadaAoMesmoTempo, setor.id, envio)
    }
  },

  /**
   * A nota de 0 a 10 da pesquisa geral, que vale para todos os setores escolhidos: conclui a avaliação de cada
   * setor que já nasceu, na primeira resposta dele (achada pela chave daquela criação), e cria a dos setores sem
   * resposta, todas com a mesma nota; cada uma com os itens do próprio setor, a classificação pelas notas dele e
   * um token. As chaves são conferidas antes dos itens, como no envio de um setor, e tudo entra numa transação
   * só.
   *
   * O reenvio com todas as avaliações já concluídas as devolve como foram gravadas, com tokens novos. Uma chave
   * de outro setor, ou só parte das avaliações concluída, dá 409. Se outro pedido gravar ou concluir uma delas
   * ao mesmo tempo, o envio é refeito uma vez, com o que ficou gravado.
   */
  async enviarGeral(envio: EnvioGeral, tentativa = 1): Promise<RespostaCriadaDoSetor[]> {
    const setores = await setoresDoEnvio(envio.setores)
    const chaves = setores.map(({ chaveIdempotencia }) => chaveIdempotencia)
    const gravadas = new Map(
      (await pesquisaRepository.buscarPorChaves(chaves)).map((gravada) => [
        gravada.chaveIdempotencia,
        gravada,
      ]),
    )
    const deOutroSetor = setores.some(
      ({ setorId, chaveIdempotencia }) => (gravadas.get(chaveIdempotencia)?.setorId ?? setorId) !== setorId,
    )
    if (deOutroSetor) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
    const concluidas = [...gravadas.values()].filter(({ concluidaEm }) => concluidaEm !== null).length
    if (concluidas === setores.length) return reenviadasGerais(gravadas, setores)
    if (concluidas > 0) throw AppError.conflito(MENSAGEM_JA_ENVIADA)

    const [perguntasPorSetor, turnoExiste, configuracoes] = await Promise.all([
      pesquisaRepository.perguntasAtivasDosSetores(setores.map(({ setorId }) => setorId)),
      pesquisaRepository.turnoExiste(envio.turnoId),
      pesquisaRepository.lerConfiguracoes(),
    ])
    const detalhes: DetalheErro[] = turnoExiste ? [] : [{ campo: 'turnoId', mensagem: MENSAGEM_TURNO }]
    const avaliacoes = setores.map(({ slug, setorId, chaveIdempotencia, itens }, indice) => {
      const conferidos = conferirItens(itens, perguntasPorSetor.get(setorId) ?? [], configuracoes)
      for (const { campo, mensagem } of conferidos.detalhes) {
        detalhes.push({ campo: `setores.${indice}.${campo}`, mensagem })
      }
      return { slug, setorId, chaveIdempotencia, itens: conferidos.gravaveis, token: novoToken() }
    })
    if (detalhes.length > 0) throw AppError.validacao(detalhes)

    const dataAtendimento = new Date(`${envio.dataAtendimento}T00:00:00Z`)
    const agora = new Date()
    const operacoes = avaliacoes.map(
      ({ setorId, chaveIdempotencia, itens, token }): AvaliacaoDoEnvioGeral => {
        const tokenDaAvaliacao = {
          tokenComplementoHash: token.hash,
          tokenComplementoExpiraEm: token.expiraEm,
        }
        const aberta = gravadas.get(chaveIdempotencia)
        if (aberta) return { concluir: { id: aberta.id, itens, nps: envio.nps, ...tokenDaAvaliacao } }
        return {
          criar: {
            setorId,
            canal: envio.canal,
            dataAtendimento,
            turnoId: envio.turnoId,
            nps: envio.nps,
            classificacao: classificarNota(envio.nps, notasDosItens(itens), configuracoes),
            enviadoEm: agora,
            concluidaEm: agora,
            chaveIdempotencia,
            ...tokenDaAvaliacao,
            itens,
          },
        }
      },
    )

    try {
      const concluidasAgora = await pesquisaRepository.concluirGeral(
        operacoes,
        agora,
        classificador(configuracoes),
      )
      if (concluidasAgora) {
        return concluidasAgora.map((gravada, indice) => ({
          slug: avaliacoes[indice]!.slug,
          ...criada(gravada, avaliacoes[indice]!.token),
        }))
      }
    } catch (erro) {
      if (!ehErroDoPrisma(erro, 'valorRepetido')) throw erro
    }
    // Outro pedido gravou ou concluiu uma das avaliações ao mesmo tempo: o envio é refeito com o que ficou.
    if (tentativa > 1) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
    return pesquisaService.enviarGeral(envio, tentativa + 1)
  },

  /**
   * Grava, pelo token, a resposta de uma pergunta ativa do setor da avaliação, ou a troca pela nova, com as
   * regras de valor do envio. A avaliação concluída não muda mais (409), como no fluxo de antes, em que as
   * respostas iam junto com a nota. Devolve a classificação refeita e o novo prazo do token.
   */
  async gravarResposta(
    id: number,
    perguntaId: number,
    token: string | undefined,
    resposta: RespostaDaPergunta,
  ): Promise<AvaliacaoGravada> {
    const { avaliacao, hash, agora } = await avaliacaoAberta(id, token)
    const [perguntas, configuracoes] = await Promise.all([
      pesquisaRepository.perguntasAtivas(avaliacao.setorId),
      pesquisaRepository.lerConfiguracoes(),
    ])
    const { gravaveis, detalhes } = conferirItens([{ ...resposta, perguntaId }], perguntas, configuracoes)
    const [item] = gravaveis
    if (!item) {
      // O problema do item, no campo do pedido: a pergunta (`itens.0`) vem do endereço; o valor, do corpo.
      throw AppError.validacao(
        detalhes.map(({ campo, mensagem }) => ({
          campo: campo === 'itens.0' ? 'perguntaId' : campo.replace(/^itens\.0\./, ''),
          mensagem,
        })),
      )
    }
    return gravarPeloToken(id, hash, agora, { tipo: 'item', item }, configuracoes)
  },

  /**
   * Apaga, pelo token, a resposta de uma pergunta, quando a pessoa volta e pula. Sem resposta para apagar, nada
   * muda. Como na gravação, a avaliação concluída dá 409.
   */
  async apagarResposta(id: number, perguntaId: number, token: string | undefined): Promise<AvaliacaoGravada> {
    const { hash, agora } = await avaliacaoAberta(id, token)
    const configuracoes = await pesquisaRepository.lerConfiguracoes()
    return gravarPeloToken(id, hash, agora, { tipo: 'apagar', perguntaId }, configuracoes)
  },

  /**
   * Grava, pelo token, a nota de 0 a 10, que conclui a avaliação: depois dela, as respostas não mudam mais, e o
   * token vale para o complemento. A mesma nota de novo devolve a avaliação como está; uma nota diferente, 409.
   */
  async concluir(id: number, token: string | undefined, nps: number): Promise<AvaliacaoGravada> {
    if (!token) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DA_AVALIACAO)
    const hash = hashDoToken(token)
    const agora = new Date()
    const avaliacao = await pesquisaRepository.buscarPeloToken(id, hash, agora)
    if (!avaliacao) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DA_AVALIACAO)

    if (avaliacao.concluidaEm !== null) {
      if (avaliacao.nps !== nps) throw AppError.conflito(MENSAGEM_JA_ENVIADA)
      return {
        id,
        classificacao: avaliacao.classificacao,
        concluida: true,
        expiraEm: (avaliacao.tokenComplementoExpiraEm ?? prazoDoToken(agora)).toISOString(),
      }
    }

    const configuracoes = await pesquisaRepository.lerConfiguracoes()
    try {
      return await gravarPeloToken(id, hash, agora, { tipo: 'nota', nps }, configuracoes)
    } catch (erro) {
      // Outro pedido concluiu a avaliação no meio do caminho: com a mesma nota, ela volta como está.
      if (!(erro instanceof AppError) || erro.status !== 409) throw erro
      return pesquisaService.concluir(id, token, nps)
    }
  },

  /**
   * Anexa o comentário, o pedido de retorno ou os dois à avaliação concluída, com o token da avaliação, uma vez
   * só e dentro do prazo. O tamanho do comentário é conferido antes de usar o token: um texto longo demais dá
   * 400, e a pessoa pode corrigir e mandar de novo. O telefone vai cifrado, só com os dígitos, e com os 4
   * últimos em claro; o pedido de retorno nasce `NOVO`. Sem token, ou com um que não vale mais, 401; antes da
   * nota de 0 a 10, 409.
   */
  async complementar(id: number, token: string | undefined, complemento: Complemento): Promise<void> {
    if (!token) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DO_COMPLEMENTO)

    const { comentario, contato } = complemento
    if (comentario) {
      const { texto_limite_caracteres: limite } = await pesquisaRepository.lerConfiguracoes()
      if (comentario.texto.length > limite) {
        throw AppError.validacao([
          { campo: 'comentario.texto', mensagem: MENSAGENS_DO_COMPLEMENTO.textoLongo(limite) },
        ])
      }
    }

    const agora = new Date()
    const hash = hashDoToken(token)
    const avaliacao = await pesquisaRepository.buscarPeloToken(id, hash, agora)
    if (!avaliacao) throw AppError.naoAutenticado(MENSAGEM_PRAZO_DO_COMPLEMENTO)
    if (avaliacao.concluidaEm === null) throw AppError.conflito(MENSAGEM_NOTA_ANTES_DO_COMPLEMENTO)

    const gravar: NovoComplemento = { comentario }
    if (contato) {
      const digitos = digitosDoTelefone(contato.telefone)
      gravar.contato = {
        telefoneCifrado: cifrar(digitos),
        telefoneFinal: finalDoTelefone(digitos),
        consentimentoEm: agora,
      }
    }

    if (!(await pesquisaRepository.complementar(id, hash, agora, gravar))) {
      throw AppError.naoAutenticado(MENSAGEM_PRAZO_DO_COMPLEMENTO)
    }
  },
}
