-- Escalas (ticket 25): a planilha de escala do hospital importada em duas etapas (prévia e confirmação), os
-- profissionais, os plantões e o vínculo de cada avaliação com a equipe do plantão. Regras em docs/escalas.md.
-- CreateEnum
CREATE TYPE "status_escala" AS ENUM ('RASCUNHO', 'CONFIRMADA');

-- CreateEnum
CREATE TYPE "tipo_escala" AS ENUM ('SEMANAL', 'DATAS');

-- CreateEnum
CREATE TYPE "status_vinculo" AS ENUM ('VINCULADA_EQUIPE', 'NAO_VINCULADA');

-- CreateTable
CREATE TABLE "escalas" (
    "id" SERIAL NOT NULL,
    "tipo" "tipo_escala" NOT NULL,
    "status" "status_escala" NOT NULL DEFAULT 'RASCUNHO',
    "vigente_desde" DATE,
    "vigente_ate" DATE,
    "arquivo_nome" TEXT NOT NULL,
    "previa" JSONB NOT NULL,
    "importado_por_id" INTEGER NOT NULL,
    "importado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmado_em" TIMESTAMPTZ(3),

    CONSTRAINT "escalas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profissionais" (
    "id" SERIAL NOT NULL,
    "nome" TEXT NOT NULL,
    "funcao" TEXT,
    "registro" TEXT,
    "ativo" BOOLEAN NOT NULL DEFAULT true,
    "criado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizado_em" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "profissionais_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plantoes" (
    "id" SERIAL NOT NULL,
    "escala_id" INTEGER NOT NULL,
    "setor_id" INTEGER NOT NULL,
    "profissional_id" INTEGER NOT NULL,
    "turno_id" INTEGER NOT NULL,
    "dia_da_semana" SMALLINT,
    "data" DATE,
    "inicio" VARCHAR(5) NOT NULL,
    "fim" VARCHAR(5) NOT NULL,
    "funcao" TEXT,

    CONSTRAINT "plantoes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resposta_vinculos" (
    "id" SERIAL NOT NULL,
    "resposta_id" INTEGER NOT NULL,
    "plantao_id" INTEGER,
    "status" "status_vinculo" NOT NULL,

    CONSTRAINT "resposta_vinculos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "escalas_status_confirmado_em_idx" ON "escalas"("status", "confirmado_em");

-- CreateIndex
CREATE INDEX "escalas_importado_por_id_idx" ON "escalas"("importado_por_id");

-- CreateIndex
CREATE INDEX "plantoes_escala_id_setor_id_turno_id_idx" ON "plantoes"("escala_id", "setor_id", "turno_id");

-- CreateIndex
CREATE INDEX "plantoes_setor_id_idx" ON "plantoes"("setor_id");

-- CreateIndex
CREATE INDEX "plantoes_profissional_id_idx" ON "plantoes"("profissional_id");

-- CreateIndex
CREATE INDEX "resposta_vinculos_plantao_id_idx" ON "resposta_vinculos"("plantao_id");

-- CreateIndex
-- NULLS NOT DISTINCT: uma avaliação tem no máximo uma linha NAO_VINCULADA, a do plantão nulo.
CREATE UNIQUE INDEX "resposta_vinculos_resposta_id_plantao_id_key" ON "resposta_vinculos"("resposta_id", "plantao_id") NULLS NOT DISTINCT;

-- AddForeignKey
ALTER TABLE "escalas" ADD CONSTRAINT "escalas_importado_por_id_fkey" FOREIGN KEY ("importado_por_id") REFERENCES "usuarios"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_escala_id_fkey" FOREIGN KEY ("escala_id") REFERENCES "escalas"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_setor_id_fkey" FOREIGN KEY ("setor_id") REFERENCES "setores"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_profissional_id_fkey" FOREIGN KEY ("profissional_id") REFERENCES "profissionais"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_turno_id_fkey" FOREIGN KEY ("turno_id") REFERENCES "turnos"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta_vinculos" ADD CONSTRAINT "resposta_vinculos_resposta_id_fkey" FOREIGN KEY ("resposta_id") REFERENCES "respostas"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resposta_vinculos" ADD CONSTRAINT "resposta_vinculos_plantao_id_fkey" FOREIGN KEY ("plantao_id") REFERENCES "plantoes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------------------------------------
-- O que o Prisma não declara.

-- A escala confirmada tem a data de início e a hora da confirmação. Só a escala com datas tem o último dia, e
-- ele não vem antes do primeiro.
ALTER TABLE "escalas" ADD CONSTRAINT "escalas_confirmada_check"
  CHECK ("status" = 'RASCUNHO' OR ("vigente_desde" IS NOT NULL AND "confirmado_em" IS NOT NULL));
ALTER TABLE "escalas" ADD CONSTRAINT "escalas_vigente_ate_check"
  CHECK ("vigente_ate" IS NULL OR ("tipo" = 'DATAS' AND "vigente_ate" >= "vigente_desde"));

-- O plantão tem o dia da semana (1, segunda, a 7, domingo, o ISODOW do PostgreSQL) ou a data, nunca os dois, e
-- os horários da linha no formato HH:mm, como os dos turnos.
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_dia_da_semana_check" CHECK ("dia_da_semana" BETWEEN 1 AND 7);
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_dia_check" CHECK (("dia_da_semana" IS NULL) <> ("data" IS NULL));
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_inicio_check" CHECK ("inicio" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
ALTER TABLE "plantoes" ADD CONSTRAINT "plantoes_fim_check" CHECK ("fim" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');

-- VINCULADA_EQUIPE aponta um plantão; NAO_VINCULADA, nenhum.
ALTER TABLE "resposta_vinculos" ADD CONSTRAINT "resposta_vinculos_plantao_check"
  CHECK (("status" = 'NAO_VINCULADA') = ("plantao_id" IS NULL));
