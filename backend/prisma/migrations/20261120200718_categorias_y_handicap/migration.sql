-- CreateEnum
CREATE TYPE "PlayerCategory" AS ENUM ('ESPECIAL', 'TERCERA', 'SEGUNDA', 'SEGUNDA_ASCENSO', 'PRIMERA', 'ELITE');

-- AlterTable
ALTER TABLE "players" ADD COLUMN     "category" "PlayerCategory";

-- AlterTable
ALTER TABLE "tournament_players" ADD COLUMN     "category" "PlayerCategory";

-- AlterTable
ALTER TABLE "tournaments" ADD COLUMN     "categoryDistances" JSONB;

-- CreateIndex
CREATE INDEX "players_category_idx" ON "players"("category");

-- Torneos con hándicap ya creados: la tabla de distancias por defecto (+2 por categoría).
-- Sus inscripciones sin categoría conservan la distancia que tenían.
UPDATE "tournaments"
SET "categoryDistances" = '{"ESPECIAL":18,"TERCERA":20,"SEGUNDA":22,"SEGUNDA_ASCENSO":24,"PRIMERA":26,"ELITE":28}'::jsonb
WHERE ("config"->'rules'->>'handicap')::boolean IS TRUE;
