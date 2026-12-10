-- 2026-12-10 (revisi Sales #4): Database Item (master barang / jasa Portal Sales), diisi Admin. Data lama tidak berubah.

-- CreateTable
CREATE TABLE "SalesCatalogItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sku" TEXT,
    "category" "SalesItemCategory" NOT NULL,
    "licenseTerm" "SalesLicenseTerm",
    "serviceProvider" "SalesServiceProvider",
    "hardwareType" TEXT,
    "vendorId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalesCatalogItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesCatalogItem_deletedAt_name_idx" ON "SalesCatalogItem"("deletedAt", "name");

-- AddForeignKey
ALTER TABLE "SalesCatalogItem" ADD CONSTRAINT "SalesCatalogItem_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
