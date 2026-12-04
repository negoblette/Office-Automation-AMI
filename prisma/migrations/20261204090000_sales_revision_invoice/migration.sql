-- 2026-12-04 (revisi Portal Sales #2, permintaan user):
-- - Master Customer diberi label perusahaan (Customer / Distributor / Vendor / Principal, boleh lebih dari satu).
-- - Item opportunity: SKU, vendor dari master Customer (sebelumnya teks bebas), cara bayar boleh belum diatur (null),
--   tanggal termin boleh kosong.
-- - Opportunity: nomor SO (opsional) dan tanggal invoice (menu Pending Invoice; sudah di-invoice → dihitung revenue).
-- Data lama: semua perusahaan berlabel Customer; nama vendor teks bebas dipindah ke master (perusahaan yang namanya sama,
-- tanpa membedakan huruf besar/kecil, dipakai & diberi label Vendor; yang belum ada dibuat baru berlabel Vendor).

-- CreateEnum
CREATE TYPE "CompanyRole" AS ENUM ('CUSTOMER', 'DISTRIBUTOR', 'VENDOR', 'PRINCIPAL');

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "roles" "CompanyRole"[] DEFAULT ARRAY['CUSTOMER']::"CompanyRole"[];
UPDATE "Customer" SET "roles" = ARRAY['CUSTOMER']::"CompanyRole"[] WHERE "roles" IS NULL;

-- AlterTable
ALTER TABLE "SalesOpportunity" ADD COLUMN     "invoicedAt" DATE,
ADD COLUMN     "invoicedById" TEXT,
ADD COLUMN     "salesOrderNo" TEXT;

-- AlterTable (vendor teks → vendorId; kolom teks dibuang setelah dipindah)
ALTER TABLE "SalesOpportunityItem" ADD COLUMN     "sku" TEXT,
ADD COLUMN     "vendorId" TEXT,
ALTER COLUMN "paymentMode" DROP NOT NULL,
ALTER COLUMN "paymentMode" DROP DEFAULT;

-- Vendor yang belum ada di master → perusahaan baru berlabel Vendor (satu per nama, huruf besar/kecil diabaikan).
INSERT INTO "Customer" ("id", "name", "roles", "createdAt")
SELECT 'cv' || md5(v.key), v.name, ARRAY['VENDOR']::"CompanyRole"[], CURRENT_TIMESTAMP
FROM (
  -- Penulisan yang dipakai: urutan "C" mendahulukan huruf besar ("PT Abc" sebelum "pt abc").
  SELECT lower(btrim("vendor")) AS key, min(btrim("vendor") COLLATE "C") AS name
  FROM "SalesOpportunityItem"
  WHERE "vendor" IS NOT NULL AND btrim("vendor") <> ''
  GROUP BY lower(btrim("vendor"))
) AS v
WHERE NOT EXISTS (SELECT 1 FROM "Customer" AS c WHERE lower(c."name") = v.key);

UPDATE "SalesOpportunityItem" AS i
SET "vendorId" = c."id"
FROM "Customer" AS c
WHERE i."vendor" IS NOT NULL AND lower(c."name") = lower(btrim(i."vendor"));

-- Perusahaan yang dipakai sebagai vendor diberi label Vendor.
UPDATE "Customer" AS c
SET "roles" = array_append(c."roles", 'VENDOR'::"CompanyRole")
WHERE NOT ('VENDOR'::"CompanyRole" = ANY (c."roles"))
  AND EXISTS (SELECT 1 FROM "SalesOpportunityItem" AS i WHERE i."vendorId" = c."id");

ALTER TABLE "SalesOpportunityItem" DROP COLUMN "vendor";

-- AlterTable
ALTER TABLE "SalesPaymentTerm" ALTER COLUMN "dueDate" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "SalesOpportunity_status_invoicedAt_idx" ON "SalesOpportunity"("status", "invoicedAt");

-- AddForeignKey
ALTER TABLE "SalesOpportunity" ADD CONSTRAINT "SalesOpportunity_invoicedById_fkey" FOREIGN KEY ("invoicedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunityItem" ADD CONSTRAINT "SalesOpportunityItem_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
