-- AlterTable
ALTER TABLE "groups" ADD COLUMN     "number" INTEGER,
ADD COLUMN     "shiftId" INTEGER,
ADD COLUMN     "tableNumber" INTEGER,
ADD COLUMN     "venueName" TEXT;

-- AlterTable
ALTER TABLE "tournament_players" ADD COLUMN     "shiftId" INTEGER;

-- CreateTable
CREATE TABLE "tournament_shifts" (
    "id" SERIAL NOT NULL,
    "tournamentId" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "tables" JSONB NOT NULL,
    "groupsDrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tournament_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "tournament_shifts_tournamentId_idx" ON "tournament_shifts"("tournamentId");

-- CreateIndex
CREATE INDEX "groups_shiftId_idx" ON "groups"("shiftId");

-- CreateIndex
CREATE INDEX "tournament_players_shiftId_idx" ON "tournament_players"("shiftId");

-- AddForeignKey
ALTER TABLE "tournament_players" ADD CONSTRAINT "tournament_players_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "tournament_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "groups" ADD CONSTRAINT "groups_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "tournament_shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_shifts" ADD CONSTRAINT "tournament_shifts_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;
