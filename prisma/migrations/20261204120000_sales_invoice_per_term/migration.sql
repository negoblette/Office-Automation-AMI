-- 2026-12-04 (revisi Portal Sales #3, permintaan user):
-- - Invoice per termin pembayaran (bukan per opportunity): tanda "sudah di-invoice" pindah ke SalesPaymentTerm, dan ke
--   SalesOpportunityItem untuk item yang belum punya termin (seluruh nilai item = satu tagihan).
-- - Sales process opportunity: New Customer / New Solution / Expansion / Renewal (data lama kosong).
-- Data lama: opportunity yang sudah ditandai di-invoice → termin tanpa tanggal / yang sudah jatuh tempo (≤ tanggal migrasi) &
-- item tanpa termin ikut ditandai dengan tanggal dan pembuat tanda yang sama. Termin yang jatuh tempo di masa depan (mis. 2027)
-- kembali ke Pending Invoice supaya tidak terhitung revenue di tanggal invoice lama. Lalu kolom invoice di opportunity dibuang.

-- CreateEnum
CREATE TYPE "SalesProcess" AS ENUM ('NEW_CUSTOMER', 'NEW_SOLUTION', 'EXPANSION', 'RENEWAL');

-- AlterTable
ALTER TABLE "SalesOpportunityItem" ADD COLUMN     "invoicedAt" DATE,
ADD COLUMN     "invoicedById" TEXT;

-- AlterTable
ALTER TABLE "SalesPaymentTerm" ADD COLUMN     "invoicedAt" DATE,
ADD COLUMN     "invoicedById" TEXT;

-- Pindahkan tanda invoice lama (per opportunity) ke termin & item tanpa termin.
UPDATE "SalesPaymentTerm" AS t
SET "invoicedAt" = o."invoicedAt", "invoicedById" = o."invoicedById"
FROM "SalesOpportunity" AS o
WHERE t."opportunityId" = o."id" AND o."invoicedAt" IS NOT NULL
  AND (t."dueDate" IS NULL OR t."dueDate" <= CURRENT_DATE);

UPDATE "SalesOpportunityItem" AS i
SET "invoicedAt" = o."invoicedAt", "invoicedById" = o."invoicedById"
FROM "SalesOpportunity" AS o
WHERE i."opportunityId" = o."id" AND o."invoicedAt" IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM "SalesPaymentTerm" AS t WHERE t."itemId" = i."id");

-- DropForeignKey
ALTER TABLE "SalesOpportunity" DROP CONSTRAINT "SalesOpportunity_invoicedById_fkey";

-- DropIndex
DROP INDEX "SalesOpportunity_status_invoicedAt_idx";

-- AlterTable
ALTER TABLE "SalesOpportunity" DROP COLUMN "invoicedAt",
DROP COLUMN "invoicedById",
ADD COLUMN     "salesProcess" "SalesProcess";

-- AddForeignKey
ALTER TABLE "SalesOpportunityItem" ADD CONSTRAINT "SalesOpportunityItem_invoicedById_fkey" FOREIGN KEY ("invoicedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPaymentTerm" ADD CONSTRAINT "SalesPaymentTerm_invoicedById_fkey" FOREIGN KEY ("invoicedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
