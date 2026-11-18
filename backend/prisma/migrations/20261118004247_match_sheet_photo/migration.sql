-- AlterEnum
ALTER TYPE "MatchLogAction" ADD VALUE 'FOTO';

-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "sheetPhotoKey" TEXT;
