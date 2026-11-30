-- 2026-11-30 (permintaan user): Planning Overtime — engineer mengajukan rencana lembur (rentang tanggal, jam rencana,
-- customer + project, rencana pekerjaan) lewat approval modul OVERTIME_PLAN. Opsional; sesi Overtime bisa dihubungkan ke
-- planning yang disetujui (`Overtime.planId`). Data lama tidak berubah. Approval Flow-nya dibuat di migrasi berikutnya
-- (nilai enum baru belum boleh dipakai di transaksi yang sama).

-- AlterEnum
ALTER TYPE "ApprovalModule" ADD VALUE 'OVERTIME_PLAN';

-- AlterTable
ALTER TABLE "Overtime" ADD COLUMN     "planId" TEXT;

-- CreateTable
CREATE TABLE "OvertimePlan" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "activity" TEXT NOT NULL,
    "status" "RequestStatus" NOT NULL DEFAULT 'PENDING',
    "approvedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OvertimePlan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OvertimePlan_number_key" ON "OvertimePlan"("number");

-- CreateIndex
CREATE INDEX "OvertimePlan_employeeId_startDate_idx" ON "OvertimePlan"("employeeId", "startDate");

-- CreateIndex
CREATE INDEX "Overtime_planId_idx" ON "Overtime"("planId");

-- AddForeignKey
ALTER TABLE "Overtime" ADD CONSTRAINT "Overtime_planId_fkey" FOREIGN KEY ("planId") REFERENCES "OvertimePlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimePlan" ADD CONSTRAINT "OvertimePlan_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimePlan" ADD CONSTRAINT "OvertimePlan_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OvertimePlan" ADD CONSTRAINT "OvertimePlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
