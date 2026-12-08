-- 2026-12-08: penyelesaian sebagian peminjaman unit yang Perlu Tindak Lanjut.
-- - DemoLoanRelease + DemoLoanReleaseItem: Operational memilih unit yang sudah kembali supaya bebas lebih dulu (mis.
--   dikembalikan ke distributor) tanpa menunggu unit lain; diverifikasi lewat approval engine (modul baru
--   DEMO_LOAN_RELEASE yang memakai Approval Flow DEMO_LOAN_RETURN). Disetujui → DemoLoanItem.releasedAt terisi.
-- - DemoLoanItem.resolvedNote / resolvedAt: hasil tindak lanjut bisa diisi per unit.
-- - DemoLoanPickup + DemoLoanItem.pickupId: pengambilan susulan unit yang masih di peminjam (HAF nomor sama, hanya
--   memuat unit pengambilan itu).
-- Hanya tabel, kolom (boleh kosong), dan nilai enum baru; data lama tidak berubah.

-- AlterEnum
ALTER TYPE "ApprovalModule" ADD VALUE 'DEMO_LOAN_RELEASE';

-- CreateEnum
CREATE TYPE "DemoLoanReleaseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- AlterTable
ALTER TABLE "DemoLoanItem" ADD COLUMN     "pickupId" TEXT,
ADD COLUMN     "releasedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "resolvedNote" TEXT;

-- CreateTable
CREATE TABLE "DemoLoanRelease" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "requesterId" TEXT NOT NULL,
    "note" TEXT,
    "status" "DemoLoanReleaseStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "DemoLoanRelease_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoLoanReleaseItem" (
    "id" TEXT NOT NULL,
    "releaseId" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,

    CONSTRAINT "DemoLoanReleaseItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoLoanPickup" (
    "id" TEXT NOT NULL,
    "loanId" TEXT NOT NULL,
    "pickupDate" DATE NOT NULL,
    "courierId" TEXT NOT NULL,
    "preparedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DemoLoanPickup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DemoLoanRelease_loanId_status_idx" ON "DemoLoanRelease"("loanId", "status");

-- CreateIndex
CREATE INDEX "DemoLoanReleaseItem_itemId_idx" ON "DemoLoanReleaseItem"("itemId");

-- CreateIndex
CREATE UNIQUE INDEX "DemoLoanReleaseItem_releaseId_itemId_key" ON "DemoLoanReleaseItem"("releaseId", "itemId");

-- CreateIndex
CREATE INDEX "DemoLoanPickup_loanId_idx" ON "DemoLoanPickup"("loanId");

-- AddForeignKey
ALTER TABLE "DemoLoanItem" ADD CONSTRAINT "DemoLoanItem_pickupId_fkey" FOREIGN KEY ("pickupId") REFERENCES "DemoLoanPickup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanRelease" ADD CONSTRAINT "DemoLoanRelease_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "DemoLoan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanRelease" ADD CONSTRAINT "DemoLoanRelease_requesterId_fkey" FOREIGN KEY ("requesterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanReleaseItem" ADD CONSTRAINT "DemoLoanReleaseItem_releaseId_fkey" FOREIGN KEY ("releaseId") REFERENCES "DemoLoanRelease"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanReleaseItem" ADD CONSTRAINT "DemoLoanReleaseItem_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "DemoLoanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanPickup" ADD CONSTRAINT "DemoLoanPickup_loanId_fkey" FOREIGN KEY ("loanId") REFERENCES "DemoLoan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanPickup" ADD CONSTRAINT "DemoLoanPickup_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DemoLoanPickup" ADD CONSTRAINT "DemoLoanPickup_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
