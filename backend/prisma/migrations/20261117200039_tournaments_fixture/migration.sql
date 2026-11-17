-- Torneos: estado PROGRAMADO, fixture con MatchSlot (origen de cada lado) en lugar de
-- nextMatchId/nextMatchSlot, rondas en Match y reglas por fase en Phase.settings.
-- (Al crearse esta migración no había partidas con nextMatchId, así que no se pierde nada.)
/*
  Warnings:

  - You are about to drop the column `nextMatchId` on the `matches` table. All the data in the column will be lost.
  - You are about to drop the column `nextMatchSlot` on the `matches` table. All the data in the column will be lost.
  - Added the required column `settings` to the `phases` table without a default value. This is not possible if the table is not empty.

*/
-- CreateEnum
CREATE TYPE "MatchSide" AS ENUM ('A', 'B');

-- CreateEnum
CREATE TYPE "SlotSourceType" AS ENUM ('PLAYER', 'GROUP_POSITION', 'STANDING', 'QUALIFIER', 'MATCH_WINNER', 'MATCH_LOSER');

-- AlterEnum
ALTER TYPE "TournamentStatus" ADD VALUE 'PROGRAMADO';

-- DropForeignKey
ALTER TABLE "matches" DROP CONSTRAINT "matches_nextMatchId_fkey";

-- DropIndex
DROP INDEX "matches_nextMatchId_nextMatchSlot_key";

-- AlterTable
ALTER TABLE "matches" DROP COLUMN "nextMatchId",
DROP COLUMN "nextMatchSlot",
ADD COLUMN     "leg" INTEGER,
ADD COLUMN     "round" INTEGER,
ADD COLUMN     "roundName" TEXT;

-- AlterTable (con valor por defecto temporal para filas existentes; después se quita)
ALTER TABLE "phases" ADD COLUMN     "settings" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "phases" ALTER COLUMN "settings" DROP DEFAULT;

-- AlterTable
ALTER TABLE "tournaments" ADD COLUMN     "fixtureGeneratedAt" TIMESTAMP(3);

-- DropEnum
DROP TYPE "MatchSlot";

-- CreateTable
CREATE TABLE "match_slots" (
    "id" SERIAL NOT NULL,
    "matchId" INTEGER NOT NULL,
    "side" "MatchSide" NOT NULL,
    "sourceType" "SlotSourceType" NOT NULL,
    "sourcePhaseId" INTEGER,
    "sourceGroupId" INTEGER,
    "sourceMatchId" INTEGER,
    "position" INTEGER,
    "rank" INTEGER,
    "label" TEXT NOT NULL,

    CONSTRAINT "match_slots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "match_slots_sourceMatchId_idx" ON "match_slots"("sourceMatchId");

-- CreateIndex
CREATE INDEX "match_slots_sourceGroupId_idx" ON "match_slots"("sourceGroupId");

-- CreateIndex
CREATE INDEX "match_slots_sourcePhaseId_idx" ON "match_slots"("sourcePhaseId");

-- CreateIndex
CREATE UNIQUE INDEX "match_slots_matchId_side_key" ON "match_slots"("matchId", "side");

-- AddForeignKey
ALTER TABLE "match_slots" ADD CONSTRAINT "match_slots_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_slots" ADD CONSTRAINT "match_slots_sourcePhaseId_fkey" FOREIGN KEY ("sourcePhaseId") REFERENCES "phases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_slots" ADD CONSTRAINT "match_slots_sourceGroupId_fkey" FOREIGN KEY ("sourceGroupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_slots" ADD CONSTRAINT "match_slots_sourceMatchId_fkey" FOREIGN KEY ("sourceMatchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
