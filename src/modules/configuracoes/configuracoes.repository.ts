import { linhaDeAuditoria, type Autor } from '../../database/auditoria'
import { lerConfiguracoes } from '../../database/configuracoes'
import { prisma } from '../../database/prisma'
import {
  CHAVES_COM_FAIXA,
  type ChaveComFaixa,
  type Configuracoes,
} from '../../shared/constants/configuracoes'

// Uma linha da auditoria por pedido, com todas as configurações que ele mudou: nenhum registro é o alvo, e nenhum
// setor, porque valem para o hospital inteiro.
const ENTIDADE = 'configuracoes'

/** Os valores novos, pela chave da tabela. Uma chave que falta fica como está. */
export type ValoresNovos = Partial<Pick<Configuracoes, ChaveComFaixa>>

export const configuracoesRepository = {
  /** Todas as configurações, com o padrão no lugar do que falta no banco. */
  ler(): Promise<Configuracoes> {
    return lerConfiguracoes()
  },

  /**
   * Grava os valores diferentes dos que valem agora, com quem mudou, e registra na auditoria o antes e o depois só
   * deles. Sem nenhum diferente, não grava nada. Devolve todas as configurações, como ficaram.
   */
  mudar(novos: ValoresNovos, autor: Autor): Promise<Configuracoes> {
    return prisma.$transaction(async (tx) => {
      const atuais = await lerConfiguracoes(tx)
      const antes: ValoresNovos = {}
      const depois: ValoresNovos = {}
      for (const chave of CHAVES_COM_FAIXA) {
        const valor = novos[chave]
        if (valor === undefined || valor === atuais[chave]) continue
        antes[chave] = atuais[chave]
        depois[chave] = valor
        const gravacao = { valor, atualizadoPorId: autor.usuarioId }
        await tx.configuracao.upsert({ where: { chave }, create: { chave, ...gravacao }, update: gravacao })
      }
      if (Object.keys(depois).length === 0) return atuais

      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_configuracoes',
          entidade: ENTIDADE,
          entidadeId: null,
          setores: [],
          dados: { antes: { ...antes }, depois: { ...depois } },
        }),
      })
      return { ...atuais, ...depois }
    })
  },
}
