-- Consulta do registro de ações (ticket 23): os setores da ação e os de quem fez, para o Gestor ver as ações
-- das pessoas dos seus setores sem receber nada de outro setor, e os índices da consulta.

-- AlterTable
ALTER TABLE "auditoria" ADD COLUMN     "setores_da_acao" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
ADD COLUMN     "setores_do_autor" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- CreateIndex
CREATE INDEX "auditoria_criado_em_id_idx" ON "auditoria"("criado_em", "id");

-- CreateIndex
CREATE INDEX "auditoria_usuario_id_criado_em_idx" ON "auditoria"("usuario_id", "criado_em");

-- CreateIndex
CREATE INDEX "auditoria_setores_da_acao_idx" ON "auditoria" USING GIN ("setores_da_acao");

-- CreateIndex
CREATE INDEX "auditoria_setores_do_autor_idx" ON "auditoria" USING GIN ("setores_do_autor");

-- ---------------------------------------------------------------------------------------------------------
-- As linhas gravadas antes desta migration. O Prisma criou as colunas com a lista vazia; aqui elas ganham os
-- setores pelo que cada linha já guarda. É uma aproximação, explicada no registro da entrega: as linhas antigas
-- não guardaram os setores de quem fez no momento da ação, então valem os setores de hoje.

-- Os setores da ação: o setorId que as perguntas e a revelação do telefone guardam em `dados`.
UPDATE "auditoria"
SET "setores_da_acao" = ARRAY[("dados"->>'setorId')::int]
WHERE "acao" IN ('criacao_de_pergunta', 'edicao_de_pergunta', 'reordenacao_de_perguntas',
                 'alteracao_de_status_de_pergunta', 'revelacao_de_telefone')
  AND jsonb_typeof("dados"->'setorId') = 'number';

-- As exportações com um setor no filtro: esse setor.
UPDATE "auditoria"
SET "setores_da_acao" = ARRAY[("dados"->'filtros'->>'setorId')::int]
WHERE "acao" IN ('exportacao_de_resumo', 'exportacao_de_resumo_em_pdf', 'exportacao_de_respostas')
  AND jsonb_typeof("dados"->'filtros'->'setorId') = 'number';

-- As exportações sem setor cobriram todos os setores que a pessoa enxergava: os de hoje, para o Gestor e o
-- Visualizador; para quem enxerga todos, os setores que já existiam na hora da exportação.
UPDATE "auditoria" a
SET "setores_da_acao" = CASE
    WHEN u."perfil" IN ('GESTOR', 'VISUALIZADOR') THEN ARRAY(
      SELECT us."setor_id" FROM "usuario_setores" us WHERE us."usuario_id" = a."usuario_id" ORDER BY us."setor_id")
    ELSE ARRAY(SELECT s."id" FROM "setores" s WHERE s."criado_em" <= a."criado_em" ORDER BY s."id")
  END
FROM "usuarios" u
WHERE u."id" = a."usuario_id"
  AND a."acao" IN ('exportacao_de_resumo', 'exportacao_de_resumo_em_pdf', 'exportacao_de_respostas')
  AND jsonb_typeof(a."dados"->'filtros'->'setorId') IS DISTINCT FROM 'number';

-- A troca dos setores de uma pessoa: os de antes e os de depois.
UPDATE "auditoria"
SET "setores_da_acao" = ARRAY(
  SELECT DISTINCT setor::int
  FROM jsonb_array_elements_text(("dados"->'antes') || ("dados"->'depois')) AS setor
  ORDER BY 1)
WHERE "acao" = 'alteracao_de_setores_do_usuario'
  AND jsonb_typeof("dados"->'antes') = 'array'
  AND jsonb_typeof("dados"->'depois') = 'array';

-- Os setores de quem fez: os de hoje, para o Gestor e o Visualizador. Super Admin e Ouvidoria enxergam todos e
-- ficam com a lista vazia.
UPDATE "auditoria" a
SET "setores_do_autor" = ARRAY(
  SELECT us."setor_id" FROM "usuario_setores" us WHERE us."usuario_id" = a."usuario_id" ORDER BY us."setor_id")
FROM "usuarios" u
WHERE u."id" = a."usuario_id" AND u."perfil" IN ('GESTOR', 'VISUALIZADOR');

-- As duas listas nunca ficam nulas: sem setor, a lista é vazia. O Prisma cria as listas sem o NOT NULL e não o
-- compara, então nenhuma migration gerada depois o apaga.
ALTER TABLE "auditoria"
  ALTER COLUMN "setores_da_acao" SET NOT NULL,
  ALTER COLUMN "setores_do_autor" SET NOT NULL;
