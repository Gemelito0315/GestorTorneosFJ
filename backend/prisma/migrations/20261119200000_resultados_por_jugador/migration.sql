-- Entradas por jugador, entrada de la mayor serie y quién salió con la blanca.
-- Plan: docs/plan-torneos-grandes.md (PR 1).

-- AlterTable: columnas nuevas (todas opcionales)
ALTER TABLE "matches"
  ADD COLUMN "inningsA" INTEGER,
  ADD COLUMN "inningsB" INTEGER,
  ADD COLUMN "highRunInningA" INTEGER,
  ADD COLUMN "highRunInningB" INTEGER,
  ADD COLUMN "breakSide" "MatchSide";

-- Antes se cargaban las mismas entradas para los dos jugadores: copiarlas a cada lado
-- conserva exactamente los promedios actuales.
UPDATE "matches" SET "inningsA" = "innings", "inningsB" = "innings" WHERE "innings" IS NOT NULL;

-- La columna compartida ya no se usa
ALTER TABLE "matches" DROP COLUMN "innings";
