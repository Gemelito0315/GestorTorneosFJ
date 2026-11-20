-- CreateEnum
CREATE TYPE "CheckInStatus" AS ENUM ('PENDIENTE', 'PRESENTE', 'AUSENTE');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PAGADO', 'PENDIENTE');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('EFECTIVO', 'TRANSFERENCIA', 'NEQUI', 'DAVIPLATA', 'OTRO');

-- CreateEnum
CREATE TYPE "EnrollmentLogAction" AS ENUM ('CHECK_IN', 'CIERRE_CHECK_IN', 'REAPERTURA_CHECK_IN', 'LLEGADA_TARDE', 'REEMPLAZO', 'AGREGADO_A_GRUPO', 'CAMBIO_TURNO', 'RESORTEO', 'PAGO');

-- AlterTable
ALTER TABLE "group_players" ADD COLUMN     "movedAt" TIMESTAMP(3),
ADD COLUMN     "movedToShiftId" INTEGER;

-- AlterTable
ALTER TABLE "tournament_players" ADD COLUMN     "checkInStatus" "CheckInStatus" NOT NULL DEFAULT 'PENDIENTE',
ADD COLUMN     "checkedInAt" TIMESTAMP(3),
ADD COLUMN     "checkedInById" INTEGER,
ADD COLUMN     "paidAmount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "paidAt" TIMESTAMP(3),
ADD COLUMN     "paymentMethod" "PaymentMethod",
ADD COLUMN     "paymentNote" TEXT,
ADD COLUMN     "paymentRecordedById" INTEGER,
ADD COLUMN     "paymentStatus" "PaymentStatus" NOT NULL DEFAULT 'PAGADO';

-- AlterTable
ALTER TABLE "tournament_shifts" ADD COLUMN     "checkInClosedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "tournaments" ADD COLUMN     "entryFee" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "enrollment_logs" (
    "id" SERIAL NOT NULL,
    "tournamentId" INTEGER NOT NULL,
    "tournamentPlayerId" INTEGER,
    "playerName" TEXT,
    "userId" INTEGER,
    "action" "EnrollmentLogAction" NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "enrollment_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "enrollment_logs_tournamentId_idx" ON "enrollment_logs"("tournamentId");

-- CreateIndex
CREATE INDEX "enrollment_logs_tournamentPlayerId_idx" ON "enrollment_logs"("tournamentPlayerId");

-- AddForeignKey
ALTER TABLE "tournament_players" ADD CONSTRAINT "tournament_players_checkedInById_fkey" FOREIGN KEY ("checkedInById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tournament_players" ADD CONSTRAINT "tournament_players_paymentRecordedById_fkey" FOREIGN KEY ("paymentRecordedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "group_players" ADD CONSTRAINT "group_players_movedToShiftId_fkey" FOREIGN KEY ("movedToShiftId") REFERENCES "tournament_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_logs" ADD CONSTRAINT "enrollment_logs_tournamentId_fkey" FOREIGN KEY ("tournamentId") REFERENCES "tournaments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_logs" ADD CONSTRAINT "enrollment_logs_tournamentPlayerId_fkey" FOREIGN KEY ("tournamentPlayerId") REFERENCES "tournament_players"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enrollment_logs" ADD CONSTRAINT "enrollment_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Datos existentes: quien ya está en un grupo, o en un torneo con fixture y sin turnos, ya "se presentó"
UPDATE "tournament_players" tp SET "checkInStatus" = 'PRESENTE'
WHERE EXISTS (SELECT 1 FROM "group_players" gp WHERE gp."tournamentPlayerId" = tp.id)
   OR EXISTS (
     SELECT 1 FROM "tournaments" t
     WHERE t.id = tp."tournamentId" AND t."fixtureGeneratedAt" IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM "tournament_shifts" s WHERE s."tournamentId" = t.id)
   );
