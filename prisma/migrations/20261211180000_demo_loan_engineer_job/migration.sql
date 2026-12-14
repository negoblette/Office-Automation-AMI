-- 2026-12-11: peminjaman unit demo bisa diajukan dari pekerjaan PoC / Tender di Portal Engineer.
-- Hanya kolom penghubung (boleh kosong); peminjaman lama tidak berubah.

-- AlterTable
ALTER TABLE "DemoLoan" ADD COLUMN "engineerJobId" TEXT;

-- CreateIndex
CREATE INDEX "DemoLoan_engineerJobId_idx" ON "DemoLoan"("engineerJobId");

-- AddForeignKey
ALTER TABLE "DemoLoan" ADD CONSTRAINT "DemoLoan_engineerJobId_fkey" FOREIGN KEY ("engineerJobId") REFERENCES "EngineerJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;
