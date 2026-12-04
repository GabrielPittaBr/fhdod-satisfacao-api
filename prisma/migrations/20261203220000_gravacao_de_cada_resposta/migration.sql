-- Cada resposta gravada na hora (ticket 30): a avaliação nasce na primeira resposta da pesquisa e termina na
-- nota de 0 a 10. Quem desiste no meio deixa as respostas que deu, sem a nota.

-- A nota de 0 a 10 fica nula enquanto a pessoa não chega a ela. O CHECK de 0 a 10 continua: com a nota nula,
-- ele não recusa nada.
ALTER TABLE "respostas" ALTER COLUMN "nps" DROP NOT NULL;

-- O instante da nota de 0 a 10 e o da última gravação.
ALTER TABLE "respostas" ADD COLUMN "concluida_em" TIMESTAMPTZ(3),
ADD COLUMN "atualizado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- As avaliações de antes foram gravadas de uma vez, na nota de 0 a 10.
UPDATE "respostas" SET "concluida_em" = "enviado_em", "atualizado_em" = "enviado_em";

-- A nota e o instante da conclusão andam juntos: avaliação concluída tem os dois; interrompida, nenhum.
ALTER TABLE "respostas" ADD CONSTRAINT "respostas_conclusao_check" CHECK (("nps" IS NULL) = ("concluida_em" IS NULL));
