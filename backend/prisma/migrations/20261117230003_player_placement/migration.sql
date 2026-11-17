-- AlterTable
ALTER TABLE "tournament_players" ADD COLUMN     "placement" JSONB,
ADD COLUMN     "placementRank" INTEGER;
