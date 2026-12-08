-- Pengembalian barang ke principal / distributor memakai Product Trial Form (2026-12-08): barang KELUAR dari AMI → PTF,
-- HAF hanya untuk barang masuk. Kolom nomor dibuat netral (`number`, seperti DemoLoan.number); data tidak diubah —
-- pengembalian lama tetap bernomor HAF sebagai riwayat, pengembalian baru bernomor PTF dari counter peminjaman.
ALTER TABLE "GoodsReturn" RENAME COLUMN "hafNumber" TO "number";

-- RenameIndex
ALTER INDEX "GoodsReturn_hafNumber_key" RENAME TO "GoodsReturn_number_key";
