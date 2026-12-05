-- CreateEnum
CREATE TYPE "InvitePurpose" AS ENUM ('GENERAL', 'SYNTHETIC', 'PILOT_TESTER');

-- AlterTable
ALTER TABLE "BetaInvite" ADD COLUMN     "purpose" "InvitePurpose" NOT NULL DEFAULT 'GENERAL';

-- CreateTable
CREATE TABLE "PilotTesterRegistration" (
    "id" TEXT NOT NULL,
    "inviteId" TEXT NOT NULL,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PilotTesterRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PilotTesterRegistration_inviteId_key" ON "PilotTesterRegistration"("inviteId");

-- CreateIndex
CREATE INDEX "BetaInvite_purpose_idx" ON "BetaInvite"("purpose");

-- AddForeignKey
ALTER TABLE "PilotTesterRegistration" ADD CONSTRAINT "PilotTesterRegistration_inviteId_fkey" FOREIGN KEY ("inviteId") REFERENCES "BetaInvite"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
