-- 2026-12-04 (permintaan user): COGS per termin bisa diatur (mis. vendor minta bayar penuh di muka). null = COGS item dibagi
-- sebanding nominal termin (perilaku sebelumnya), jadi data lama tidak berubah.

-- AlterTable
ALTER TABLE "SalesPaymentTerm" ADD COLUMN     "cogsAmount" BIGINT;
