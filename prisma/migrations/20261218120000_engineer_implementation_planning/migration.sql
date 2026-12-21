-- 2026-12-18 (keputusan user): langkah "Penjadwalan" di Implementation, tepat setelah "Handover dari PoC". Saat Selesai,
-- tanggal selesainya jadi batas timer pengerjaan engineer (`EngineerJob.dueDate`, diisi aplikasi). Tanpa perubahan struktur.
-- Implementation yang masih berjalan & belum punya langkah ini mendapat langkah Penjadwalan kosong setelah Handover; langkah
-- sesudahnya bergeser satu. Pekerjaan yang sudah Selesai / Dibatalkan tidak diubah. Batas timer lama (dari tanggal kirim)
-- dibiarkan sampai Penjadwalan diisi.

CREATE TEMP TABLE "_plan_jobs" AS
SELECT
  j."id",
  COALESCE((SELECT s."sortOrder" FROM "EngineerJobStep" AS s WHERE s."jobId" = j."id" AND s."code" = 'POC_HANDOVER'), -1) + 1 AS "position"
FROM "EngineerJob" AS j
WHERE j."type" = 'IMPLEMENTATION' AND j."status" IN ('REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'REVIEW')
  AND NOT EXISTS (SELECT 1 FROM "EngineerJobStep" AS s WHERE s."jobId" = j."id" AND s."code" = 'PLANNING');

-- Langkah setelah Handover bergeser satu.
UPDATE "EngineerJobStep" AS s
SET "sortOrder" = s."sortOrder" + 1
FROM "_plan_jobs" AS p
WHERE s."jobId" = p."id" AND s."sortOrder" >= p."position";

INSERT INTO "EngineerJobStep" ("id", "jobId", "sortOrder", "code", "status")
SELECT 'mig_pln_' || p."id", p."id", p."position", 'PLANNING', 'PENDING'
FROM "_plan_jobs" AS p;

DROP TABLE "_plan_jobs";
