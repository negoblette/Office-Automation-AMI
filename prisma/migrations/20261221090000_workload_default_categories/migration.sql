-- Kategori Workload bawaan (2026-12-21, permintaan user): agenda langsung bisa difilter tanpa Admin mengisi dulu. Admin
-- tetap bisa mengubah, menghapus, atau menambah di Setting -> Engineer. Kata di judul dicocokkan sebagai kata utuh
-- (lib/workload.ts#categorize). Nama yang sudah ada (tanpa beda huruf besar/kecil) tidak ditimpa; urutan dilanjutkan
-- setelah kategori yang sudah ada (maks. 99, batas form Setting).
WITH defaults ("name", "keywords", "position") AS (
  VALUES
    ('Introduce', ARRAY['introduce', 'presentasi'], 1),
    ('PoC', ARRAY['poc', 'sizing', 'assessment'], 2),
    ('Tender', ARRAY['tender', 'rfp'], 3),
    ('Implementation', ARRAY['implementasi', 'implementation', 'instalasi', 'staging', 'transfer knowledge'], 4),
    ('Support', ARRAY['support', 'troubleshoot', 'maintenance'], 5),
    ('Meeting internal', ARRAY['meeting', 'rapat', 'weekly'], 6),
    ('Training', ARRAY['training', 'sertifikasi'], 7)
),
base AS (
  SELECT COALESCE(MAX("sortOrder"), 0) AS "offset" FROM "WorkloadCategory"
)
INSERT INTO "WorkloadCategory" ("id", "name", "keywords", "colorIds", "sortOrder", "updatedAt")
SELECT gen_random_uuid()::text, d."name", d."keywords", ARRAY[]::TEXT[], LEAST(base."offset" + d."position", 99), CURRENT_TIMESTAMP
FROM defaults d
CROSS JOIN base
WHERE NOT EXISTS (SELECT 1 FROM "WorkloadCategory" w WHERE lower(w."name") = lower(d."name"));
