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
   *
   * O `conferir` recebe as configurações como vão ficar e lança o erro se elas não servem juntas. Ele roda na mesma
   * transação da gravação, com a tabela travada para as outras mudanças: duas ao mesmo tempo esperam uma pela outra,
   * e a segunda é conferida com o que a primeira gravou. A trava é da tabela, e não das linhas, porque a chave que
   * ninguém mudou pode nem ter linha. Ela não para quem só lê, como a pesquisa.
   */
  mudar(
    novos: ValoresNovos,
    autor: Autor,
    conferir: (comoFicam: Configuracoes) => void,
  ): Promise<Configuracoes> {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE configuracoes IN SHARE ROW EXCLUSIVE MODE`
      const atuais = await lerConfiguracoes(tx)
      const antes: ValoresNovos = {}
      const depois: ValoresNovos = {}
      for (const chave of CHAVES_COM_FAIXA) {
        const valor = novos[chave]
        if (valor === undefined || valor === atuais[chave]) continue
        antes[chave] = atuais[chave]
        depois[chave] = valor
      }
      const mudaram = Object.entries(depois)
      if (mudaram.length === 0) return atuais
      const comoFicam = { ...atuais, ...depois }
      conferir(comoFicam)

      for (const [chave, valor] of mudaram) {
        const gravacao = { valor, atualizadoPorId: autor.usuarioId }
        await tx.configuracao.upsert({ where: { chave }, create: { chave, ...gravacao }, update: gravacao })
      }
      await tx.auditoria.create({
        data: linhaDeAuditoria(autor, {
          acao: 'edicao_de_configuracoes',
          entidade: ENTIDADE,
          entidadeId: null,
          setores: [],
          dados: { antes: { ...antes }, depois: { ...depois } },
        }),
      })
      return comoFicam
    })
  },
}
