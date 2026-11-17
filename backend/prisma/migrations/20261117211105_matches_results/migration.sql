-- CreateEnum
CREATE TYPE "MatchOutcome" AS ENUM ('NORMAL', 'WO', 'RETIRO');

-- CreateEnum
CREATE TYPE "MatchLogAction" AS ENUM ('CARGA', 'CORRECCION', 'WO', 'ANULACION', 'PROGRAMACION', 'ESTADO');

-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "isAutomatic" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "outcome" "MatchOutcome",
ADD COLUMN     "outcomeNote" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "tiebreakA" INTEGER,
ADD COLUMN     "tiebreakB" INTEGER;

-- AlterTable
ALTER TABLE "tournament_players" ADD COLUMN     "withdrawReason" TEXT,
ADD COLUMN     "withdrawnAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "match_result_logs" (
    "id" SERIAL NOT NULL,
    "matchId" INTEGER NOT NULL,
    "userId" INTEGER,
    "action" "MatchLogAction" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "match_result_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "standing_tiebreaks" (
    "id" SERIAL NOT NULL,
    "phaseId" INTEGER NOT NULL,
    "groupId" INTEGER,
    "playerIds" INTEGER[],
    "note" TEXT NOT NULL,
    "createdById" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "standing_tiebreaks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "match_result_logs_matchId_idx" ON "match_result_logs"("matchId");

-- CreateIndex
CREATE INDEX "standing_tiebreaks_phaseId_idx" ON "standing_tiebreaks"("phaseId");

-- AddForeignKey
ALTER TABLE "match_result_logs" ADD CONSTRAINT "match_result_logs_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_result_logs" ADD CONSTRAINT "match_result_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "standing_tiebreaks" ADD CONSTRAINT "standing_tiebreaks_phaseId_fkey" FOREIGN KEY ("phaseId") REFERENCES "phases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "standing_tiebreaks" ADD CONSTRAINT "standing_tiebreaks_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "standing_tiebreaks" ADD CONSTRAINT "standing_tiebreaks_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
