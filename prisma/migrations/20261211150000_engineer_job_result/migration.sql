-- 2026-12-11: tender & PoC bisa dinyatakan gagal di langkah mana pun, dan tender punya hasil akhir (lolos teknis / gagal).
-- Hanya menambah satu nilai status langkah dan mengganti nama; data lama tidak berubah.

-- AlterEnum
ALTER TYPE "EngineerJobStepStatus" ADD VALUE 'FAILED';

-- RenameEnum
ALTER TYPE "PocResult" RENAME TO "EngineerJobResult";

-- RenameColumn
ALTER TABLE "EngineerJob" RENAME COLUMN "pocResult" TO "result";
