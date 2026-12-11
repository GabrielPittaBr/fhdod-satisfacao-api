import { autorDe } from '../../database/auditoria'
import { limitesParaGravar } from '../../database/limites-da-avaliacao'
import type { ChaveComFaixa, Configuracoes } from '../../shared/constants/configuracoes'
import { AppError, type DetalheErro } from '../../shared/errors/app-error'
import type { UsuarioAutenticado } from '../../shared/security/acesso'
import { configuracoesRepository, type ValoresNovos } from './configuracoes.repository'
import {
  CHAVES_DAS_NOTAS,
  CHAVES_DO_TOTEM,
  CHAVES_DOS_TEXTOS,
  MENSAGENS_DA_ORDEM,
  paraOPainel,
  type ConfiguracoesDoPainel,
  type LimitesDeNotaDoPainel,
  type MudancaDasConfiguracoes,
} from './configuracoes.schemas'

// Quem chama já passou pelo `authorize`: `configuracoes:gerenciar`, só do Super Admin, para ler e mudar tudo, e
// `dashboard:ver`, dos quatro perfis, para os limites de nota. O `usuario` é quem está logado, o autor da linha da
// auditoria.

/** Uma seção do pedido, com as chaves da tabela no lugar dos nomes do contrato. */
function valoresDaSecao(
  chaves: Record<string, ChaveComFaixa>,
  secao: Record<string, number | undefined> = {},
) {
  return Object.fromEntries(
    Object.entries(chaves).map(([campo, chave]) => [chave, secao[campo]]),
  ) as ValoresNovos
}

/** Cada par de limites em que a baixíssima tem de ficar abaixo da baixa. */
const PARES_DE_LIMITES = [
  { baixa: 'npsLimiteBaixa', baixissima: 'npsLimiteBaixissima' },
  { baixa: 'escalaLimiteBaixa', baixissima: 'escalaLimiteBaixissima' },
] as const

/**
 * Confere a ordem dos limites com as configurações como vão ficar, porque o pedido pode trazer só um do par. O 400
 * vai no campo que veio; com os dois, na baixíssima. O par que o pedido não toca não é conferido.
 */
function conferirOrdemDosLimites(notas: MudancaDasConfiguracoes['notas'], comoFicam: Configuracoes) {
  if (!notas) return
  const detalhes = PARES_DE_LIMITES.flatMap(({ baixa, baixissima }): DetalheErro[] => {
    const limiteDaBaixa = comoFicam[CHAVES_DAS_NOTAS[baixa]]
    const limiteDaBaixissima = comoFicam[CHAVES_DAS_NOTAS[baixissima]]
    if (limiteDaBaixissima < limiteDaBaixa) return []
    if (notas[baixissima] !== undefined) {
      return [{ campo: `notas.${baixissima}`, mensagem: MENSAGENS_DA_ORDEM.baixissima(limiteDaBaixa) }]
    }
    if (notas[baixa] !== undefined) {
      return [{ campo: `notas.${baixa}`, mensagem: MENSAGENS_DA_ORDEM.baixa(limiteDaBaixissima) }]
    }
    return []
  })
  if (detalhes.length > 0) throw AppError.validacao(detalhes)
}

export const configuracoesService = {
  /** As configurações que mudam pelo painel. */
  async ler(): Promise<ConfiguracoesDoPainel> {
    return paraOPainel(await configuracoesRepository.ler())
  },

  /** Só os quatro limites de nota, para a Ajuda do painel explicar a todos os perfis o que é nota baixa. */
  async limitesDeNota(): Promise<LimitesDeNotaDoPainel> {
    return limitesParaGravar(await configuracoesRepository.ler())
  },

  /**
   * Muda só o que veio no pedido, já dentro da faixa, e devolve tudo como ficou. Vale na próxima abertura da
   * pesquisa, que lê as configurações a cada vez, e os limites de nota, nas avaliações que nascerem: as que já
   * existem ficam com os delas. Um pedido que não muda nada responde igual, sem gravar.
   */
  async mudar(
    usuario: UsuarioAutenticado,
    { totem, notas, textos }: MudancaDasConfiguracoes,
    ip: string | null,
  ): Promise<ConfiguracoesDoPainel> {
    const novos = {
      ...valoresDaSecao(CHAVES_DO_TOTEM, totem),
      ...valoresDaSecao(CHAVES_DAS_NOTAS, notas),
      ...valoresDaSecao(CHAVES_DOS_TEXTOS, textos),
    }
    const gravadas = await configuracoesRepository.mudar(novos, autorDe(usuario, ip), (comoFicam) =>
      conferirOrdemDosLimites(notas, comoFicam),
    )
    return paraOPainel(gravadas)
  },
}
