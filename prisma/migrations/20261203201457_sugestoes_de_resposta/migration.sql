-- Sugestões de resposta (ticket 28): as frases prontas do motivo da nota ruim, em cada pergunta de 1 a 5, e as
-- do comentário no fim da pesquisa, por tipo, em cada setor.

-- AlterTable
ALTER TABLE "perguntas" ADD COLUMN     "sugestoes" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "setores" ADD COLUMN     "sugestoes_do_comentario" JSONB NOT NULL DEFAULT '{}';

-- A lista das sugestões nunca fica nula: sem sugestões, a lista é vazia. O Prisma cria as listas sem o NOT NULL e
-- não o compara, então nenhuma migration gerada depois o apaga.
ALTER TABLE "perguntas" ALTER COLUMN "sugestoes" SET NOT NULL;
