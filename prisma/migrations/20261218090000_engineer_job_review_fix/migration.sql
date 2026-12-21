-- 2026-12-18 (keputusan user): Pemeriksaan Pekerjaan Engineer (ENGINEER_JOB) HANYA Ko Yosep, tanpa L2. Pekerjaan yang
-- diselesaikan Ko Yosep sendiri = sudah disetujui. Migrasi 20261217090000 hanya merapikan flow; pemeriksaan yang sudah
-- berjalan tetap dua level (mis. ENG/2026/12/0006 di dev menunggu L2). Migrasi ini merapikan keduanya, dan cukup migrasi
-- ini saja yang dibutuhkan production. Aman dijalankan ulang.

-- 1. Flow: sisakan level pertama + otomatis disetujui bila pemohon = pemeriksa (sama dengan 20261217090000).
DELETE FROM "ApprovalFlowStep" AS s
USING "ApprovalFlow" AS f
WHERE s."flowId" = f."id"
  AND f."module" = 'ENGINEER_JOB' AND f."scope" = 'REGULAR' AND f."deletedAt" IS NULL
  AND s."level" > (SELECT MIN(x."level") FROM "ApprovalFlowStep" AS x WHERE x."flowId" = f."id");

UPDATE "ApprovalFlow"
SET "autoApproveWhenSkipped" = true
WHERE "module" = 'ENGINEER_JOB' AND "scope" = 'REGULAR' AND "deletedAt" IS NULL;

-- 2. Pemeriksaan berjalan yang level pertamanya sudah lewat (disetujui Ko Yosep, atau terlewati karena Ko Yosep sendiri yang
--    menyelesaikan) dan tinggal menunggu level berikutnya → Selesai, sama seperti ditekan Setujui. Waktu selesai = saat level
--    pertama menyetujui, atau saat pekerjaan diajukan bila level pertama terlewati.
CREATE TEMP TABLE "_engineer_review_done" AS
SELECT r."id" AS "requestId", r."entityId" AS "jobId", COALESCE(first."actedAt", j."submittedAt", now()) AS "approvedAt"
FROM "ApprovalRequest" AS r
JOIN "EngineerJob" AS j ON j."id" = r."entityId" AND j."status" = 'REVIEW'
JOIN LATERAL (
  SELECT x."status", x."actedAt" FROM "ApprovalRequestStep" AS x WHERE x."requestId" = r."id" ORDER BY x."level" LIMIT 1
) AS first ON true
WHERE r."module" = 'ENGINEER_JOB' AND r."status" = 'PENDING' AND first."status" IN ('APPROVED', 'SKIPPED');

-- 2a. Langkah yang belum disentuh → Dilewati (aturan `stepsToSkip`, sama dengan tombol Setujui): bila ada langkah gagal,
--     hanya yang sebelum langkah gagalnya.
UPDATE "EngineerJobStep" AS s
SET "status" = 'SKIPPED'
FROM "_engineer_review_done" AS d
WHERE s."jobId" = d."jobId"
  AND s."status" = 'PENDING' AND s."date" IS NULL AND COALESCE(s."note", '') = '' AND s."fileKey" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "EngineerJobStep" AS f WHERE f."jobId" = s."jobId" AND f."status" = 'FAILED' AND f."sortOrder" < s."sortOrder"
  );

-- 2b. Pekerjaan Selesai.
UPDATE "EngineerJob" AS j
SET "status" = 'DONE', "completedAt" = d."approvedAt", "updatedAt" = now()
FROM "_engineer_review_done" AS d
WHERE j."id" = d."jobId";

-- 2c. Jejak di audit log (tanpa pelaku: perubahan dari migrasi).
INSERT INTO "AuditLog" ("id", "action", "entity", "entityId", "before", "after")
SELECT 'mig_ejr_' || d."jobId", 'UPDATE', 'EngineerJob', d."jobId", '{"status":"REVIEW"}'::jsonb,
       jsonb_build_object('status', 'DONE', 'completedAt', d."approvedAt", 'reviewed', true, 'note', 'Pemeriksaan hanya Ko Yosep (migrasi 2026-12-18)')
FROM "_engineer_review_done" AS d
ON CONFLICT ("id") DO NOTHING;

-- 2d. Pengajuan disetujui; level yang belum memutuskan dibuang.
DELETE FROM "ApprovalRequestStep" AS st
USING "_engineer_review_done" AS d
WHERE st."requestId" = d."requestId" AND st."status" IN ('PENDING', 'WAITING');

UPDATE "ApprovalRequest" AS r
SET "status" = 'APPROVED', "currentLevel" = NULL, "completedAt" = d."approvedAt"
FROM "_engineer_review_done" AS d
WHERE r."id" = d."requestId";

DROP TABLE "_engineer_review_done";

-- 3. Pemeriksaan berjalan yang masih menunggu level pertama (Ko Yosep) → level berikutnya dibuang.
DELETE FROM "ApprovalRequestStep" AS st
USING "ApprovalRequest" AS r
WHERE st."requestId" = r."id"
  AND r."module" = 'ENGINEER_JOB' AND r."status" = 'PENDING'
  AND st."status" = 'WAITING' AND st."level" > r."currentLevel";
