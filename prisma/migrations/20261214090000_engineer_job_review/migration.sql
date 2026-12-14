-- 2026-12-14: pekerjaan engineer diperiksa dulu sebelum Selesai / Gagal (approval ENGINEER_JOB, default Ko Yosep). Hanya
-- nilai enum baru & kolom; Approval Flow-nya dibuat di migrasi berikutnya (nilai enum baru belum boleh dipakai di
-- transaksi yang sama). Pekerjaan yang sudah Selesai tidak berubah.

-- AlterEnum
ALTER TYPE "ApprovalModule" ADD VALUE 'ENGINEER_JOB';

-- AlterEnum
ALTER TYPE "EngineerJobStatus" ADD VALUE 'REVIEW' BEFORE 'DONE';

-- AlterTable
ALTER TABLE "EngineerJob" ADD COLUMN "submittedAt" TIMESTAMP(3);
