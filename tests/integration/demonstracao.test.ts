import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import request from 'supertest'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { ErroDoSeed, semearBase } from '../../prisma/seeds/base'
import { gerarAtendimentos } from '../../prisma/seeds/demonstracao/atendimentos'
import { SUGESTOES_DO_COMENTARIO_DE_DEMONSTRACAO } from '../../prisma/seeds/demonstracao/dados'
import { semearDemonstracao, type OpcoesDaDemonstracao } from '../../prisma/seeds/demonstracao/semear'
import { createApp } from '../../src/app'
import { limitesDaAvaliacao } from '../../src/database/limites-da-avaliacao'
import { prisma } from '../../src/database/prisma'
import {
  criarPergunta as criacaoDaPergunta,
  sugestoesDoComentarioGravadas,
  trocarSugestoesDoComentario,
} from '../../src/modules/perguntas/perguntas.schemas'
import {
  CHAVE_DAS_SUGESTOES_DO_COMENTARIO,
  CHAVES_COM_FAIXA,
  CONFIGURACOES_PADRAO,
} from '../../src/shared/constants/configuracoes'
import { hojeEmBrasilia, somarDias } from '../../src/shared/rules/calendario'
import { classificarNota } from '../../src/shared/rules/classificar-nota'
import { telefoneValido } from '../../src/shared/rules/telefone'
import { decifrar } from '../../src/shared/security/crypto'
import { gerarConvite } from '../../src/shared/security/convite'
import { senhaConfere } from '../../src/shared/security/password'
import { hashDoToken } from '../../src/shared/security/tokens'
import { criarPergunta } from '../factories/perguntas'
import { criarResposta } from '../factories/respostas'
import { criarSetor } from '../factories/setores'
import { criarTelaTv } from '../factories/telas-tv'
import { criarUsuario } from '../factories/usuarios'
import { limparBanco } from '../helpers/banco'
import { bearer, cookie, entrar } from '../helpers/sessao'

const app = createApp()

/** Terça, 24/11/2026, meio-dia em Brasília: o instante em que o comando "roda" nos testes. */
const AGORA = new Date('2026-11-24T15:00:00.000Z')
const HOJE = '2026-11-24'
/** 120 dias antes de `HOJE`. */
const PRIMEIRO_DIA = '2026-07-27'

const ADMIN_DO_SEED = { email: 'admin@hospital.test', senha: 'senha-do-admin-2026' }

// O que o ticket pede, escrito aqui de novo para o teste não conferir o código com ele mesmo: os setores do mock
// do front, com o número de perguntas (todas e as ativas), e as contas, uma por perfil.
const SETORES = [
  { nome: 'Pronto Atendimento', slug: 'pronto-atendimento', ativo: true, perguntas: 6, ativas: 6 },
  { nome: 'Internação', slug: 'internacao', ativo: true, perguntas: 10, ativas: 9 },
  { nome: 'Raio-X', slug: 'raio-x', ativo: true, perguntas: 5, ativas: 5 },
  { nome: 'Laboratório', slug: 'laboratorio', ativo: true, perguntas: 4, ativas: 4 },
  { nome: 'Ambulatório', slug: 'ambulatorio', ativo: true, perguntas: 6, ativas: 6 },
  { nome: 'Maternidade', slug: 'maternidade', ativo: false, perguntas: 4, ativas: 4 },
]
const CONTAS = [
  {
    email: 'admin@fhdod.example',
    senha: 'admin-demo-2026',
    perfil: 'SUPER_ADMIN',
    setores: [],
    trocarSenha: false,
  },
  {
    email: 'marta@fhdod.example',
    senha: 'gestor-demo-2026',
    perfil: 'GESTOR',
    setores: ['internacao', 'pronto-atendimento'],
    trocarSenha: false,
  },
  {
    email: 'renata@fhdod.example',
    senha: 'ouvidoria-demo-2026',
    perfil: 'OUVIDORIA',
    setores: [],
    trocarSenha: false,
  },
  {
    email: 'diego@fhdod.example',
    senha: 'leitura-demo-2026',
    perfil: 'VISUALIZADOR',
    setores: ['raio-x'],
    trocarSenha: false,
  },
  {
    email: 'luana@fhdod.example',
    senha: 'provisoria-2026',
    perfil: 'GESTOR',
    setores: ['laboratorio'],
    trocarSenha: true,
  },
] as const
const TOKEN_DA_TV = 'demo-recepcao-fhdod'
const TOKEN_DA_TV_DESATIVADA = 'demo-corredor-desativada'

/** O limite do aviso de pesquisa longa do painel: acima de 8 perguntas ativas. */
const LIMITE_DO_AVISO = 8

afterAll(async () => {
  await prisma.$disconnect()
})

/** Um banco recém-instalado, com o seed base, e os dados de demonstração. */
async function instalar(opcoes: OpcoesDaDemonstracao = {}) {
  await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })
  return semearDemonstracao(prisma, { agora: AGORA, ...opcoes })
}

/** As avaliações com tudo o que foi gravado, na ordem do envio. */
function lerAvaliacoes() {
  return prisma.resposta.findMany({
    orderBy: [{ enviadoEm: 'asc' }, { id: 'asc' }],
    include: {
      setor: { select: { slug: true } },
      itens: { orderBy: { id: 'asc' }, include: { pergunta: true } },
      comentario: true,
      contato: {
        include: {
          responsavel: { select: { email: true } },
          historico: { orderBy: { id: 'asc' }, include: { usuario: { select: { email: true } } } },
        },
      },
    },
  })
}

type Avaliacao = Awaited<ReturnType<typeof lerAvaliacoes>>[number]

/** O que uma avaliação diz, sem os IDs, a chave de envio e o telefone cifrado, que mudam a cada gravação. */
function conteudo({
  setor,
  canal,
  dataAtendimento,
  turnoId,
  nps,
  classificacao,
  enviadoEm,
  itens,
  comentario,
  contato,
}: Avaliacao) {
  return {
    setor: setor.slug,
    canal,
    dataAtendimento: dataAtendimento.toISOString().slice(0, 10),
    turnoId,
    nps,
    classificacao,
    enviadoEm: enviadoEm.toISOString(),
    itens: itens.map(({ perguntaTexto, valorNumero, valorTexto }) => [
      perguntaTexto,
      valorNumero,
      valorTexto,
    ]),
    comentario: comentario && [comentario.tipo, comentario.texto],
    telefone: contato && decifrar(contato.telefoneCifrado),
    atendimento: contato && {
      status: contato.status,
      responsavel: contato.responsavel?.email,
      encerramento: [contato.desfecho, contato.observacoes, contato.resolvidoEm],
      passos: contato.historico.map(({ evento, resultado, observacao, usuario, criadoEm }) => [
        evento,
        resultado,
        observacao,
        usuario.email,
        criadoEm,
      ]),
    },
  }
}

const contar = <T extends string>(valores: readonly T[]) =>
  valores.reduce<Partial<Record<T, number>>>(
    (contagem, valor) => ({ ...contagem, [valor]: (contagem[valor] ?? 0) + 1 }),
    {},
  )

describe('dados de demonstração: o que é gravado', () => {
  let avaliacoes: Avaliacao[]

  beforeAll(async () => {
    await limparBanco()
    await instalar()
    avaliacoes = await lerAvaliacoes()
  })

  it('os seis setores do mock, com a Maternidade desativada, e as perguntas na ordem da jornada', async () => {
    const setores = await prisma.setor.findMany({
      orderBy: { id: 'asc' },
      include: { perguntas: { orderBy: { ordem: 'asc' }, include: { categoria: true } } },
    })

    expect(
      setores.map(({ nome, slug, ativo, perguntas }) => ({
        nome,
        slug,
        ativo,
        perguntas: perguntas.length,
        ativas: perguntas.filter(({ ativa }) => ativa).length,
      })),
    ).toEqual(SETORES)
    for (const { perguntas } of setores) {
      expect(perguntas.map(({ ordem }) => ordem)).toEqual(perguntas.map((_, indice) => indice + 1))
    }

    const [pronto, internacao] = setores
    expect(pronto!.perguntas.map(({ categoria }) => categoria.nome)).toEqual([
      'Recepção',
      'Triagem',
      'Tempo de Espera',
      'Enfermagem',
      'Médico',
      'Médico',
    ])
    expect(internacao!.perguntas.filter(({ ativa }) => ativa).length).toBeGreaterThan(LIMITE_DO_AVISO)
    expect(internacao!.perguntas.map(({ tipo }) => tipo)).toEqual(
      expect.arrayContaining(['ESCALA_1_5', 'SIM_NAO', 'MULTIPLA_ESCOLHA', 'TEXTO']),
    )
    expect(internacao!.perguntas.find(({ tipo }) => tipo === 'MULTIPLA_ESCOLHA')).toMatchObject({
      texto: 'Como estava o barulho à noite?',
      opcoes: ['Silencioso', 'Um pouco de barulho', 'Muito barulho'],
    })
    expect(internacao!.perguntas.at(-1)).toMatchObject({ texto: 'O que você achou da comida?', ativa: false })
    for (const { tipo, opcoes } of setores.flatMap(({ perguntas }) => perguntas)) {
      if (tipo !== 'MULTIPLA_ESCOLHA') expect(opcoes).toEqual([])
    }
  })

  it('sugestões em algumas perguntas de 1 a 5 e no comentário de todos os setores, dentro das regras da API', async () => {
    const setores = await prisma.setor.findMany({ orderBy: { id: 'asc' }, include: { perguntas: true } })
    const perguntas = setores.flatMap(({ perguntas: doSetor }) => doSetor)

    const comSugestoes = perguntas.filter(({ sugestoes }) => sugestoes.length > 0)
    expect(comSugestoes.length).toBeGreaterThan(2)
    // Cada pergunta passaria pela criação do painel: as sugestões só na escala, até 5, curtas e sem repetir.
    for (const { texto, categoriaId, tipo, opcoes, sugestoes } of perguntas) {
      const corpo = { texto, categoriaId, tipo, opcoes, sugestoes }
      expect(criacaoDaPergunta.body.safeParse(corpo).error?.issues, texto).toBeUndefined()
    }

    const { valor } = await prisma.configuracao.findUniqueOrThrow({
      where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
    })
    expect(sugestoesDoComentarioGravadas(valor)).toEqual(SUGESTOES_DO_COMENTARIO_DE_DEMONSTRACAO)
    expect(trocarSugestoesDoComentario.body.safeParse(valor).success).toBe(true)
  })

  it('as cinco contas, uma por perfil, com a senha só em hash, e todas entram pelo login da API', async () => {
    const usuarios = await prisma.usuario.findMany({
      where: { email: { endsWith: '@fhdod.example' } },
      orderBy: { id: 'asc' },
      include: { setores: { include: { setor: true } } },
    })

    expect(
      usuarios.map(({ email, perfil, ativo, trocarSenha, setores }) => ({
        email,
        perfil,
        ativo,
        trocarSenha,
        setores: setores.map(({ setor }) => setor.slug).sort(),
      })),
    ).toEqual(CONTAS.map(({ senha: _senha, ...conta }) => ({ ...conta, ativo: true })))

    for (const [indice, { senhaHash }] of usuarios.entries()) {
      const { senha } = CONTAS[indice]!
      expect(senhaHash).toMatch(/^\$argon2id\$/)
      expect(senhaHash).not.toContain(senha)
      await expect(senhaConfere(senhaHash, senha)).resolves.toBe(true)
    }

    for (const { email, senha, trocarSenha, setores } of CONTAS) {
      const { tokenAcesso } = await entrar(app, email, senha)
      const sessao = await request(app).get('/api/v1/auth/me').set('Authorization', bearer(tokenAcesso))
      expect(sessao.status).toBe(200)
      expect(sessao.body.data).toMatchObject({ usuario: { email, trocarSenha } })
      expect(sessao.body.data.setores).toHaveLength(setores.length)
    }
  })

  it('a tela ativa abre a TV pelo token conhecido, guardado só em hash; a desativada não abre', async () => {
    const telas = await prisma.tvTela.findMany({ orderBy: { id: 'asc' } })
    expect(telas.map(({ nome, ativa, tokenHash }) => ({ nome, ativa, tokenHash }))).toEqual([
      { nome: 'Recepção principal', ativa: true, tokenHash: hashDoToken(TOKEN_DA_TV) },
      { nome: 'Corredor da Internação', ativa: false, tokenHash: hashDoToken(TOKEN_DA_TV_DESATIVADA) },
    ])

    const tv = await request(app).get('/api/v1/tv/indicadores').set('X-Tv-Token', TOKEN_DA_TV)
    expect(tv.status).toBe(200)
    expect(tv.body.data.tela).toBe('Recepção principal')

    const desativada = await request(app)
      .get('/api/v1/tv/indicadores')
      .set('X-Tv-Token', TOKEN_DA_TV_DESATIVADA)
    expect(desativada.status).toBe(401)
  })

  it('cerca de quatro meses de avaliações, até hoje, sem nenhum envio depois de agora', () => {
    const dias = avaliacoes.map(({ dataAtendimento }) => dataAtendimento.toISOString().slice(0, 10)).sort()

    expect(avaliacoes.length).toBeGreaterThan(700)
    expect(avaliacoes.length).toBeLessThan(1_300)
    expect(dias[0]).toBe(PRIMEIRO_DIA)
    expect(dias.at(-1)).toBe(HOJE)
    expect(new Set(dias).size).toBeGreaterThan(110)
    for (const { enviadoEm, dataAtendimento } of avaliacoes) {
      expect(enviadoEm.getTime()).toBeLessThan(AGORA.getTime())
      expect(hojeEmBrasilia(enviadoEm) >= dataAtendimento.toISOString().slice(0, 10)).toBe(true)
    }
  })

  it('pelo celular e pelo totem, em todos os turnos, com a maioria positiva e uma parte baixa', async () => {
    const turnos = await prisma.turno.findMany({ select: { id: true } })
    const classificacoes = contar(avaliacoes.map(({ classificacao }) => classificacao))

    expect(Object.keys(contar(avaliacoes.map(({ canal }) => canal))).sort()).toEqual(['TOTEM', 'WEB'])
    expect(new Set(avaliacoes.map(({ turnoId }) => turnoId))).toEqual(new Set(turnos.map(({ id }) => id)))
    expect(classificacoes.NORMAL!).toBeGreaterThan(avaliacoes.length * 0.7)
    expect(classificacoes.BAIXA).toBeGreaterThan(0)
    expect(classificacoes.BAIXISSIMA).toBeGreaterThan(0)
    expect(avaliacoes.filter(({ setor }) => setor.slug === 'maternidade')).toEqual([])
  })

  it('comentários dos quatro tipos, com mais elogios que qualquer outro', () => {
    const tipos = contar(avaliacoes.flatMap(({ comentario }) => (comentario ? [comentario.tipo] : [])))

    expect(Object.keys(tipos).sort()).toEqual(['ELOGIO', 'OUTRO', 'RECLAMACAO', 'SUGESTAO'])
    expect(tipos.ELOGIO!).toBeGreaterThan(Math.max(tipos.RECLAMACAO!, tipos.SUGESTAO!, tipos.OUTRO!))
  })

  it('pedidos de retorno de notas baixas, com telefones fictícios cifrados como os da pesquisa', async () => {
    const comPedido = avaliacoes.filter(({ contato }) => contato !== null)

    expect(comPedido.length).toBeGreaterThan(5)
    for (const { classificacao, enviadoEm, contato } of comPedido) {
      const telefone = decifrar(contato!.telefoneCifrado)
      expect(classificacao).not.toBe('NORMAL')
      expect(telefone).toMatch(/^5190000\d{4}$/)
      expect(telefoneValido(telefone)).toBe(true)
      expect(contato).toMatchObject({
        telefoneFinal: telefone.slice(-4),
        consentimentoEm: enviadoEm,
      })
      expect(contato!.telefoneCifrado).toMatch(/^v1\./)
      expect(contato!.telefoneCifrado).not.toContain(telefone)
    }

    // A Ouvidoria revela o número de um pedido que está com ela, pela rota de sempre: a cifra é a da pesquisa.
    const daRenata = comPedido.find(
      ({ contato }) =>
        contato!.status === 'EM_ATENDIMENTO' && contato!.responsavel?.email === 'renata@fhdod.example',
    )!.contato!
    const { tokenAcesso } = await entrar(app, 'renata@fhdod.example', 'ouvidoria-demo-2026')
    const revelado = await request(app)
      .post(`/api/v1/contatos/${daRenata.id}/revelar-telefone`)
      .set('Authorization', bearer(tokenAcesso))
    expect(revelado.status).toBe(200)
    expect(revelado.body.data.telefone).toBe(decifrar(daRenata.telefoneCifrado))
  })

  it('pedidos nos quatro status, com o histórico que as ações da API teriam gravado (ticket 32)', () => {
    const pedidos = avaliacoes.flatMap(({ contato }) => (contato ? [contato] : []))
    const status = contar(pedidos.map((pedido) => pedido.status))
    const passos = pedidos.flatMap(({ historico }) => historico)

    expect(Object.keys(status).sort()).toEqual(['EM_ATENDIMENTO', 'NOVO', 'PENDENTE', 'RESOLVIDO'])
    expect(Object.keys(contar(passos.map(({ evento }) => evento))).sort()).toEqual([
      'ASSUMIU',
      'DEVOLVEU',
      'ENCERROU',
      'LIGACAO',
    ])
    expect(Object.keys(contar(pedidos.flatMap(({ desfecho }) => desfecho ?? []))).sort()).toEqual([
      'CONTATO_FEITO',
      'NUMERO_ERRADO',
      'SEM_CONTATO',
    ])

    for (const pedido of pedidos) {
      // Refaz o atendimento pelas regras da API, passo a passo, e confere cada linha e como o pedido ficou.
      let atual = 'NOVO'
      let com: number | null = null
      let anterior = pedido.consentimentoEm
      const ligacoes: (string | null)[] = []
      for (const passo of pedido.historico) {
        expect(passo.statusAnterior).toBe(atual)
        expect(passo.criadoEm.getTime()).toBeGreaterThan(anterior.getTime())
        expect(passo.criadoEm.getTime()).toBeLessThan(AGORA.getTime())
        expect(passo.resultado === null).toBe(passo.evento !== 'LIGACAO')
        if (passo.evento === 'ASSUMIU') {
          expect(['NOVO', 'PENDENTE']).toContain(atual)
          com = passo.usuarioId
          atual = 'EM_ATENDIMENTO'
        } else {
          expect(atual).toBe('EM_ATENDIMENTO')
          expect(passo.usuarioId).toBe(com)
          if (passo.evento === 'LIGACAO') ligacoes.push(passo.resultado)
          if (passo.evento === 'LIGACAO' && passo.resultado === 'ATENDEU') {
            expect(passo.observacao).toBeTruthy()
          }
          if (passo.evento === 'DEVOLVEU') {
            com = null
            atual = ligacoes.length > 0 ? 'PENDENTE' : 'NOVO'
          }
          if (passo.evento === 'ENCERROU') atual = 'RESOLVIDO'
        }
        expect(passo.statusNovo).toBe(atual)
        anterior = passo.criadoEm
      }

      expect(pedido).toMatchObject({ status: atual, responsavelId: com })
      const ultimo = pedido.historico.at(-1)
      if (atual === 'RESOLVIDO') {
        expect(pedido).toMatchObject({ observacoes: ultimo!.observacao, resolvidoEm: ultimo!.criadoEm })
        expect(ligacoes.length).toBeGreaterThan(0)
        if (pedido.desfecho === 'CONTATO_FEITO') expect(ligacoes).toContain('ATENDEU')
      } else {
        expect(pedido).toMatchObject({ desfecho: null, observacoes: null, resolvidoEm: null })
      }
      const assumiu = pedido.historico.findLast(({ evento }) => evento === 'ASSUMIU')
      expect(pedido.assumidoEm).toEqual(com === null ? null : assumiu!.criadoEm)
    }
  })

  it('o atendimento de um pedido de minutos atrás cabe entre o pedido e agora, na ordem dos passos', () => {
    // Doze pedidos na última hora: nenhum roteiro, que conta em dias úteis, caberia até agora.
    const pedidos = Array.from({ length: 12 }, (_, i) => ({
      em: new Date(AGORA.getTime() - (i + 1) * 300_000),
    }))

    const atendimentos = gerarAtendimentos(pedidos, AGORA)

    expect(new Set(atendimentos.map(({ status }) => status)).size).toBe(4)
    for (const [indice, { passos }] of atendimentos.entries()) {
      const instantes = [pedidos[indice]!.em, ...passos.map(({ em }) => em), AGORA].map((em) => em.getTime())
      for (const [posicao, instante] of instantes.slice(1).entries()) {
        expect(instante).toBeGreaterThan(instantes[posicao]!)
      }
    }
  })

  it('os itens copiam o texto, o tipo e a categoria das perguntas ativas do setor', () => {
    const itens = avaliacoes.flatMap(({ setorId, itens: daAvaliacao }) =>
      daAvaliacao.map((item) => ({ setorId, ...item })),
    )

    expect(itens.length).toBeGreaterThan(avaliacoes.length * 3)
    expect(itens.some(({ motivo }) => motivo !== null)).toBe(true)
    for (const {
      setorId,
      perguntaTexto,
      tipo,
      categoriaId,
      valorNumero,
      valorTexto,
      motivo,
      pergunta,
    } of itens) {
      expect({ perguntaTexto, tipo, categoriaId, setorId }).toEqual({
        perguntaTexto: pergunta.texto,
        tipo: pergunta.tipo,
        categoriaId: pergunta.categoriaId,
        setorId: pergunta.setorId,
      })
      expect(pergunta.ativa).toBe(true)
      if (tipo === 'ESCALA_1_5') {
        expect(valorNumero).toBeGreaterThanOrEqual(1)
        expect(valorNumero).toBeLessThanOrEqual(5)
        expect(valorTexto).toBeNull()
        // O motivo só aparece na nota ruim, até o limite da configuração.
        if (motivo !== null) {
          expect(valorNumero).toBeLessThanOrEqual(CONFIGURACOES_PADRAO.escala_motivo_ate_nota)
          expect(motivo.length).toBeGreaterThan(0)
        }
      } else {
        expect(valorNumero).toBeNull()
        expect(motivo).toBeNull()
        if (tipo === 'SIM_NAO') expect(['SIM', 'NAO']).toContain(valorTexto)
        if (tipo === 'MULTIPLA_ESCOLHA') expect(pergunta.opcoes).toContain(valorTexto)
        if (tipo === 'TEXTO') expect(valorTexto?.length).toBeGreaterThan(0)
      }
    }
  })

  it('a classificação de cada avaliação é a da regra da API', () => {
    for (const { nps, itens, classificacao } of avaliacoes) {
      const notas = itens.flatMap(({ valorNumero }) => (valorNumero === null ? [] : [valorNumero]))
      expect(classificacao).toBe(classificarNota(nps, notas, CONFIGURACOES_PADRAO))
    }
  })

  it('parte das avaliações parou antes da nota de 0 a 10, em pontos diferentes da pesquisa (ticket 30)', () => {
    const interrompidas = avaliacoes.filter(({ nps }) => nps === null)

    expect(interrompidas.length).toBeGreaterThan(avaliacoes.length * 0.04)
    expect(interrompidas.length).toBeLessThan(avaliacoes.length * 0.12)
    for (const { itens, concluidaEm, comentario, contato } of interrompidas) {
      expect(itens.length).toBeGreaterThan(0)
      expect(concluidaEm).toBeNull()
      expect(comentario).toBeNull()
      expect(contato).toBeNull()
    }
    // Umas pararam logo na primeira pergunta; outras, mais adiante.
    expect(new Set(interrompidas.map(({ itens }) => itens.length)).size).toBeGreaterThan(2)
    for (const { nps, concluidaEm, enviadoEm } of avaliacoes.filter(({ nps }) => nps !== null)) {
      expect(nps).not.toBeNull()
      expect(concluidaEm).toEqual(enviadoEm)
    }
  })

  it('o painel mostra os números com o escopo de cada conta', async () => {
    const periodo = { inicio: PRIMEIRO_DIA, fim: HOJE, base: 'ATENDIMENTO' }
    const admin = await entrar(app, 'admin@fhdod.example', 'admin-demo-2026')
    const gestora = await entrar(app, 'marta@fhdod.example', 'gestor-demo-2026')

    const resumo = await request(app)
      .get('/api/v1/dashboard/resumo')
      .query(periodo)
      .set('Authorization', bearer(admin.tokenAcesso))
    expect(resumo.status).toBe(200)
    expect(resumo.body.data.avaliacoes).toBe(avaliacoes.length)
    expect(resumo.body.data.total).toBe(avaliacoes.filter(({ nps }) => nps !== null).length)

    const daGestora = await request(app)
      .get('/api/v1/dashboard/nps-por-setor')
      .query(periodo)
      .set('Authorization', bearer(gestora.tokenAcesso))
    expect(daGestora.status).toBe(200)
    expect((daGestora.body.data as { setor: string }[]).map(({ setor }) => setor).sort()).toEqual([
      'Internação',
      'Pronto Atendimento',
    ])
  })
})

describe('dados de demonstração: rodar de novo', () => {
  beforeEach(async () => {
    await limparBanco()
  })

  it('volta tudo ao que era, sem duplicar, com os mesmos IDs e as mesmas avaliações', async () => {
    await instalar()
    const antes = {
      setores: await prisma.setor.findMany({ orderBy: { id: 'asc' } }),
      usuarios: await prisma.usuario.findMany({ orderBy: { id: 'asc' }, select: { id: true, email: true } }),
      telas: await prisma.tvTela.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, nome: true, ativa: true },
      }),
      perguntas: await prisma.pergunta.count(),
      avaliacoes: (await lerAvaliacoes()).map(conteudo),
    }

    // O que muda numa apresentação: uma avaliação ao vivo, cadastros mexidos e a senha do primeiro acesso trocada.
    const pronto = antes.setores.find(({ slug }) => slug === 'pronto-atendimento')!
    const categoria = await prisma.categoria.findFirstOrThrow()
    const nova = await criarPergunta({ setorId: pronto.id, categoriaId: categoria.id })
    const turno = await prisma.turno.findFirstOrThrow()
    await criarResposta({
      setorId: pronto.id,
      turnoId: turno.id,
      perguntaIds: [nova.id],
      dataAtendimento: HOJE,
    })
    await prisma.setor.update({ where: { id: pronto.id }, data: { nome: 'PA', ativo: false } })
    await prisma.configuracao.update({
      where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO },
      data: { valor: { ELOGIO: ['Mudei pelo painel'] } },
    })
    // Um tempo do totem mudado por alguém, e o outro sem a linha no banco.
    const visitante = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@fhdod.example' } })
    await prisma.configuracao.update({
      where: { chave: 'totem_reinicio_segundos' },
      data: { valor: 10, atualizadoPorId: visitante.id },
    })
    await prisma.configuracao.delete({ where: { chave: 'totem_inatividade_segundos' } })
    // Os limites de nota, até que nota perguntar o motivo e o tamanho dos textos, também.
    for (const [chave, valor] of [
      ['nps_limite_baixa', 8],
      ['nps_limite_baixissima', 7],
      ['escala_limite_baixa', 4],
      ['escala_limite_baixissima', 3],
      ['escala_motivo_ate_nota', 4],
      ['texto_limite_caracteres', 1000],
    ] as const) {
      await prisma.configuracao.update({
        where: { chave },
        data: { valor, atualizadoPorId: visitante.id },
      })
    }
    await prisma.usuario.update({
      where: { email: 'luana@fhdod.example' },
      data: { trocarSenha: false, senhaHash: 'trocada', ativo: false, setores: { deleteMany: {} } },
    })
    await prisma.usuario.update({
      where: { email: 'luana@fhdod.example' },
      data: { convite: { create: gerarConvite().registro } },
    })
    await prisma.usuario.update({ where: { email: 'marta@fhdod.example' }, data: { perfil: 'VISUALIZADOR' } })
    await prisma.tvTela.updateMany({ data: { ativa: false, ultimoAcessoEm: AGORA } })

    await semearDemonstracao(prisma, { agora: AGORA })

    expect(await prisma.setor.findMany({ orderBy: { id: 'asc' } })).toEqual(
      antes.setores.map((setor) => ({ ...setor, atualizadoEm: expect.any(Date) })),
    )
    expect(
      await prisma.usuario.findMany({ orderBy: { id: 'asc' }, select: { id: true, email: true } }),
    ).toEqual(antes.usuarios)
    expect(
      await prisma.tvTela.findMany({
        orderBy: { id: 'asc' },
        select: { id: true, nome: true, ativa: true, ultimoAcessoEm: true },
      }),
    ).toEqual(antes.telas.map((tela) => ({ ...tela, ultimoAcessoEm: null })))
    await expect(prisma.pergunta.count()).resolves.toBe(antes.perguntas)
    expect((await lerAvaliacoes()).map(conteudo)).toEqual(antes.avaliacoes)
    await expect(
      prisma.configuracao.findUnique({ where: { chave: CHAVE_DAS_SUGESTOES_DO_COMENTARIO } }),
    ).resolves.toMatchObject({ valor: SUGESTOES_DO_COMENTARIO_DE_DEMONSTRACAO })
    expect(
      await prisma.configuracao.findMany({
        where: { chave: { in: [...CHAVES_COM_FAIXA] } },
        select: { chave: true, valor: true, atualizadoPorId: true },
        orderBy: { chave: 'asc' },
      }),
    ).toEqual([
      { chave: 'escala_limite_baixa', valor: 3, atualizadoPorId: null },
      { chave: 'escala_limite_baixissima', valor: 1, atualizadoPorId: null },
      { chave: 'escala_motivo_ate_nota', valor: 2, atualizadoPorId: null },
      { chave: 'nps_limite_baixa', valor: 6, atualizadoPorId: null },
      { chave: 'nps_limite_baixissima', valor: 2, atualizadoPorId: null },
      { chave: 'texto_limite_caracteres', valor: 500, atualizadoPorId: null },
      { chave: 'totem_inatividade_segundos', valor: 60, atualizadoPorId: null },
      { chave: 'totem_reinicio_segundos', valor: 15, atualizadoPorId: null },
    ])

    const luana = await prisma.usuario.findUniqueOrThrow({
      where: { email: 'luana@fhdod.example' },
      include: { setores: true, convite: true },
    })
    expect(luana).toMatchObject({
      trocarSenha: true,
      ativo: true,
      convite: null,
      setores: [expect.anything()],
    })
    await expect(senhaConfere(luana.senhaHash, 'provisoria-2026')).resolves.toBe(true)
    await expect(
      prisma.usuario.findUnique({ where: { email: 'marta@fhdod.example' } }),
    ).resolves.toMatchObject({
      perfil: 'GESTOR',
    })
  })

  it('gera tudo outra vez até o novo dia de hoje, sem duplicar', async () => {
    await instalar()
    const antes = await prisma.resposta.count()
    const tresDiasDepois = new Date(AGORA.getTime() + 3 * 86_400_000)

    await semearDemonstracao(prisma, { agora: tresDiasDepois })

    const dias = (await lerAvaliacoes()).map(({ dataAtendimento }) =>
      dataAtendimento.toISOString().slice(0, 10),
    )
    dias.sort()
    expect(dias[0]).toBe(somarDias(PRIMEIRO_DIA, 3))
    expect(dias.at(-1)).toBe(somarDias(HOJE, 3))
    expect(dias.length).toBeGreaterThan(antes * 0.8)
    expect(dias.length).toBeLessThan(antes * 1.2)
  })

  it('encerra as sessões abertas das contas de demonstração', async () => {
    await instalar()
    const { refresh } = await entrar(app, 'marta@fhdod.example', 'gestor-demo-2026')

    await semearDemonstracao(prisma, { agora: new Date() })

    const renovacao = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookie(refresh))
    expect(renovacao.status).toBe(401)
  })

  it('não mexe no que não é da demonstração', async () => {
    await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })
    const setor = await criarSetor({ nome: 'Hemodiálise', slug: 'hemodialise' })
    const categoria = await prisma.categoria.findFirstOrThrow({ where: { nome: 'Enfermagem' } })
    const pergunta = await criarPergunta({ setorId: setor.id, categoriaId: categoria.id })
    const resposta = await criarResposta({ setorId: setor.id, perguntaIds: [pergunta.id] })
    const usuario = await criarUsuario({ perfil: 'GESTOR', setorIds: [setor.id] })
    const { tela } = await criarTelaTv({ criadoPorId: usuario.id, ativa: false })
    // As sugestões do comentário e as configurações da tela do painel são da demonstração (ela as grava); as
    // outras, não.
    await prisma.configuracao.update({ where: { chave: 'nps_texto' }, data: { valor: 'Você indicaria?' } })
    const configuracoes = () =>
      prisma.configuracao.findMany({
        where: { chave: { notIn: [CHAVE_DAS_SUGESTOES_DO_COMENTARIO, ...CHAVES_COM_FAIXA] } },
        orderBy: { chave: 'asc' },
      })
    const antes = {
      categorias: await prisma.categoria.findMany(),
      turnos: await prisma.turno.findMany(),
      configuracoes: await configuracoes(),
    }

    await semearDemonstracao(prisma, { agora: AGORA })

    await expect(prisma.setor.findUnique({ where: { id: setor.id } })).resolves.toEqual(setor)
    await expect(prisma.pergunta.findUnique({ where: { id: pergunta.id } })).resolves.toEqual(pergunta)
    await expect(prisma.resposta.findUnique({ where: { id: resposta.id } })).resolves.toEqual(resposta)
    await expect(prisma.usuario.findUnique({ where: { id: usuario.id } })).resolves.toEqual(usuario)
    await expect(prisma.tvTela.findUnique({ where: { id: tela.id } })).resolves.toEqual(tela)
    await expect(prisma.usuario.findUnique({ where: { email: ADMIN_DO_SEED.email } })).resolves.toMatchObject(
      {
        perfil: 'SUPER_ADMIN',
      },
    )
    expect({
      categorias: await prisma.categoria.findMany(),
      turnos: await prisma.turno.findMany(),
      configuracoes: await configuracoes(),
    }).toEqual(antes)
  })

  it('a tela que trocou de token por um código volta com o link da apresentação, sem duplicar', async () => {
    await instalar()
    const superAdmin = await prisma.usuario.findUniqueOrThrow({ where: { email: 'admin@fhdod.example' } })
    const telas = await prisma.tvTela.findMany({ orderBy: { id: 'asc' } })
    const recepcao = telas.find(({ nome }) => nome === 'Recepção principal')!
    // Um código gerado e usado na TV (ticket 37), e outro pendente, gerado depois.
    await prisma.tvTela.update({
      where: { id: recepcao.id },
      data: {
        tokenHash: hashDoToken('token-da-ativacao'),
        codigoHash: 'f'.repeat(64),
        codigoExpiraEm: new Date(Date.now() + 60_000),
        ultimoAcessoEm: AGORA,
      },
    })
    // Uma tela com o mesmo nome, criada por outra pessoa, e outra criada depois pelo Super Admin da demonstração.
    const gestor = await criarUsuario({ perfil: 'GESTOR' })
    const deOutraPessoa = await criarTelaTv({ nome: 'Recepção principal', criadoPorId: gestor.id })
    const depois = await criarTelaTv({ nome: 'Recepção principal', criadoPorId: superAdmin.id })

    await semearDemonstracao(prisma, { agora: AGORA })

    expect(await prisma.tvTela.count()).toBe(telas.length + 2)
    expect(await prisma.tvTela.findUniqueOrThrow({ where: { id: recepcao.id } })).toMatchObject({
      tokenHash: hashDoToken(TOKEN_DA_TV),
      codigoHash: null,
      codigoExpiraEm: null,
      ultimoAcessoEm: null,
      ativa: true,
    })
    await expect(prisma.tvTela.findUnique({ where: { id: deOutraPessoa.tela.id } })).resolves.toEqual(
      deOutraPessoa.tela,
    )
    await expect(prisma.tvTela.findUnique({ where: { id: depois.tela.id } })).resolves.toEqual(depois.tela)
    const tv = await request(app).get('/api/v1/tv/indicadores').set('X-Tv-Token', TOKEN_DA_TV)
    expect(tv.status).toBe(200)
    expect(tv.body.data.tela).toBe('Recepção principal')
  })

  it('uma avaliação respondida agora pela pesquisa pública entra nos números', async () => {
    await instalar({ agora: new Date() })
    const hoje = hojeEmBrasilia()
    const periodo = { inicio: hoje, fim: hoje, base: 'ATENDIMENTO' }
    const { tokenAcesso } = await entrar(app, 'admin@fhdod.example', 'admin-demo-2026')
    const totalDeHoje = async () =>
      (
        await request(app)
          .get('/api/v1/dashboard/resumo')
          .query(periodo)
          .set('Authorization', bearer(tokenAcesso))
      ).body.data.total as number
    const antes = await totalDeHoje()

    const pesquisa = await request(app).get('/api/v1/publico/setores/pronto-atendimento/pesquisa')
    expect(pesquisa.status).toBe(200)
    const { perguntas, turnos } = pesquisa.body.data as {
      perguntas: { id: number; tipo: string }[]
      turnos: { id: number }[]
    }
    expect(perguntas).toHaveLength(6)
    const envio = await request(app)
      .post('/api/v1/publico/setores/pronto-atendimento/respostas')
      .set('X-Forwarded-For', '203.0.113.10')
      .send({
        chaveIdempotencia: randomUUID(),
        canal: 'TOTEM',
        dataAtendimento: hoje,
        turnoId: turnos[0]!.id,
        nps: 10,
        itens: perguntas.flatMap(({ id, tipo }) =>
          tipo === 'ESCALA_1_5' ? [{ perguntaId: id, valorNumero: 5 }] : [],
        ),
      })
    expect(envio.status).toBe(201)

    await expect(totalDeHoje()).resolves.toBe(antes + 1)
  })
})

describe('dados de demonstração: senhas e o que falta', () => {
  beforeEach(async () => {
    await limparBanco()
  })

  it('a senha de cada conta pode vir da variável, no lugar da do repositório', async () => {
    const resultado = await instalar({ senhas: { DEMO_PASSWORD_GESTOR: 'senha-da-homologacao-1' } })

    await expect(entrar(app, 'marta@fhdod.example', 'senha-da-homologacao-1')).resolves.toBeDefined()
    const comADoRepositorio = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'marta@fhdod.example', senha: 'gestor-demo-2026' })
    expect(comADoRepositorio.status).toBe(401)
    await expect(entrar(app, 'diego@fhdod.example', 'leitura-demo-2026')).resolves.toBeDefined()

    expect(resultado.contas.find(({ email }) => email === 'marta@fhdod.example')).toEqual({
      email: 'marta@fhdod.example',
      papel: expect.any(String),
      senhaDoRepositorio: null,
      variavelDaSenha: 'DEMO_PASSWORD_GESTOR',
    })
    expect(JSON.stringify(resultado)).not.toContain('senha-da-homologacao-1')
  })

  it('exigindo as variáveis, recusa as senhas do repositório e não grava nada', async () => {
    await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })

    const erro = await semearDemonstracao(prisma, {
      exigirSenhasDasVariaveis: true,
      senhas: { DEMO_PASSWORD_GESTOR: 'senha-da-homologacao-1' },
    }).catch((motivo: unknown) => motivo)

    expect(erro).toBeInstanceOf(ErroDoSeed)
    expect((erro as Error).message).toContain(
      'Defina DEMO_PASSWORD_SUPER_ADMIN, DEMO_PASSWORD_OUVIDORIA, DEMO_PASSWORD_VISUALIZADOR e DEMO_PASSWORD_PRIMEIRO_ACESSO.',
    )
    await expect(prisma.setor.count()).resolves.toBe(0)
    await expect(prisma.usuario.count()).resolves.toBe(1)
  })

  it('recusa a senha da variável fora da regra, sem mostrá-la', async () => {
    await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })

    const erro = await semearDemonstracao(prisma, { senhas: { DEMO_PASSWORD_OUVIDORIA: 'curta1' } }).catch(
      (motivo: unknown) => motivo,
    )

    expect(erro).toBeInstanceOf(ErroDoSeed)
    expect((erro as Error).message).toContain('DEMO_PASSWORD_OUVIDORIA fora da regra de senha')
    expect((erro as Error).message).not.toContain('curta1')
    await expect(prisma.setor.count()).resolves.toBe(0)
  })

  it('sem o seed base, para, diz o que falta e não deixa nada pela metade', async () => {
    const erro = await semearDemonstracao(prisma, { agora: AGORA }).catch((motivo: unknown) => motivo)

    expect(erro).toBeInstanceOf(ErroDoSeed)
    expect((erro as Error).message).toContain('Rode antes o seed base (pnpm db:seed)')
    await expect(prisma.setor.count()).resolves.toBe(0)
    await expect(prisma.usuario.count()).resolves.toBe(0)
  })

  it('cada avaliação nasce com os limites padrão e é classificada por eles, mesmo com outros no banco', async () => {
    await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })
    await prisma.configuracao.update({ where: { chave: 'nps_limite_baixa' }, data: { valor: 8 } })
    await prisma.configuracao.update({ where: { chave: 'escala_limite_baixa' }, data: { valor: 2 } })

    await semearDemonstracao(prisma, { agora: AGORA })

    for (const { nps, itens, classificacao, ...avaliacao } of await lerAvaliacoes()) {
      const notas = itens.flatMap(({ valorNumero }) => (valorNumero === null ? [] : [valorNumero]))
      expect(classificacao).toBe(classificarNota(nps, notas, CONFIGURACOES_PADRAO))
      expect(limitesDaAvaliacao(avaliacao)).toEqual({
        nps_limite_baixa: 6,
        nps_limite_baixissima: 2,
        escala_limite_baixa: 3,
        escala_limite_baixissima: 1,
      })
    }
  })
})

describe('pnpm db:demo', () => {
  const CLI_DO_TSX = createRequire(import.meta.url).resolve('tsx/cli')
  const COMANDO = path.resolve('prisma/demonstracao.ts')
  const BANCO = new URL(process.env.DATABASE_URL ?? '').pathname.slice(1)
  let pasta: string

  beforeEach(async () => {
    await limparBanco()
    await semearBase(prisma, { superAdmin: ADMIN_DO_SEED })
    // Numa pasta vazia, sem o .env de quem roda os testes: valem só as variáveis passadas aqui.
    pasta = mkdtempSync(path.join(tmpdir(), 'fhdod-demo-'))
  })

  afterEach(() => {
    rmSync(pasta, { recursive: true, force: true })
  })

  /**
   * Roda o comando e devolve a saída; se ele sair com erro, lança com o que ele escreveu. A `DEMO_CONFIRM` de
   * quem roda os testes não passa: sem ela nas `variaveis`, a variável nem existe no processo, e uma linha do
   * `.env` poderia preenchê-la (o `.env` não troca o que já veio do ambiente, nem uma variável vazia).
   */
  function rodar(variaveis: Record<string, string> = {}): string {
    const { DEMO_CONFIRM: _deQuemRoda, ...ambiente } = process.env
    try {
      return execFileSync(process.execPath, [CLI_DO_TSX, COMANDO], {
        cwd: pasta,
        encoding: 'utf8',
        stdio: 'pipe',
        env: { ...ambiente, ...variaveis },
      })
    } catch (erro) {
      const { stdout = '', stderr = '' } = erro as { stdout?: string; stderr?: string }
      throw new Error(`${stderr}${stdout}`, { cause: erro })
    }
  }

  it('sem a confirmação, ou com a de outro banco, não grava nada', { timeout: 60_000 }, async () => {
    expect(() => rodar()).toThrow(`DEMO_CONFIRM=${BANCO} pnpm db:demo`)
    expect(() => rodar({ DEMO_CONFIRM: 'satisfacao' })).toThrow(
      `A confirmação DEMO_CONFIRM=satisfacao é de outro banco. Para mudar o "${BANCO}", rode:`,
    )
    // Esquecida no .env, a confirmação não vale.
    writeFileSync(path.join(pasta, '.env'), `DEMO_CONFIRM=${BANCO}\n`)
    expect(() => rodar()).toThrow('no .env não vale')

    await expect(prisma.setor.count()).resolves.toBe(0)
  })

  it('com a confirmação, grava e mostra as contas e o link da TV', { timeout: 60_000 }, async () => {
    const saida = rodar({ DEMO_CONFIRM: BANCO, CORS_ORIGIN: 'https://satisfacao.hospital.test' })

    expect(saida).toMatch(
      new RegExp(
        `^Dados de demonstração gravados no banco "${BANCO}": 6 setores, 35 perguntas, 5 contas, 2 telas`,
      ),
    )
    for (const { email, senha } of CONTAS)
      expect(saida).toMatch(new RegExp(`${email} .*Senha: ${senha} \\(a do repositório\\)`))
    expect(saida).toContain(`TV: https://satisfacao.hospital.test/tv#${TOKEN_DA_TV}`)
    await expect(prisma.setor.count()).resolves.toBe(6)
  })

  it(
    'com NODE_ENV=production, só grava com as senhas das variáveis, e não as mostra',
    { timeout: 60_000 },
    async () => {
      const senhas = {
        DEMO_PASSWORD_SUPER_ADMIN: 'senha-de-homologacao-1',
        DEMO_PASSWORD_GESTOR: 'senha-de-homologacao-2',
        DEMO_PASSWORD_OUVIDORIA: 'senha-de-homologacao-3',
        DEMO_PASSWORD_VISUALIZADOR: 'senha-de-homologacao-4',
        DEMO_PASSWORD_PRIMEIRO_ACESSO: 'senha-de-homologacao-5',
      }

      expect(() => rodar({ DEMO_CONFIRM: BANCO, NODE_ENV: 'production' })).toThrow(
        'com NODE_ENV=production, as senhas do repositório não valem',
      )
      await expect(prisma.setor.count()).resolves.toBe(0)

      const saida = rodar({ DEMO_CONFIRM: BANCO, NODE_ENV: 'production', ...senhas })
      expect(saida).toContain('admin@fhdod.example')
      expect(saida).toContain('Senha: a de DEMO_PASSWORD_PRIMEIRO_ACESSO')
      for (const senha of Object.values(senhas)) expect(saida).not.toContain(senha)
      await expect(
        entrar(app, 'luana@fhdod.example', senhas.DEMO_PASSWORD_PRIMEIRO_ACESSO),
      ).resolves.toBeDefined()
    },
  )
})
