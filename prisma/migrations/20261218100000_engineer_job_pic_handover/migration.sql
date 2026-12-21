-- 2026-12-18 (keputusan user): Portal Engineer — PIC pekerjaan (ditunjuk Kepala Divisi Engineer bersama timnya), rentang
-- tanggal Jadwal PoC, dan langkah pertama Implementation "Handover dari PoC" yang terisi otomatis dari kesimpulan PoC.
-- Data lama dirapikan supaya tidak ada yang tertahan: pekerjaan yang sudah ditugaskan diberi PIC = engineer pertama, dan
-- Implementation yang masih berjalan mendapat langkah Handover. Pekerjaan yang sudah Selesai / Dibatalkan tidak diubah.

-- AlterTable
ALTER TABLE "EngineerJob" ADD COLUMN     "picId" TEXT;

-- AlterTable
ALTER TABLE "EngineerJobStep" ADD COLUMN     "endDate" DATE;

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_picId_fkey" FOREIGN KEY ("picId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- 1. PIC pekerjaan lama = engineer yang paling dulu ditunjuk.
UPDATE "EngineerJob" AS j
SET "picId" = a."userId"
FROM (
  SELECT DISTINCT ON ("jobId") "jobId", "userId" FROM "EngineerJobAssignee" ORDER BY "jobId", "assignedAt", "userId"
) AS a
WHERE a."jobId" = j."id" AND j."picId" IS NULL;

-- 2. Implementation yang masih berjalan & belum punya langkah Handover.
CREATE TEMP TABLE "_impl_jobs" AS
SELECT j."id", j."opportunityId"
FROM "EngineerJob" AS j
WHERE j."type" = 'IMPLEMENTATION' AND j."status" IN ('REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'REVIEW')
  AND NOT EXISTS (SELECT 1 FROM "EngineerJobStep" AS s WHERE s."jobId" = j."id" AND s."code" = 'POC_HANDOVER');

-- PoC terakhir yang selesai diperiksa per opportunity (PoC, atau Tender yang langkah PoC-nya ada yang selesai) — sama dengan
-- `latestPocSource` di services/engineer-handover.ts.
CREATE TEMP TABLE "_poc_source" AS
SELECT DISTINCT ON (p."opportunityId")
  p."opportunityId", p."number", p."type", p."result", p."conclusion", p."completedAt", p."picId",
  COALESCE(e."fullName", u."email") AS "picName"
FROM "EngineerJob" AS p
LEFT JOIN "User" AS u ON u."id" = p."picId"
LEFT JOIN "Employee" AS e ON e."id" = u."employeeId"
WHERE p."type" IN ('POC', 'TENDER') AND p."status" = 'DONE' AND p."conclusion" IS NOT NULL AND p."completedAt" IS NOT NULL
  AND (
    p."type" = 'POC'
    OR EXISTS (
      SELECT 1 FROM "EngineerJobStep" AS ps
      WHERE ps."jobId" = p."id" AND ps."code" IN ('SIZING', 'SCHEDULE', 'EXECUTION', 'REPORT') AND ps."status" = 'DONE'
    )
  )
ORDER BY p."opportunityId", p."completedAt" DESC;

-- Langkah lama bergeser satu; Handover jadi langkah pertama.
UPDATE "EngineerJobStep" AS s
SET "sortOrder" = s."sortOrder" + 1
FROM "_impl_jobs" AS i
WHERE s."jobId" = i."id";

-- Ada PoC selesai → terisi (format = `pocHandoverNote` di lib/engineer.ts); masih ada PoC / Tender berjalan → menunggu;
-- tidak ada PoC → Dilewati.
INSERT INTO "EngineerJobStep" ("id", "jobId", "sortOrder", "code", "status", "date", "note", "filledById", "filledAt")
SELECT
  'mig_poh_' || i."id",
  i."id",
  0,
  'POC_HANDOVER',
  (CASE
    WHEN src."opportunityId" IS NOT NULL THEN 'DONE'
    WHEN EXISTS (
      SELECT 1 FROM "EngineerJob" AS o
      WHERE o."opportunityId" = i."opportunityId" AND o."type" IN ('POC', 'TENDER') AND o."status" IN ('REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'REVIEW')
    ) THEN 'PENDING'
    ELSE 'SKIPPED'
  END)::"EngineerJobStepStatus",
  ((src."completedAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Jakarta')::date,
  CASE WHEN src."opportunityId" IS NOT NULL THEN
    'Dari ' || CASE WHEN src."type" = 'POC' THEN 'PoC' ELSE 'Tender' END || ' ' || src."number"
    || COALESCE(' · ' || CASE
      WHEN src."type" = 'POC' AND src."result" = 'PASSED' THEN 'Berhasil'
      WHEN src."type" = 'POC' AND src."result" = 'FAILED' THEN 'Tidak berhasil'
      WHEN src."type" = 'TENDER' AND src."result" = 'PASSED' THEN 'Lolos teknis'
      WHEN src."type" = 'TENDER' AND src."result" = 'FAILED' THEN 'Gagal'
    END, '')
    || COALESCE(' · PIC ' || src."picName", '')
    || E'\n\n' || src."conclusion"
  END,
  src."picId",
  src."completedAt"
FROM "_impl_jobs" AS i
LEFT JOIN "_poc_source" AS src ON src."opportunityId" = i."opportunityId";

DROP TABLE "_poc_source";
DROP TABLE "_impl_jobs";
