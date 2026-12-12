// As ações que vão para a auditoria ("Auditoria", no AGENTS.md). A lista é o enum do contrato: o filtro `acao` do
// GET /auditoria só aceita estas, e o front dá um nome a cada uma pelo tipo gerado. Uma ação nova entra aqui, na
// tabela do plano e no `rotulos.ts` do front.

/** Todas as ações, na ordem da tabela do plano, com o assunto de cada uma. */
export const ACOES_DA_AUDITORIA = [
  // Acesso de quem usa o painel.
  'login',
  'troca_de_senha',
  'aceite_de_convite',
  // Perguntas do setor.
  'criacao_de_pergunta',
  'edicao_de_pergunta',
  'reordenacao_de_perguntas',
  'alteracao_de_status_de_pergunta',
  'edicao_de_sugestoes_do_comentario',
  'edicao_da_pergunta_nps',
  // Exportações.
  'exportacao_de_resumo',
  'exportacao_de_resumo_em_pdf',
  'exportacao_de_respostas',
  // Pedidos de retorno: o telefone e o atendimento.
  'revelacao_de_telefone',
  'assumiu_pedido_de_retorno',
  'registrou_ligacao',
  'devolveu_pedido_de_retorno',
  'encerrou_pedido_de_retorno',
  // Usuários.
  'criacao_de_usuario',
  'alteracao_de_nome_do_usuario',
  'alteracao_de_perfil',
  'alteracao_de_status_de_usuario',
  'redefinicao_de_senha',
  'geracao_de_convite',
  'alteracao_de_setores_do_usuario',
  // Setores.
  'criacao_de_setor',
  'edicao_de_setor',
  'alteracao_de_status_de_setor',
  // Categorias e turnos.
  'criacao_de_categoria',
  'edicao_de_categoria',
  'criacao_de_turno',
  'edicao_de_turno',
  // Telas de TV.
  'criacao_de_tela_de_tv',
  'alteracao_de_status_de_tela_de_tv',
  'exclusao_de_tela_de_tv',
  'geracao_de_codigo_de_tela_de_tv',
  // Configurações do sistema.
  'edicao_de_configuracoes',
  // Escalas.
  'importacao_de_escala',
  'confirmacao_de_escala',
] as const

export type AcaoDaAuditoria = (typeof ACOES_DA_AUDITORIA)[number]
