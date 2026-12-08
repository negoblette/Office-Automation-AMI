-- Hapus peminjaman unit & penerimaan barang oleh Admin (2026-12-08, membersihkan data uji coba di produksi): soft delete.
-- Approval milik peminjaman yang dihapus disembunyikan lewat ApprovalRequest.entityDeletedAt. Tidak ada data yang diubah.

-- AlterTable
ALTER TABLE "ApprovalRequest" ADD COLUMN     "entityDeletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "DemoLoan" ADD COLUMN     "deletedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "GoodsReceipt" ADD COLUMN     "deletedAt" TIMESTAMP(3);
