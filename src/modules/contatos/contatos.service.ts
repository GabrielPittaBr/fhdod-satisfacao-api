import { autorDe } from '../../database/auditoria'
import { AppError } from '../../shared/errors/app-error'
import type { Meta } from '../../shared/http/pagination'
import { mascararTelefone } from '../../shared/rules/telefone'
import {
  MENSAGEM_FORA_DO_SETOR,
  podeAcessarSetor,
  type UsuarioAutenticado,
} from '../../shared/security/acesso'
import { decifrar } from '../../shared/security/crypto'
import {
  contatosRepository,
  type LigacoesDoPedido,
  type PedidoDoBanco,
  type SituacaoDoPedido,
} from './contatos.repository'
import {
  MENSAGEM_PEDIDO_NAO_ENCONTRADO,
  MENSAGENS_DO_ATENDIMENTO,
  MENSAGENS_DO_DESFECHO,
  type DevolucaoDoRetorno,
  type FiltrosDosContatos,
  type NovaLigacao,
  type NovoEncerramento,
  type PedidoRetorno,
  type PedidoRetornoDetalhe,
  type TelefoneRevelado,
} from './contatos.schemas'

/** Quantas vezes uma ação lê o pedido e tenta mudá-lo, se alguém o mudar entre a leitura e a gravação. */
const TENTATIVAS = 3

/** O pedido no formato do contrato, com o telefone mascarado. */
function montarPedido({
  setorId: _setorId,
  comentarioTipo,
  comentarioTexto,
  telefoneFinal,
  consentimentoEm,
  responsavelId,
  responsavelNome,
  assumidoEm,
  ultimaLigacaoResultado,
  ultimaLigacaoEm,
  desfecho,
  mensagem,
  resolvidoEm,
  ...pedido
}: PedidoDoBanco): PedidoRetorno {
  const responsavel =
    responsavelId !== null && responsavelNome !== null ? { id: responsavelId, nome: responsavelNome } : null
  return {
    ...pedido,
    comentario:
      comentarioTipo !== null && comentarioTexto !== null
        ? { tipo: comentarioTipo, texto: comentarioTexto }
        : null,
    telefoneMascarado: mascararTelefone(telefoneFinal),
    consentimentoEm: consentimentoEm.toISOString(),
    responsavel,
    assumidoEm: assumidoEm?.toISOString() ?? null,
    ultimaLigacao:
      ultimaLigacaoResultado !== null && ultimaLigacaoEm !== null
        ? { resultado: ultimaLigacaoResultado, em: ultimaLigacaoEm.toISOString() }
        : null,
    // Só o responsável encerra: no pedido encerrado, o responsável é quem encerrou.
    encerramento:
      desfecho !== null && mensagem !== null && resolvidoEm !== null && responsavel !== null
        ? { desfecho, mensagem, em: resolvidoEm.toISOString(), por: responsavel }
        : null,
  }
}

/** O pedido precisa existir (404) e ser de um setor que a pessoa enxerga (403). */
function exigirAcesso<T extends { setorId: number }>(
  usuario: UsuarioAutenticado,
  pedido: T | null | undefined,
): T {
  if (!pedido) throw AppError.naoEncontrado(MENSAGEM_PEDIDO_NAO_ENCONTRADO)
  if (!podeAcessarSetor(usuario, pedido.setorId)) throw AppError.semPermissao(MENSAGEM_FORA_DO_SETOR)
  return pedido
}

/** O pedido precisa estar com alguém: 409 no encerrado e no da fila, com a mensagem da ação. */
function exigirEmAtendimento({ status, responsavel }: SituacaoDoPedido, naFila: string) {
  if (status === 'RESOLVIDO') throw AppError.conflito(MENSAGENS_DO_ATENDIMENTO.encerrado)
  if (!responsavel) throw AppError.conflito(naFila)
  return responsavel
}

/** O pedido precisa estar com quem pede: também 409 no que está com outra pessoa. */
function exigirResponsavel(usuario: UsuarioAutenticado, situacao: SituacaoDoPedido, naFila: string): void {
  const responsavel = exigirEmAtendimento(situacao, naFila)
  if (responsavel.id !== usuario.id) {
    throw AppError.conflito(MENSAGENS_DO_ATENDIMENTO.comOutraPessoa(responsavel.nome))
  }
}

function ehSuperAdmin({ perfil }: UsuarioAutenticado): boolean {
  return perfil === 'SUPER_ADMIN'
}

/** Conversar com a pessoa exige uma ligação atendida; os outros desfechos, pelo menos uma tentativa. */
function exigirLigacoesDoDesfecho(
  desfecho: NovoEncerramento['desfecho'],
  { total, atendidas }: LigacoesDoPedido,
): void {
  const falta =
    desfecho === 'CONTATO_FEITO' && atendidas === 0
      ? MENSAGENS_DO_DESFECHO.semContatoFeito
      : total === 0
        ? MENSAGENS_DO_DESFECHO.semLigacao
        : null
  if (falta) throw AppError.validacao([{ campo: 'desfecho', mensagem: falta }])
}

/**
 * Lê o pedido e faz a ação, que confere a situação (e lança o 409) e grava. A gravação só vale se o pedido ainda
 * está como foi lido; se alguém o mudou no meio do caminho, ela devolve `null`, e a nova leitura dá a resposta
 * certa, como o nome de quem assumiu primeiro.
 */
async function agir(
  usuario: UsuarioAutenticado,
  id: number,
  acao: (situacao: SituacaoDoPedido) => Promise<PedidoDoBanco | null | undefined>,
): Promise<PedidoRetorno> {
  for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa++) {
    const situacao = exigirAcesso(usuario, await contatosRepository.buscarSituacao(id))
    const pedido = await acao(situacao)
    if (pedido) return montarPedido(pedido)
  }
  throw AppError.conflito(MENSAGENS_DO_ATENDIMENTO.mudou)
}

/**
 * Os pedidos de retorno e o atendimento deles. Quem chama já passou pelo `authorize` (`contatos:ver` para ler e
 * `contatos:gerenciar` para agir: o Super Admin e a Ouvidoria, que enxergam todos os setores). O escopo vale mesmo
 * assim, na consulta da lista e em cada pedido pelo ID: se outro perfil ganhar a permissão, ele continua preso aos
 * seus setores.
 *
 * O ciclo: o pedido da fila (`NOVO` ou `PENDENTE`) é assumido e fica `EM_ATENDIMENTO`; só o responsável registra
 * ligações e encerra (`RESOLVIDO`); ele ou o Super Admin o devolve para a fila. Cada passo grava o pedido, a linha
 * do histórico e a da auditoria numa transação só, e a auditoria fica sem os textos.
 */
export const contatosService = {
  /** Os pedidos dos filtros, do mais recente para o mais antigo, com o telefone mascarado. */
  async listar(
    usuario: UsuarioAutenticado,
    { pagina, porPagina, status, meus, ...filtros }: FiltrosDosContatos,
  ): Promise<{ pedidos: PedidoRetorno[]; meta: Meta }> {
    const { pedidos, total } = await contatosRepository.listar(
      filtros,
      { status, comResponsavelId: meus ? usuario.id : undefined },
      { pagina, porPagina },
      usuario.setorIds,
    )
    return { pedidos: pedidos.map(montarPedido), meta: { pagina, porPagina, total } }
  },

  /** Um pedido com o histórico: 404 se ele não existir, 403 se for de um setor que a pessoa não enxerga. */
  async buscar(usuario: UsuarioAutenticado, id: number): Promise<PedidoRetornoDetalhe> {
    const pedido = exigirAcesso(usuario, await contatosRepository.buscar(id))
    const historico = await contatosRepository.historico(id)
    return {
      ...montarPedido(pedido),
      historico: historico.map(({ criadoEm, ...passo }) => ({ ...passo, em: criadoEm.toISOString() })),
    }
  },

  /** O pedido da fila fica com quem o assume. O que já é da pessoa volta como está, sem gravar nada. */
  assumir(usuario: UsuarioAutenticado, id: number, ip: string | null): Promise<PedidoRetorno> {
    return agir(usuario, id, (situacao) => {
      const { status, responsavel } = situacao
      if (status === 'RESOLVIDO') throw AppError.conflito(MENSAGENS_DO_ATENDIMENTO.encerrado)
      if (responsavel?.id === usuario.id) return contatosRepository.buscar(id)
      if (responsavel) throw AppError.conflito(MENSAGENS_DO_ATENDIMENTO.jaAssumido(responsavel.nome))

      const agora = new Date()
      return contatosRepository.assumir(situacao, autorDe(usuario, ip), agora, {
        evento: 'ASSUMIU',
        acao: 'assumiu_pedido_de_retorno',
        statusNovo: 'EM_ATENDIMENTO',
        pedido: { responsavelId: usuario.id, assumidoEm: agora },
      })
    })
  },

  /** Uma tentativa de ligação, só do responsável. O pedido continua em atendimento. */
  registrarLigacao(
    usuario: UsuarioAutenticado,
    id: number,
    { resultado, observacao }: NovaLigacao,
    ip: string | null,
  ): Promise<PedidoRetorno> {
    return agir(usuario, id, (situacao) => {
      exigirResponsavel(usuario, situacao, MENSAGENS_DO_ATENDIMENTO.assumaParaLigar)
      return contatosRepository.avancar(situacao, autorDe(usuario, ip), new Date(), () => ({
        evento: 'LIGACAO',
        acao: 'registrou_ligacao',
        statusNovo: 'EM_ATENDIMENTO',
        resultado,
        observacao,
      }))
    })
  },

  /**
   * O pedido volta para a fila, sem responsável: `PENDENTE` se já teve ligação, `NOVO` se não teve. O Super Admin
   * devolve também o de outra pessoa, quando ela sai de férias ou deixa o hospital.
   */
  devolver(
    usuario: UsuarioAutenticado,
    id: number,
    { observacao }: DevolucaoDoRetorno,
    ip: string | null,
  ): Promise<PedidoRetorno> {
    return agir(usuario, id, (situacao) => {
      if (ehSuperAdmin(usuario)) exigirEmAtendimento(situacao, MENSAGENS_DO_ATENDIMENTO.jaNaFila)
      else exigirResponsavel(usuario, situacao, MENSAGENS_DO_ATENDIMENTO.jaNaFila)

      return contatosRepository.avancar(situacao, autorDe(usuario, ip), new Date(), ({ total }) => ({
        evento: 'DEVOLVEU',
        acao: 'devolveu_pedido_de_retorno',
        statusNovo: total > 0 ? 'PENDENTE' : 'NOVO',
        pedido: { responsavelId: null, assumidoEm: null },
        observacao,
      }))
    })
  },

  /**
   * O fim do pedido, só pelo responsável, com o desfecho e a mensagem: 400 em `desfecho` se as ligações registradas
   * não o sustentam. A mensagem vai também na linha do histórico, que fica completo sozinho.
   */
  encerrar(
    usuario: UsuarioAutenticado,
    id: number,
    { desfecho, mensagem }: NovoEncerramento,
    ip: string | null,
  ): Promise<PedidoRetorno> {
    return agir(usuario, id, (situacao) => {
      exigirResponsavel(usuario, situacao, MENSAGENS_DO_ATENDIMENTO.assumaParaEncerrar)
      const agora = new Date()
      return contatosRepository.avancar(situacao, autorDe(usuario, ip), agora, (ligacoes) => {
        exigirLigacoesDoDesfecho(desfecho, ligacoes)
        return {
          evento: 'ENCERROU',
          acao: 'encerrou_pedido_de_retorno',
          statusNovo: 'RESOLVIDO',
          pedido: { desfecho, observacoes: mensagem, resolvidoEm: agora },
          observacao: mensagem,
          desfecho,
        }
      })
    })
  },

  /**
   * O número completo de um pedido: 404 se ele não existir, 403 se for de um setor que a pessoa não enxerga e 409
   * se ele não estiver com ela, porque quem vê o número é quem vai ligar; só o Super Admin vê o de qualquer pedido.
   * Cada revelação vai para a auditoria, com quem viu e quando, antes de o número sair; se a linha não for gravada,
   * o número não sai.
   */
  async revelarTelefone(
    usuario: UsuarioAutenticado,
    id: number,
    ip: string | null,
  ): Promise<TelefoneRevelado> {
    const pedido = exigirAcesso(usuario, await contatosRepository.buscarTelefone(id))
    if (!ehSuperAdmin(usuario)) {
      exigirResponsavel(usuario, pedido, MENSAGENS_DO_ATENDIMENTO.assumaParaVerOTelefone)
    }

    const telefone = decifrar(pedido.telefoneCifrado)
    await contatosRepository.registrarRevelacao(pedido, autorDe(usuario, ip))
    return { telefone }
  },
}
