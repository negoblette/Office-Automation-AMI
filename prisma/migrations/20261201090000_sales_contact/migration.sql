-- 2026-12-01 (Portal Sales Tahap 2): Contact — orang di perusahaan customer (master Customer yang sudah ada) yang
-- dihubungi sales. Pemilik = akun sales (staf melihat miliknya, Kepala Divisi Sales & Admin melihat semua). Data lama tidak berubah.
-- CreateTable
CREATE TABLE "SalesContact" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "position" TEXT,
    "department" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalesContact_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SalesContact_ownerId_deletedAt_idx" ON "SalesContact"("ownerId", "deletedAt");

-- CreateIndex
CREATE INDEX "SalesContact_customerId_idx" ON "SalesContact"("customerId");

-- AddForeignKey
ALTER TABLE "SalesContact" ADD CONSTRAINT "SalesContact_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesContact" ADD CONSTRAINT "SalesContact_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesContact" ADD CONSTRAINT "SalesContact_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

