-- 2026-12-17 (keputusan user): Pemeriksaan Pekerjaan Engineer (ENGINEER_JOB) hanya Ko Yosep. Migrasi 20261214090100 menyalin
-- flow "Verifikasi Pengembalian Unit" apa adanya — di database yang flow itu dua level, pemeriksaan ikut dua level (Ko Yosep
-- lalu Admin). Di sini setiap flow ENGINEER_JOB REGULAR disisakan level pertamanya saja, dan pekerjaan yang diselesaikan Ko
-- Yosep sendiri (level pertama terlewati karena pemohon = pemeriksa) langsung Selesai, bukan ke Fallback. Pengajuan yang sudah
-- berjalan tidak berubah (levelnya sudah terbentuk saat diajukan). Aman dijalankan ulang.

DELETE FROM "ApprovalFlowStep" AS s
USING "ApprovalFlow" AS f
WHERE s."flowId" = f."id"
  AND f."module" = 'ENGINEER_JOB' AND f."scope" = 'REGULAR' AND f."deletedAt" IS NULL
  AND s."level" > (SELECT MIN(x."level") FROM "ApprovalFlowStep" AS x WHERE x."flowId" = f."id");

UPDATE "ApprovalFlow"
SET "autoApproveWhenSkipped" = true
WHERE "module" = 'ENGINEER_JOB' AND "scope" = 'REGULAR' AND "deletedAt" IS NULL;
