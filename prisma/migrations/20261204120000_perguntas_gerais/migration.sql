-- Perguntas gerais e sugestões do comentário para todos os setores.

-- A pergunta sem setor é geral: entra na pesquisa de todos os setores.
ALTER TABLE "perguntas" ALTER COLUMN "setor_id" DROP NOT NULL;

-- As sugestões do comentário passam a valer para todos os setores, numa linha das configurações. Ficam as do
-- primeiro setor (pelo ID) que tinha alguma frase; sem nenhum, a pesquisa mostra só a caixa de texto.
INSERT INTO "configuracoes" ("chave", "valor")
SELECT 'sugestoes_do_comentario', s."sugestoes_do_comentario"
FROM "setores" s
WHERE EXISTS (
  SELECT 1
  FROM jsonb_each(CASE WHEN jsonb_typeof(s."sugestoes_do_comentario") = 'object' THEN s."sugestoes_do_comentario" ELSE '{}'::jsonb END) AS lista
  WHERE jsonb_typeof(lista.value) = 'array' AND jsonb_array_length(lista.value) > 0
)
ORDER BY s."id"
LIMIT 1
ON CONFLICT ("chave") DO NOTHING;

-- AlterTable
ALTER TABLE "setores" DROP COLUMN "sugestoes_do_comentario";
