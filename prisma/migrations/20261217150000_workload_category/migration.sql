-- Workload Tahap 2 (2026-12-17): kategori agenda, diatur Admin di Setting → Engineer. Agenda tidak menyimpan kategorinya;
-- kategori dihitung saat halaman Workload dibuka (kata di judul atau warna agenda Google), jadi aturan baru langsung berlaku.

-- CreateTable
CREATE TABLE "WorkloadCategory" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keywords" TEXT[],
    "colorIds" TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WorkloadCategory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkloadCategory_name_key" ON "WorkloadCategory"("name");
