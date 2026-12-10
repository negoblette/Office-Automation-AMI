-- 2026-12-10 (revisi Sales #4): target per KUARTAL, bukan per bulan. `quarter` 0 = tahunan, 1-4 = kuartal.
-- Target bulanan lama dijumlahkan ke kuartalnya. Bulan yang kosong di kuartal yang sebagian terisi memakai target tahunan / 12
-- (aturan lama), jadi target kuartal yang tampil di laporan tidak berubah. Target tahunan tetap. Rincian bulanan lama masih ada
-- di AuditLog (entity SalesTarget).

ALTER TABLE "SalesTarget" ADD COLUMN "quarter" INTEGER;
UPDATE "SalesTarget" SET "quarter" = 0 WHERE "month" = 0;

DROP INDEX "SalesTarget_userId_year_month_key";

INSERT INTO "SalesTarget" ("id", "userId", "year", "month", "quarter", "amount", "updatedById", "createdAt", "updatedAt")
SELECT
  gen_random_uuid()::text,
  m."userId",
  m."year",
  0,
  ((m."month" - 1) / 3) + 1,
  SUM(m."amount") + (3 - COUNT(*)) * COALESCE(ROUND(MAX(y."amount") / 12.0), 0)::bigint,
  (ARRAY_AGG(m."updatedById" ORDER BY m."updatedAt" DESC))[1],
  MIN(m."createdAt"),
  MAX(m."updatedAt")
FROM "SalesTarget" m
LEFT JOIN "SalesTarget" y ON y."userId" = m."userId" AND y."year" = m."year" AND y."month" = 0
WHERE m."month" BETWEEN 1 AND 12
GROUP BY m."userId", m."year", ((m."month" - 1) / 3) + 1;

DELETE FROM "SalesTarget" WHERE "quarter" IS NULL;

ALTER TABLE "SalesTarget" ALTER COLUMN "quarter" SET NOT NULL;
ALTER TABLE "SalesTarget" DROP COLUMN "month";

-- CreateIndex
CREATE UNIQUE INDEX "SalesTarget_userId_year_quarter_key" ON "SalesTarget"("userId", "year", "quarter");
