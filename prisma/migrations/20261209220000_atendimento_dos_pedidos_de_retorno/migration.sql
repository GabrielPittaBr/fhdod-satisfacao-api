-- O atendimento dos pedidos de retorno (ticket 32): quem assumiu cada pedido, as ligações, a devolução para a fila
-- e o encerramento, com uma linha do histórico para cada passo.

-- CreateEnum
CREATE TYPE "evento_retorno" AS ENUM ('ASSUMIU', 'LIGACAO', 'DEVOLVEU', 'ENCERROU');

-- CreateEnum
CREATE TYPE "resultado_ligacao" AS ENUM ('ATENDEU', 'NAO_ATENDEU', 'CAIXA_POSTAL', 'NUMERO_ERRADO');

-- CreateEnum
CREATE TYPE "desfecho_retorno" AS ENUM ('CONTATO_FEITO', 'SEM_CONTATO', 'NUMERO_ERRADO');

-- AlterTable
ALTER TABLE "contatos_retorno" ADD COLUMN     "assumido_em" TIMESTAMPTZ(3),
ADD COLUMN     "desfecho" "desfecho_retorno";

-- CreateTable
CREATE TABLE "contato_historico" (
    "id" SERIAL NOT NULL,
    "contato_id" INTEGER NOT NULL,
    "evento" "evento_retorno" NOT NULL,
    "status_anterior" "status_retorno" NOT NULL,
    "status_novo" "status_retorno" NOT NULL,
    "resultado" "resultado_ligacao",
    "observacao" TEXT,
    "usuario_id" INTEGER NOT NULL,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contato_historico_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contato_historico_contato_id_idx" ON "contato_historico"("contato_id");

-- CreateIndex
CREATE INDEX "contatos_retorno_responsavel_id_idx" ON "contatos_retorno"("responsavel_id");

-- AddForeignKey
ALTER TABLE "contato_historico" ADD CONSTRAINT "contato_historico_contato_id_fkey" FOREIGN KEY ("contato_id") REFERENCES "contatos_retorno"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contato_historico" ADD CONSTRAINT "contato_historico_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------------------------------------
-- O que o Prisma não declara.

-- Só o pedido assumido ou encerrado tem responsável, e o responsável vem sempre com a hora em que assumiu. Na fila
-- (NOVO e PENDENTE), os dois ficam nulos. Até aqui todo pedido era NOVO, sem responsável.
ALTER TABLE "contatos_retorno" ADD CONSTRAINT "contatos_retorno_responsavel_check"
  CHECK (num_nonnulls("responsavel_id", "assumido_em")
    = CASE WHEN "status" IN ('EM_ATENDIMENTO', 'RESOLVIDO') THEN 2 ELSE 0 END);

-- O encerramento (o desfecho, a mensagem e a hora) existe inteiro no pedido RESOLVIDO, e em nenhum outro.
ALTER TABLE "contatos_retorno" ADD CONSTRAINT "contatos_retorno_encerramento_check"
  CHECK (num_nonnulls("desfecho", "observacoes", "resolvido_em")
    = CASE WHEN "status" = 'RESOLVIDO' THEN 3 ELSE 0 END);

-- A ligação tem um resultado; os outros eventos, não.
ALTER TABLE "contato_historico" ADD CONSTRAINT "contato_historico_resultado_check"
  CHECK (("evento" = 'LIGACAO') = ("resultado" IS NOT NULL));
