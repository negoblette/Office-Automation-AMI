-- 2026-12-21 (revisi Sales #5): Brand, pembuat Database Item, tautan item opportunity → Database Item, dan target GP.
-- Hanya menambah kolom & baris; tidak ada data yang diubah nilainya atau dihapus.

-- Database Item: brand + siapa yang membuat (kini diisi semua sales).
ALTER TABLE "SalesCatalogItem" ADD COLUMN "brand" TEXT, ADD COLUMN "createdById" TEXT;
ALTER TABLE "SalesCatalogItem" ADD CONSTRAINT "SalesCatalogItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Pembuat item yang sudah ada dibaca dari AuditLog (setiap pembuatan item tercatat di sana).
UPDATE "SalesCatalogItem" c
SET "createdById" = a."userId"
FROM "AuditLog" a
WHERE a."entity" = 'SalesCatalogItem' AND a."action" = 'CREATE' AND a."entityId" = c."id" AND a."userId" IS NOT NULL;

-- Item opportunity: brand + tautan ke Database Item.
ALTER TABLE "SalesOpportunityItem" ADD COLUMN "brand" TEXT, ADD COLUMN "catalogItemId" TEXT;
CREATE INDEX "SalesOpportunityItem_catalogItemId_idx" ON "SalesOpportunityItem"("catalogItemId");
ALTER TABLE "SalesOpportunityItem" ADD CONSTRAINT "SalesOpportunityItem_catalogItemId_fkey" FOREIGN KEY ("catalogItemId") REFERENCES "SalesCatalogItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Barang di opportunity lama masuk ke Database Item (keputusan user 2026-12-21). Barang yang sama = nama DAN SKU sama tanpa
-- membedakan huruf besar/kecil; rinciannya dari pemakaian terakhir, pembuatnya = pembuat opportunity pertama yang memakainya.
INSERT INTO "SalesCatalogItem" ("id", "name", "sku", "category", "licenseTerm", "serviceProvider", "hardwareType", "vendorId", "createdById", "createdAt", "updatedAt")
SELECT
  gen_random_uuid()::text, latest."description", latest."sku", latest."category", latest."licenseTerm", latest."serviceProvider", latest."hardwareType",
  latest."vendorId", latest."firstCreatorId", CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT ON (LOWER(i."description"), LOWER(COALESCE(i."sku", '')))
    i."description", i."sku", i."category", i."licenseTerm", i."serviceProvider", i."hardwareType",
    -- Vendor yang sudah dihapus dari master tidak ikut.
    CASE WHEN v."deletedAt" IS NULL THEN i."vendorId" END AS "vendorId",
    FIRST_VALUE(o."createdById") OVER (PARTITION BY LOWER(i."description"), LOWER(COALESCE(i."sku", '')) ORDER BY o."createdAt", i."sortOrder") AS "firstCreatorId"
  FROM "SalesOpportunityItem" i
  JOIN "SalesOpportunity" o ON o."id" = i."opportunityId" AND o."deletedAt" IS NULL
  LEFT JOIN "Customer" v ON v."id" = i."vendorId"
  ORDER BY LOWER(i."description"), LOWER(COALESCE(i."sku", '')), o."updatedAt" DESC, i."sortOrder"
) latest
WHERE NOT EXISTS (
  SELECT 1 FROM "SalesCatalogItem" c
  WHERE c."deletedAt" IS NULL AND LOWER(c."name") = LOWER(latest."description") AND LOWER(COALESCE(c."sku", '')) = LOWER(COALESCE(latest."sku", ''))
);

UPDATE "SalesOpportunityItem" i
SET "catalogItemId" = c."id"
FROM "SalesCatalogItem" c
WHERE c."deletedAt" IS NULL AND LOWER(c."name") = LOWER(i."description") AND LOWER(COALESCE(c."sku", '')) = LOWER(COALESCE(i."sku", ''));

-- Target GP di samping target revenue; semua target yang sudah ada = target revenue.
CREATE TYPE "SalesTargetKind" AS ENUM ('REVENUE', 'GROSS_PROFIT');
ALTER TABLE "SalesTarget" ADD COLUMN "kind" "SalesTargetKind" NOT NULL DEFAULT 'REVENUE';
DROP INDEX "SalesTarget_userId_year_quarter_key";
CREATE UNIQUE INDEX "SalesTarget_userId_year_quarter_kind_key" ON "SalesTarget"("userId", "year", "quarter", "kind");
