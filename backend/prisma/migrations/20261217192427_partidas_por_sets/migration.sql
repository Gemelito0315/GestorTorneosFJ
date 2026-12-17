-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "setTiebreakAction" TEXT,
ADD COLUMN     "setsA" INTEGER,
ADD COLUMN     "setsB" INTEGER;

-- CreateTable
CREATE TABLE "match_sets" (
    "id" SERIAL NOT NULL,
    "matchId" INTEGER NOT NULL,
    "setNumber" INTEGER NOT NULL,
    "breakSide" "MatchSide" NOT NULL,
    "caromsA" INTEGER NOT NULL,
    "caromsB" INTEGER NOT NULL,
    "inningsA" INTEGER NOT NULL,
    "inningsB" INTEGER NOT NULL,
    "highRunA" INTEGER NOT NULL,
    "highRunB" INTEGER NOT NULL,
    "highRunInningA" INTEGER,
    "highRunInningB" INTEGER,
    "tiebreakA" INTEGER,
    "tiebreakB" INTEGER,
    "winnerId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "match_sets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "match_sets_matchId_idx" ON "match_sets"("matchId");

-- CreateIndex
CREATE UNIQUE INDEX "match_sets_matchId_setNumber_key" ON "match_sets"("matchId", "setNumber");

-- AddForeignKey
ALTER TABLE "match_sets" ADD CONSTRAINT "match_sets_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "match_sets" ADD CONSTRAINT "match_sets_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "players"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
