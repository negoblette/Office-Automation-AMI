-- 2026-12-02 (revisi Portal Sales, permintaan user):
-- - Item opportunity: jenis (Hardware / License tahunan-lifetime / Warranty / Services Local-External AMI / Lainnya), jenis
--   hardware, distributor/vendor, harga beli per unit (COGS), dan cara bayar per item (penuh / cicil).
-- - Termin pembayaran sekarang per item dengan tanggal bebas (sebelumnya per tahun / kuartal untuk seluruh opportunity).
-- Data lama: termin tahun/kuartal diubah ke tanggal awal periodenya (Q2 2027 → 1 Apr 2027; setahun penuh → 1 Jan);
-- opportunity dengan tepat satu item → termin lamanya dipasangkan ke item itu (cara bayar = cicil). Opportunity dengan
-- beberapa item → termin lama tetap tersimpan tanpa item (`itemId` null) dan tampil sebagai "termin lama" sampai diubah.

-- CreateEnum
CREATE TYPE "SalesItemCategory" AS ENUM ('HARDWARE', 'LICENSE', 'WARRANTY', 'SERVICE', 'OTHER');

-- CreateEnum
CREATE TYPE "SalesLicenseTerm" AS ENUM ('YEARLY', 'LIFETIME');

-- CreateEnum
CREATE TYPE "SalesServiceProvider" AS ENUM ('LOCAL_AMI', 'EXTERNAL_AMI');

-- CreateEnum
CREATE TYPE "SalesPaymentMode" AS ENUM ('FULL', 'INSTALLMENT');

-- AlterTable
ALTER TABLE "SalesOpportunityItem" ADD COLUMN     "category" "SalesItemCategory" NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "hardwareType" TEXT,
ADD COLUMN     "licenseTerm" "SalesLicenseTerm",
ADD COLUMN     "paymentMode" "SalesPaymentMode" NOT NULL DEFAULT 'FULL',
ADD COLUMN     "serviceProvider" "SalesServiceProvider",
ADD COLUMN     "unitCost" BIGINT,
ADD COLUMN     "vendor" TEXT;

-- AlterTable (kolom baru dulu, data lama dikonversi, baru kolom lama dibuang)
ALTER TABLE "SalesPaymentTerm" ADD COLUMN     "dueDate" DATE,
ADD COLUMN     "itemId" TEXT;

UPDATE "SalesPaymentTerm" SET "dueDate" = make_date("year", COALESCE("quarter" * 3 - 2, 1), 1);

UPDATE "SalesPaymentTerm" AS t
SET "itemId" = i."id"
FROM "SalesOpportunityItem" AS i
WHERE i."opportunityId" = t."opportunityId"
  AND (SELECT count(*) FROM "SalesOpportunityItem" AS x WHERE x."opportunityId" = t."opportunityId") = 1;

UPDATE "SalesOpportunityItem" AS i
SET "paymentMode" = 'INSTALLMENT'
WHERE EXISTS (SELECT 1 FROM "SalesPaymentTerm" AS t WHERE t."itemId" = i."id");

ALTER TABLE "SalesPaymentTerm" ALTER COLUMN "dueDate" SET NOT NULL,
DROP COLUMN "quarter",
DROP COLUMN "year";

-- CreateIndex
CREATE INDEX "SalesPaymentTerm_itemId_idx" ON "SalesPaymentTerm"("itemId");

-- CreateIndex
CREATE INDEX "SalesPaymentTerm_dueDate_idx" ON "SalesPaymentTerm"("dueDate");

-- AddForeignKey
ALTER TABLE "SalesPaymentTerm" ADD CONSTRAINT "SalesPaymentTerm_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "SalesOpportunityItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
