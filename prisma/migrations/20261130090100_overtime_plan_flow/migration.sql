-- 2026-11-30: Approval Flow "Planning Overtime" (OVERTIME_PLAN) dibuat sama dengan flow "Overtime" (OVERTIME) yang aktif
-- sekarang — bawaannya Ko Yosep — supaya planning langsung bisa diajukan. Setelah ini diatur sendiri di Setting → Approval
-- Flow tanpa mengubah approver sesi overtime. Tidak dibuat bila flow OVERTIME_PLAN sudah ada (aman dijalankan di database
-- yang sudah mengaturnya). Id baru = "ovp_" + id sumber.

INSERT INTO "ApprovalFlow" ("id", "module", "division", "scope", "isActive", "autoApproveWhenSkipped")
SELECT 'ovp_' || f."id", 'OVERTIME_PLAN', f."division", f."scope", f."isActive", f."autoApproveWhenSkipped"
FROM "ApprovalFlow" AS f
WHERE f."module" = 'OVERTIME' AND f."scope" = 'REGULAR' AND f."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "ApprovalFlow" AS x WHERE x."module" = 'OVERTIME_PLAN' AND x."deletedAt" IS NULL);

INSERT INTO "ApprovalFlowStep" ("id", "flowId", "level")
SELECT 'ovp_' || s."id", 'ovp_' || s."flowId", s."level"
FROM "ApprovalFlowStep" AS s
WHERE EXISTS (SELECT 1 FROM "ApprovalFlow" AS nf WHERE nf."id" = 'ovp_' || s."flowId")
  AND NOT EXISTS (SELECT 1 FROM "ApprovalFlowStep" AS ns WHERE ns."id" = 'ovp_' || s."id");

INSERT INTO "ApprovalStepApprover" ("stepId", "userId")
SELECT 'ovp_' || a."stepId", a."userId"
FROM "ApprovalStepApprover" AS a
WHERE EXISTS (SELECT 1 FROM "ApprovalFlowStep" AS ns WHERE ns."id" = 'ovp_' || a."stepId")
  AND NOT EXISTS (SELECT 1 FROM "ApprovalStepApprover" AS na WHERE na."stepId" = 'ovp_' || a."stepId" AND na."userId" = a."userId");
