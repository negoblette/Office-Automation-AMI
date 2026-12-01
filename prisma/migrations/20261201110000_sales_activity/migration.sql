-- 2026-12-01 (Portal Sales Tahap 4): Aktivitas sales (telepon, meeting, kunjungan, email, demo) ke customer, opsional
-- terhubung ke contact & opportunity. Status Rencana / Selesai (dengan hasil) / Batal. Data lama tidak berubah.

-- CreateEnum
CREATE TYPE "SalesActivityType" AS ENUM ('CALL', 'MEETING', 'VISIT', 'EMAIL', 'DEMO', 'OTHER');

-- CreateEnum
CREATE TYPE "SalesActivityStatus" AS ENUM ('PLANNED', 'DONE', 'CANCELLED');

-- CreateTable
CREATE TABLE "SalesActivity" (
    "id" TEXT NOT NULL,
    "type" "SalesActivityType" NOT NULL,
    "subject" TEXT NOT NULL,
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "status" "SalesActivityStatus" NOT NULL DEFAULT 'PLANNED',
    "customerId" TEXT NOT NULL,
    "contactId" TEXT,
    "opportunityId" TEXT,
    "ownerId" TEXT NOT NULL,
    "notes" TEXT,
    "result" TEXT,
    "completedAt" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalesActivity_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesActivity_ownerId_scheduledAt_idx" ON "SalesActivity"("ownerId", "scheduledAt");

-- CreateIndex
CREATE INDEX "SalesActivity_status_scheduledAt_idx" ON "SalesActivity"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "SalesActivity_contactId_idx" ON "SalesActivity"("contactId");

-- CreateIndex
CREATE INDEX "SalesActivity_opportunityId_idx" ON "SalesActivity"("opportunityId");

-- CreateIndex
CREATE INDEX "SalesActivity_customerId_idx" ON "SalesActivity"("customerId");

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "SalesContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesActivity" ADD CONSTRAINT "SalesActivity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

