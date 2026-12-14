-- 2026-12-14: Approval Flow "Pemeriksaan Pekerjaan Engineer" (ENGINEER_JOB) dibuat sama dengan flow "Verifikasi Pengembalian
-- Unit" (DEMO_LOAN_RETURN) yang aktif sekarang — bawaannya Ko Yosep, Kepala Divisi Engineer — supaya pemeriksaan langsung
-- jalan. Setelah ini diatur sendiri di Setting → Approval Flow. Tidak dibuat bila flow ENGINEER_JOB sudah ada (aman dijalankan
-- di database yang sudah mengaturnya). Id baru = "ejr_" + id sumber.

INSERT INTO "ApprovalFlow" ("id", "module", "division", "scope", "isActive", "autoApproveWhenSkipped")
SELECT 'ejr_' || f."id", 'ENGINEER_JOB', f."division", f."scope", f."isActive", f."autoApproveWhenSkipped"
FROM "ApprovalFlow" AS f
WHERE f."module" = 'DEMO_LOAN_RETURN' AND f."scope" = 'REGULAR' AND f."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "ApprovalFlow" AS x WHERE x."module" = 'ENGINEER_JOB' AND x."deletedAt" IS NULL);

INSERT INTO "ApprovalFlowStep" ("id", "flowId", "level")
SELECT 'ejr_' || s."id", 'ejr_' || s."flowId", s."level"
FROM "ApprovalFlowStep" AS s
WHERE EXISTS (SELECT 1 FROM "ApprovalFlow" AS nf WHERE nf."id" = 'ejr_' || s."flowId")
  AND NOT EXISTS (SELECT 1 FROM "ApprovalFlowStep" AS ns WHERE ns."id" = 'ejr_' || s."id");

INSERT INTO "ApprovalStepApprover" ("stepId", "userId")
SELECT 'ejr_' || a."stepId", a."userId"
FROM "ApprovalStepApprover" AS a
WHERE EXISTS (SELECT 1 FROM "ApprovalFlowStep" AS ns WHERE ns."id" = 'ejr_' || a."stepId")
  AND NOT EXISTS (SELECT 1 FROM "ApprovalStepApprover" AS na WHERE na."stepId" = 'ejr_' || a."stepId" AND na."userId" = a."userId");
