-- Cada avaliação guarda os limites de nota com que nasceu (ticket 35): mudar um limite nas configurações não muda
-- a classificação de uma avaliação já começada, nem a de cada nota dela no detalhe.

-- AlterTable: as colunas entram vazias, são preenchidas nas avaliações que já existem e só então viram obrigatórias.
ALTER TABLE "respostas"
  ADD COLUMN "nps_limite_baixa" SMALLINT,
  ADD COLUMN "nps_limite_baixissima" SMALLINT,
  ADD COLUMN "escala_limite_baixa" SMALLINT,
  ADD COLUMN "escala_limite_baixissima" SMALLINT;

-- As avaliações antigas recebem os limites gravados nas configurações, com o padrão na chave que falta ou que não
-- tem um número inteiro, como o `lerConfiguracoes`. A classificação gravada e o `atualizado_em` ficam como estão.
WITH numeros AS (
  -- O CASE garante a ordem: só o que é número vira número.
  SELECT "chave", CASE WHEN jsonb_typeof("valor") = 'number' THEN "valor"::numeric END AS "valor"
  FROM "configuracoes"
), limites AS (
  SELECT
    coalesce(max("valor") FILTER (WHERE "chave" = 'nps_limite_baixa'), 6) AS "nps_baixa",
    coalesce(max("valor") FILTER (WHERE "chave" = 'nps_limite_baixissima'), 2) AS "nps_baixissima",
    coalesce(max("valor") FILTER (WHERE "chave" = 'escala_limite_baixa'), 3) AS "escala_baixa",
    coalesce(max("valor") FILTER (WHERE "chave" = 'escala_limite_baixissima'), 1) AS "escala_baixissima"
  FROM numeros
  WHERE "valor" = trunc("valor")
)
UPDATE "respostas"
SET "nps_limite_baixa" = limites."nps_baixa",
    "nps_limite_baixissima" = limites."nps_baixissima",
    "escala_limite_baixa" = limites."escala_baixa",
    "escala_limite_baixissima" = limites."escala_baixissima"
FROM limites;

ALTER TABLE "respostas"
  ALTER COLUMN "nps_limite_baixa" SET NOT NULL,
  ALTER COLUMN "nps_limite_baixissima" SET NOT NULL,
  ALTER COLUMN "escala_limite_baixa" SET NOT NULL,
  ALTER COLUMN "escala_limite_baixissima" SET NOT NULL;
