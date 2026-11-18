-- AlterTable
ALTER TABLE "matches" ADD COLUMN     "venueName" TEXT;

-- AlterTable
ALTER TABLE "tournaments" ADD COLUMN     "coverPhotoKey" TEXT,
ADD COLUMN     "venues" JSONB;
