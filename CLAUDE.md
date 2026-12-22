@AGENTS.md

# CLAUDE.md — Office Automation System

Panduan kerja untuk Claude Code di repository ini. Baca file ini dulu di setiap sesi.

## 1. Tentang Project

Aplikasi web internal PT Artha Mitra Interdata untuk mengelola data karyawan dan
administrasi kantor: master karyawan (termasuk arsip resign), dokumen, sertifikat,
inventory/demo unit, reimbursement, cuti, klaim kesehatan, kandidat, serta
expense project. Semua pengajuan melewati approval berjenjang dengan
notifikasi email.

Dokumen acuan (WAJIB dirujuk sebelum membuat fitur):
- `docs/01-URD.md` — kebutuhan user (ID requirement: EMP-01, RMB-03, dst.)
- `docs/02-TECH-SPEC.md` — data model, aturan bisnis, validasi
- `docs/03-ARSITEKTUR.md` — lapisan aplikasi & struktur folder
- `docs/04-MAPPING-MENU.md` — menu & hak akses per role
- `docs/PLAN.md` — urutan pengerjaan per fase + kriteria selesai
- `docs/05-TAHAPAN.md` — rincian tiap fase per tahap kecil (checklist progres)
- `docs/06-DESAIN-UI.md` — acuan tampilan (gambar di `docs/design/`) + elemen desain yang belum disetujui

## 2. Tech Stack

- Next.js (App Router) + TypeScript (strict)
- PostgreSQL + Prisma 7 (`prisma-client` generator, output `src/generated/prisma`,
  koneksi via `@prisma/adapter-pg`, konfigurasi di `prisma.config.ts`)
- Auth.js v5 (next-auth@beta) — Credentials provider (email + password), session JWT
- Zod (validasi) + React Hook Form
- Tailwind CSS + shadcn/ui (style `base-nova`, berbasis Base UI — bukan Radix)
- TanStack Table **v9** (`useTable` + `tableFeatures`, bukan `useReactTable` v8). Pakai
  `DataTable` + `dataTableColumnHelper` dari `components/table/data-table.tsx`; panduan
  API ada di `node_modules/@tanstack/react-table/skills/`.
- pg-boss (antrian job & cron di PostgreSQL) — worker terpisah di `worker/`
- Nodemailer (SMTP) + React Email untuk template
- Vitest untuk unit test service layer
- Docker Compose untuk dev (Postgres + Mailpit)

Jangan menambah library besar lain (Redis, state manager global, UI kit lain)
tanpa bertanya ke user terlebih dahulu.

## 3. Perintah

```bash
docker compose up -d          # Postgres + Mailpit (UI email: http://localhost:8025)
npm run dev                   # Next.js
npm run worker                # pg-boss worker (email, reminder, saldo cuti) — WAJIB jalan agar email terkirim
npx prisma migrate dev        # buat & jalankan migrasi
npx prisma generate           # WAJIB setelah migrate (Prisma 7 tidak generate otomatis) (dev server otomatis memakai client baru, lihat src/lib/db.ts)
npx prisma db seed            # seed data awal
npx prisma studio             # lihat isi database
npm run lint && npm run typecheck && npm test   # WAJIB lulus sebelum selesai
npx vitest run --project unit   # hanya unit test (tanpa database)

# Produksi (Dockerfile + docker-compose.prod.yml; isi dulu .env.production dari .env.production.example)
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production run --rm migrate npx prisma db seed   # deploy pertama
```

## 4. Struktur Folder

```
src/
  app/
    (auth)/login/
    (main)/            # layout dengan sidebar, butuh login
      dashboard/ absensi/ overtime/ profil/ karyawan/ kandidat/ inventory/ (ditunda)
      reimburse/ cuti/ kesehatan/ project/ ruang-meeting/ approval/ setting/
    (sales)/sales/     # Portal Sales (2026-12-01), divisi Sales & Admin: dashboard, contact/, opportunity/, invoice/, target/, laporan/, item/
    (engineer)/engineer/ # Portal Engineer (2026-12-11), divisi Engineer & Admin: dashboard, pekerjaan/, pekerjaan/[id], opportunity/, workload/
    api/files/[key]/   # download file dengan cek hak akses (key = fileKey UUID)
  components/          # ui/ (shadcn), form/, table/, layout/
  lib/
    auth/              # config Auth.js, guard: requireUser, requireAdmin
    db.ts              # singleton Prisma client
    services/          # logika bisnis murni (approval, numbering, leave, health, employee)
    validators/        # schema Zod per modul
    storage/           # adapter file (local disk sekarang, S3 nanti)
    mail/              # template & fungsi enqueue email
    format.ts          # format Rupiah, tanggal, telepon, NPWP
  generated/prisma/    # hasil generate Prisma (jangan diedit)
worker/                # entry pg-boss worker
prisma/                # schema.prisma, migrations/, seed.ts
docs/
```

## 5. Aturan Coding

- Kode (nama variabel, fungsi, tabel) dalam **bahasa Inggris**; teks UI, pesan
  validasi, dan email dalam **Bahasa Indonesia**.
- Mutasi data lewat **Server Actions**. Setiap action: (1) cek session & role,
  (2) validasi Zod, (3) panggil service, (4) tulis AuditLog, (5) revalidatePath.
- **Otorisasi selalu dicek di server.** Menyembunyikan menu bukan pengamanan.
  STAFF hanya boleh membaca/mengubah data dengan `employeeId` miliknya.
- Logika bisnis ada di `src/lib/services/`, bukan di komponen atau action.
  Service harus bisa dites tanpa Next.js.
- Nominal uang: `BigInt` di DB. Jangan kirim BigInt ke Client Component —
  konversi di boundary (helper `serializeMoney`). Tampilkan `Rp 1.291.825`.
- Tanggal tanpa jam memakai `@db.Date`. Semua perhitungan tanggal dalam zona
  `Asia/Jakarta`.
- Operasi yang mengubah lebih dari satu tabel (submit + nomor + approval)
  wajib dalam `prisma.$transaction`.
- File upload: PDF/JPG/PNG, maks 5 MB, disimpan dengan nama UUID, diakses
  hanya lewat `/api/files/[key]` yang mengecek hak akses. Upload lewat
  `saveUpload()` di `lib/storage` (validasi magic bytes + simpan). Satu request =
  satu file (batas body Server Action 6 MB di `next.config.ts`); form dengan banyak
  lampiran (mis. dokumen & surat sakit) meng-upload file satu per satu.
  Hardening Tahap 7 (2026-10-21): upload dicatat `UploadedFile` (kuota 30 file/jam, 200 MB/hari); file hanya bisa
  ditautkan pengunggahnya — kolom file baru WAJIB lewat `assertFileKeyAvailable(tx, key, actorId)` dan didaftarkan di
  `services/upload.ts#referencedKeys` (kalau tidak, job `storage.orphan-purge` menghapusnya). PDF ber-JavaScript ditolak.
- Email **tidak pernah dikirim langsung** dari request — selalu enqueue ke pg-boss.
- Modul pengajuan (Reimburse, Cuti, Kesehatan, Expense, Sertifikat, Appeal absensi): di dalam `$transaction`
  submit panggil `nextDocumentNumber(tx, prefix)` + `buildApproval(tx, …)`; SETELAH commit
  panggil `enqueueApprovalNotifications(prisma, result.notifications)`. Efek saat APPROVED
  final didaftarkan di `services/approval-effects.ts` (map eksplisit per modul). Saat menambah
  efek modul baru, tambahkan juga pembuat entitasnya di `src/test/entities.ts` (dipakai test
  approval & email), kalau tidak test engine gagal karena entitas tidak ada.
- Seed ada di `prisma/seed-lib.ts`. `seedAll` = data CONTOH untuk dev & test (`src/test/seed.ts#resetAndSeed`): divisi,
  8 orang `@artha-mitra.local`, master data, alur approval. Produksi (`SEED_MODE=production` di compose prod, 2026-10-29)
  memakai `seedProduction`: hanya 1 akun Admin sistem tanpa data karyawan (`SEED_ADMIN_EMAIL`) + aturan jatah cuti;
  master data, karyawan, dan alur approval diisi Admin dengan data aktual (docs/07-DEPLOYMENT.md §6.4). 6 divisi bawaan &
  kategori "Obat-obatan" berasal dari migrasi (bukan seed); divisi `DIRECTOR` wajib ada (logika cuti Direktur).
- File yang dijalankan di container Linux (`*.sh`, `deploy/**`) wajib LF (`.gitattributes`). Skrip edit Python di Windows
  menulis CRLF — tulis dengan `newline=""` atau cek `tr -cd '\r' < file | wc -c`.

## 6. Validasi Format Input (EMP-02)

Satu schema Zod dipakai di client dan server. Normalisasi sebelum simpan.

| Field | Aturan |
|---|---|
| NIK, No KK | tepat 16 digit angka; NIK unik |
| NPWP | 15 atau 16 digit angka, simpan tanpa titik/strip |
| No HP | normalisasi ke `+62…` (terima `08…`, `62…`, `+62…`), 10–15 digit |
| Email | valid, simpan lowercase |
| Nama | trim, spasi ganda dihapus, Title Case |
| Serial number | opsional (2026-11-25); bila diisi trim, UPPERCASE, unik |
| Nominal | integer > 0, tanpa desimal |
| Rentang tanggal | end ≥ start |

## 7. Aturan Bisnis Kunci (ringkas — detail di docs/02-TECH-SPEC.md)

**Role:** `ADMIN` (kendali penuh: semua data + Setting) = Bu Ika, Ko Rudy, Ko Leonard; `APPROVER`
(data sendiri + halaman Approval untuk pengajuan yang ditugaskan) = Ko Darwin, Ko Yosep; `STAFF`
(hanya data sendiri). Approver di flow = user aktif ber-role ADMIN/APPROVER (`canApprove`, `src/lib/roles.ts`).
Divisi = master `Division` (kode: UMUM, ENGINEER, SALES, DIRECTOR, HR, FINANCE; Admin bisa menambah di Setting → Divisi,
2026-10-12). Kode disimpan di `Employee.division` dan menentukan approval flow; divisi tanpa flow sendiri memakai flow
divisi acuannya (`followsCode`, HR & Finance → Umum). Label divisi: server `divisionLabels(db)`, client `useDivisions()`.
Hak approve ditentukan oleh **Approval Flow**, bukan oleh role saja.
**Super admin (2026-10-30):** `User.isSuperAdmin` (migrasi: admin.oa@arthamitra.co.id; `seedProduction` menandai akun Admin
sistem) — Admin yang boleh menyetujui/menolak/mengoreksi pengajuan apa pun walau tidak ada di flow (kecuali miliknya,
`canActOnStep`), membuka modul yang ditunda (`inventoryEnabled`, `lib/features.ts`), dan tidak bisa diubah role,
dinonaktifkan, atau di-reset password/MFA-nya oleh Admin lain. Tidak diatur dari aplikasi.
Tampilan menu & halaman super admin sama dengan Admin biasa (walau tanpa data karyawan/divisi).
**Akun yang dilindungi (audit keamanan 2026-11-26, `services/account-protection.ts`):** super admin + **pemegang kunci
pemulihan** (email di `RECOVERY_KEY_HOLDERS`). `assertCanManageAccount`: role, aktif/nonaktif, reset password/MFA, resign/rehire,
dan email login akun pemegang kunci hanya boleh diubah super admin (super admin sendiri tidak bisa diubah Admin lain mana pun).
`assertCanSetLoginEmail`: email pemegang kunci hanya bisa dipasang/dilepas super admin, juga di akun sendiri — status pemegang
kunci mengikuti email login. WAJIB dipanggil di setiap jalur baru yang mengubah akun (Setting → User, form karyawan, kandidat).
Setting → User menampilkan "Pemegang kunci" tanpa tombol bagi Admin biasa. Dev (`seedAll`) tidak punya super admin.

**Approval (dipakai Reimburse, Cuti, Kesehatan, Expense, Sertifikat, Appeal absensi, Overtime, Peminjaman Unit, Pemeriksaan Pekerjaan Engineer):**
1. Ambil flow REGULAR sesuai `module` + `division` pemohon (division null = semua).
2. Flow tanpa level → langsung APPROVED (mis. cuti divisi Direktur).
3. Pemohon dikeluarkan dari level yang memuat dirinya (Darwin → Leonard, Ika → Leonard); level tanpa approver lain → SKIPPED.
4. Jika semua step ter-skip → langsung APPROVED bila flow `autoApproveWhenSkipped`, selain itu flow FALLBACK.
5. Step berurutan; step dengan beberapa approver = salah satu cukup.
6. Step terakhir yang disetujui = APPROVED (final).
(`skipApproval` per karyawan sudah dihapus di v1.14.)
**Kunci baris (audit keamanan 2026-11-26):** approve/tolak/batalkan/koreksi mengunci pengajuan di awal transaksi
(`lockApprovalRequest`, FOR UPDATE) — mencegah efek final ganda bila dua orang memproses bersamaan. Urutan kunci WAJIB
**pengajuan → data modul**: aksi di sisi modul yang juga mengubah approval-nya (ubah/batalkan peminjaman, batalkan perpanjangan,
jadwalkan pengambilan, hapus sertifikat) memanggil `lockApprovalOf(tx, module, entityId)` SEBELUM mengunci baris modul (cegah
deadlock). Tabrakan/deadlock yang tersisa (Prisma P2034) → `toActionError` menampilkan "Data ini sedang diproses orang lain…".

Flow awal (seed dev/test, matriks v1.14; produksi diisi Admin di Setting → Approval):
| Module | Divisi | L1 | L2 | Catatan |
|---|---|---|---|---|
| REIMBURSE, EXPENSE | SALES | Ko Darwin / Ko Leonard | — | satu level, salah satu cukup |
| REIMBURSE, EXPENSE | ENGINEER | Ko Yosep | Ko Rudy | |
| REIMBURSE, EXPENSE | UMUM | Bu Ika / Ko Leonard | — | milik Bu Ika → Ko Leonard |
| REIMBURSE, EXPENSE | DIRECTOR | Bu Ika | — | |
| LEAVE (cuti) | semua | Ko Rudy | — | |
| LEAVE (cuti) | DIRECTOR | — | — | tanpa approval, tampil "Direktur cuti" di kalender |
| HEALTH | semua | Bu Ika | — | milik Bu Ika → Fallback |
| FALLBACK | — | Ko Rudy / Ko Leonard | — | |

**Email:** submit → approver step aktif; approve non-final → approver berikutnya
+ info ke pemohon; approve final → pemohon + semua Admin.

**Nomor dokumen:** `PREFIX/YYYY/MM/NNNN` (RMB, LV, HC, EXP, REV, OVT), counter per
bulan via `NumberSequence` dengan row lock di dalam transaksi.

**Cuti:** periode = **tahun kalender** (Jan–Des, cutoff 31 Des). Cuti bisa dipakai setelah
genap 1 tahun masa kerja. Tahun genap 1 tahun: jatah prorata = 12 − bulan genap 1 tahun (masuk Feb → 10 hari,
masuk Des → 0, baru dapat Januari berikutnya). Tahun-tahun berikutnya jatah menurut masa kerja per 1 Januari:
1–4 th = 12, 5–14 th = 15, ≥15 th = 18 (tahun penuh; tabel `LeavePolicy`). Carry over maks 3 hari
(`AppSetting leave.maxCarryOver`), berlaku sepanjang tahun berikutnya lalu hangus. Hari cuti = hari kerja
(tanpa Sabtu, Minggu, `Holiday`). Penyesuaian saldo (Fase 14): `LeaveAdjustment` + `LeaveBalance.adjustment`
(pemutihan Admin ±, potong cuti tidak hadir −1); saldo boleh minus dan minusnya terbawa ke tahun berikutnya.
Saldo minus tampil merah "−N" + keterangan di kartu saldo (2026-10-28). Admin bisa **edit sisa cuti** di Cuti → Saldo:
"Atur sisa cuti menjadi X" (`mode: SET`, selisihnya jadi satu `LeaveAdjustment` MANUAL, `services/leave-adjust.ts`) atau tambah/kurangi.
Kalender cuti bulanan (`LeaveCalendar`) tampil di dashboard & `/cuti/kalender`; semua karyawan melihat cuti semua karyawan.
**Jenis cuti (2026-10-30):** Tahunan / Melahirkan / Kematian (`LeaveRequest.type`). `deductDays` = hari kerja yang
dipotong dari saldo, awal dari `defaultDeductDays` (validators/leave.ts): tahunan semua, kematian 0, melahirkan hanya yang
melewati jatah gratis per pengajuan `MATERNITY_FREE_DAYS` (laki-laki 2, perempuan 90 hari kerja; `Employee.gender` dari
Data Diri wajib terisi). Syarat 1 tahun & cek saldo hanya bila `deductDays > 0`; batas 31 Des hanya cuti tahunan. Approver
mengubah lewat isian "Hari dipotong dari saldo" di dialog Setujui (`approveRequest({ deductDays })`, dicatat
`ApprovalCorrection`); efek final & revoke memotong/mengembalikan `deductDays` (`leave-balance.ts`).

**Kesehatan:** plafon **hanya tahunan** per karyawan per tahun (tidak ada plafon bulanan). Klaim >
sisa plafon tahunan ditolak saat submit. Approver mengisi nominal disetujui (≤ diajukan, `approvedAmount`);
plafon & pembayaran memakai nominal disetujui. Klaim approved dibayar penuh: satu `HealthPayout` di bulan approval.
Rekap cetak per orang per tahun di `/cetak/kesehatan` (2026-10-16).
**Sembunyikan angka plafon (2026-12-01):** kartu `HealthSummaryCard` (Kesehatan & Dashboard) dan sisa plafon di dialog klaim tampil
`Rp ••••••` sampai ikon mata ditekan — satu ikon per kartu (`AmountVisibilityProvider` + `SensitiveAmount` + `AmountVisibilityToggle`,
`components/shared/sensitive-amount.tsx`), tidak disimpan (tersembunyi lagi tiap halaman dibuka). Hanya penyamaran tampilan, bukan
pengamanan. Pesan tolak server "Sisa plafon …" & Setting → Plafon Kesehatan tetap menampilkan angka.
**Baris klaim (2026-11-06):** satu klaim berisi beberapa baris seperti reimburse tanpa kunjungan (`HealthClaimItem`: kategori, tanggal,
nominal, keterangan). `HealthClaim.amount` = total, `claimDate` = tanggal paling awal, `categoryId` = baris pertama; semua baris wajib
di tahun yang sama (plafon per tahun). Nominal disetujui tetap satu angka per klaim.
**Draft klaim (2026-11-23, sama dengan draft reimburse):** Simpan Draft tanpa cek kelengkapan — lengkap → draft biasa (`DRAFT-<uuid>`);
belum lengkap → `HealthClaim.draftForm` tanpa baris, `categoryId`/`claimDate` null (hanya draft). Plafon & nomor HC saat diajukan.
Draft hanya terlihat pemiliknya, dihapus soft delete (`deletedAt`); query klaim WAJIB memfilter `deletedAt: null`.

**Hapus data = soft delete** (`deletedAt`, NFR v1.14): Document, Certificate, FamilyMember, Candidate, Customer,
Holiday, Reimbursement (draft), HealthClaim (draft), ApprovalFlow, Asset, DemoLoan & GoodsReceipt (2026-12-08). Setiap query WAJIB memfilter `deletedAt: null` (termasuk
include relasi); file di storage tidak dihapus. Tambah ulang libur/customer yang pernah dihapus → dipulihkan.
Reimburse: 6 tipe untuk semua divisi. Dokumen: Kelompok I & II (`DOCUMENT_GROUP_I/II`).

**Tampilan approval (2026-11-02):** tabel antrian/monitor hanya ringkasan satu baris (`ApprovalRow.headline`); rincian,
alasan/catatan, koreksi & alasan tolak muncul saat kursor di atasnya; klik nomor → halaman detail `/approval/[id]`
(`getApprovalDetail`: rincian lengkap, file, alur, koreksi, aksi). Detail reimburse juga menampilkan aksi yang sama (`RowActions` +
`getApprovalForEntity`, 2026-11-04).
**Koreksi approver:** approver step aktif boleh mengoreksi isi pengajuan sebelum menyetujui — reimburse per baris
(tanggal, company, project/New Acquisition, tipe, payment, nominal, lokasi, aktivitas, nama – jabatan, kwitansi),
expense (tanggal, payment, nominal, keterangan), keterangan klaim → `ApprovalCorrection` (sebelum → sesudah),
terlihat pemohon. Field didefinisikan generik per modul di `services/approval-correction.ts#loadTargets`.
**Batalkan approval** (`revokeApproval`): persetujuan terakhir (oleh orang, level berikutnya belum memutuskan)
dibatalkan oleh approver yang menyetujui atau Admin (bukan pemohon), alasan wajib → step kembali PENDING; jika
sudah final, `REVERT_EFFECTS` (approval-effects.ts) membalik efek modul. Tercatat `ApprovalCorrection.field = REVOKE`.
**Tolak & revisi** (2026-10-12, OI-05): `rejectRequest` (alasan wajib) → pengajuan & entitas REJECTED (`REJECT_EFFECTS`),
email `approval-rejected` ke pemohon. Pemohon merevisi lalu mengajukan ulang lewat service modul (`reviseId` / status
REJECTED) yang memanggil `restartApproval` (approval lama dihapus, mulai lagi dari L1, nomor dokumen tetap).

**Invoice/kwitansi:** tidak ada upload (Fase 14); reimburse hanya mencatat ada/tidaknya kwitansi (`hasReceipt`). Kolom
file invoice/kwitansi & job `invoice.purge` dihapus 2026-10-29.

**Sertifikat:** hanya sertifikat **profesional** (menu "Sertifikat"), setiap yang baru diverifikasi lewat approval engine (modul
CERTIFICATE, `CRT/…`, flow Ci Ika sejak 2026-10-12); terverifikasi → hanya Admin yang bisa mengubah. Level 1–3, masa berlaku
wajib kecuali dicentang "Permanent" (`endDate` null). Upload file **hanya PDF**. **Ijazah (2026-11-02)** bukan sertifikat lagi:
diunggah sebagai Dokumen "Ijazah + Transkrip" (`IJAZAH_TRANSKRIP`); schema menolak `type: IJAZAH`; migrasi
`20261102090000_ijazah_to_documents` memindahkan ijazah lama yang ber-file ke Dokumen dan soft-delete semua sertifikat IJAZAH.

**Data milik sendiri** (data diri, keluarga, dokumen, ijazah) langsung tersimpan; approval hanya untuk sertifikat
profesional. Fitur "permintaan perubahan data" lewat approval (`ProfileChangeRequest`, modul `PROFILE_CHANGE`) dihapus
total 2026-10-29.

**Profil (Fase 14):** NIP (`employeeNo`) hanya diisi Admin; kontak darurat diisi karyawan; aset sederhana per
karyawan (`EmployeeAsset`, dicatat Admin); biodata cetak di `/biodata/[employeeId]` (print browser → PDF).

**Revenue project:** dihapus total 2026-10-29 (tidak dipakai sejak 2026-10-05) — model, service, modul approval
REVENUE. Project hanya mencatat biaya (reimburse + expense).

**Reimburse (Fase 14):** Form = beberapa **kunjungan** (tanggal + company + project), masing-masing berisi
beberapa **baris** (tipe, payment, total, lokasi, nama – jabatan, aktivitas) — `reimbursementFormSchema`
meratakannya jadi `items` (`reimbursementSchema`, yang diparse action); form edit memakai `itemsToVisits`.
Company **wajib dari master** (tidak dibuat otomatis dari form); **tambah customer & project hanya divisi Sales +
Admin** (2026-10-12, `canAddCustomerProject`) (dialog di form reimburse & halaman Project; service `createOnly` — ubah/hapus/nonaktifkan tetap Admin;
project baru dari staf selalu aktif, ID disarankan `nextProjectCode`); project harus milik company itu (dicek
server) atau **New Acquisition** = flag `ReimbursementItem.newAcquisition` tanpa project (prospek). Project
tampil "ID - Nama" (`Project.code`, `projectLabel`); subtotal per kunjungan & per tanggal; rekap cetak per
orang per bulan di `/cetak/reimburse` (route group `(print)`, print browser → PDF); export Excel per bulan di
`/api/export/reimburse` (`services/reimburse-export.ts`, `exceljs`; Admin bisa semua karyawan, 2026-10-16).
Biaya project dihitung **per tahun kalender** (cutoff 31 Des; `?tahun=` untuk history).
**Istilah tampilan (2026-11-06):** Perusahaan (bukan Company), Nama – Jabatan, Aktivitas, Pembayaran Pribadi / Perusahaan, Prospek Baru,
Inventaris / Unit Demo, Ubah (bukan Edit), Unduh, Unggah, Ekspor. Istilah yang dipakai user tetap: Reimburse, Overtime, Approval,
Dashboard, Setting, Project, Customer, Clock In/Out, Draft, Admin, Staff, Asset Kantor.
**Ekspor (2026-11-09, reimburse & klaim kesehatan):** panel "Pilih & Ekspor" (`ExportSelector`): pilih karyawan (Admin; bisa semua) →
daftar pengajuan menunggu/disetujui — draft & ditolak tidak ikut, `EXPORTABLE_STATUSES` (filter bulan, pilih semua) → Ekspor PDF (`/cetak/reimburse|kesehatan?ids=`, dialog cetak langsung terbuka →
"Simpan sebagai PDF"; tanpa library PDF) / Ekspor Excel (`/api/export/reimburse|kesehatan?ids=`). Tombol ekspor juga per pengajuan
(detail reimburse, baris klaim). Selain Admin hanya miliknya (`exportOwnerFilter`, `lib/export-ids.ts`); tabel punya filter per nama.
**Draft (2026-11-04):** tombol Simpan Draft tidak mengecek kelengkapan: isian lengkap → draft biasa; belum lengkap → disimpan apa
adanya di `Reimbursement.draftForm` tanpa baris (`saveIncompleteReimbursementDraft`, tidak bisa diajukan sampai lengkap; bukan untuk
revisi yang ditolak). Kartu "Diajukan bulan ini" tidak menghitung pengajuan yang ditolak.
**Isi dari Excel (2026-12-08):** form reimburse (baru & ubah draft) punya "Unduh Template" (`/api/reimburse/template`: dropdown
perusahaan, project, tipe divisi pemohon dari master) & "Unggah Excel" (`importReimburseExcelAction`, `services/reimburse-import.ts`):
.xlsx ≤ 1 MB, ≤ 50 baris, dibaca di memori (tidak disimpan). Baris dengan tanggal + perusahaan + project sama → satu kunjungan; nama
dicocokkan ke master tanpa beda huruf besar/kecil; yang tidak cocok dikosongkan & dilaporkan "Baris N: …" (perusahaan tidak dibuat
otomatis). Hasilnya hanya MENGISI form (form kosong → diganti, ada isian → ditambahkan setelah konfirmasi); simpan/ajukan tetap lewat
validasi biasa. Reimburse Overtime tidak memakai impor.

**Isi data mandiri:** Admin hanya membuat akun minimal (nama, email, divisi,
jabatan, tanggal masuk, role); staf melengkapi sendiri data diri, keluarga, dokumen,
sertifikat. Seluruh "Akun & Pekerjaan" — nama lengkap, jabatan, level, NIP, divisi, role, email, dan
tanggal masuk/keluar — hanya boleh diisi/diubah Admin (tidak ada di `employeeSelfSchema`; dicek di server).
`nik` & `employeeNo` nullable. Seed tidak mengisi data diri.

**Reminder H-30:** job worker `reminder.certificate`, `reminder.document` (dokumen dengan `validUntil`, 2026-10-12) &
`reminder.asset` (07:00 WIB). Dashboard: banner merah `ExpiryAlert` di atas DIHAPUS (2026-12-17, permintaan user); isinya (`expiryAlerts`: dokumen &
sertifikat ≤ 30 hari / sudah lewat ≤ 90 hari) tampil di kartu bawah — Admin: "Masa Berlaku Dokumen & Sertifikat" (`expiring`, + unit),
karyawan: kartu Reminder (`expiringDocuments` + sertifikat). Lonceng notifikasi tetap memakai `expiryAlerts`. Dicatat di
`ReminderLog` (sekali per item per tanggal berakhir). Sertifikat → karyawan + Admin; unit → Admin.

**Pengaman approver:** Admin yang menjadi satu-satunya approver aktif di level flow aktif / pengajuan
berjalan tidak bisa dinonaktifkan, diturunkan ke Staf, atau di-resign (`assertCanLoseApproverRights`).

**Portal login (2026-12-01):** `/login` = Umum (default → dashboard biasa); `/login?portal=sales` = Login Sales → Portal Sales
(`src/app/(sales)/sales`, shell sama `AppShell`, menu `SALES_NAV_GROUPS`); `/login?portal=engineer` → Portal Engineer (2026-12-11). Portal Sales hanya
Admin & karyawan aktif divisi `SALES` (`canUseSalesPortal`, `services/portal.ts`): dicek di `authorize` setelah password & MFA
benar (`portal_denied`, bukan login gagal) dan di setiap halaman (`requireSalesPortal`). Menu "Portal Sales" di Dashboard Umum hanya untuk akun
Sales (`isSalesEmployee`; Admin tetap bisa lewat Login Sales); Portal Sales punya "Dashboard Umum". Tetap satu path publik `/login` (portal lewat query).
Belum daftar MFA saat masuk Portal Sales → `/mfa?lanjut=sales` (tombol Lanjut kembali ke `/sales`).
**Portal Sales — Contact (Tahap 2, 2026-12-01):** `SalesContact` (`services/sales-contact.ts`, `/sales/contact`): orang di
perusahaan customer (master `Customer` yang ada, tidak dibuat otomatis), pemilik = akun sales. Hak lihat/ubah data sales:
`seesAllSales` = Admin & Approver divisi Sales (Kepala Divisi, mis. Darwin) melihat semua & memilih pemilik dari
`listSalesOwners`; staf Sales hanya miliknya (contact baru otomatis miliknya). Contact ganda (nama/email sama di customer
yang sama) ditolak dengan menyebut pemiliknya. Hapus = soft delete.
**Portal Sales — Opportunity (Tahap 3, 2026-12-01):** `SalesOpportunity` (`services/sales-opportunity.ts`,
`/sales/opportunity`), nomor `OPP/YYYY/MM/NNNN`, nama tampil "<Customer> - <Nama opti>" (`opportunityTitle`; sementara nama
lengkap customer, nanti bisa kode singkat — yang disimpan hanya nama opti). **Revisi 2026-12-02:** item opsional (tanpa item =
Rp 0); tiap item punya jenis `SalesItemCategory` (Hardware + jenis hardware bebas / License Yearly-Lifetime wajib / Warranty /
Services Local-External AMI wajib / Lainnya), vendor (teks bebas, jadi saran `itemSuggestions`), harga jual & harga beli
(`unitCost`, COGS = qty × harga beli), dan cara bayar `SalesPaymentMode`: penuh (tanggal opsional → satu termin) atau cicil
(termin bertanggal bebas, total = nilai item). `SalesPaymentTerm` per item (`itemId`, `dueDate`); termin lama per tahun/kuartal
dikonversi migrasi `20261202090000` (opp satu item → dipasang ke item; lainnya `itemId` null = "termin lama", diganti saat
disimpan). Bagian Termin Pembayaran = `paymentSchedule` (gabungan semua item, urut tanggal). Nilai & COGS dihitung ulang di
server (`amount` disimpan). Stage `SalesStage` dengan win rate tetap di `src/lib/sales.ts` (Prospek 10 → Negosiasi 80);
status Pending/Win(100%)/Lost(0%, alasan wajib), tanggal closing ≤ hari ini. Stage hanya berubah selama Pending (Win/Lost →
Buka lagi dulu). Setiap pembuatan, pindah stage, dan ganti status dicatat di `SalesOpportunityHistory`. Hak lihat sama dengan
Contact; contact opportunity harus dari customer yang sama & terlihat oleh sales-nya. Satu pemilik per opportunity; laporan
per sales menyusul di Tahap 5.
**Revisi Sales #2 (2026-12-04):** License = Subscription (YEARLY) / Perpetual (LIFETIME); item punya SKU; vendor item =
perusahaan master Customer (`vendorId`, migrasi `20261204090000` memindahkan vendor teks lama ke master); dipilih sebagai
customer/vendor → otomatis diberi label Customer/Vendor. Cara bayar item opsional (`paymentMode` null = belum diatur), tanggal
termin cicilan opsional. Opportunity: nomor SO opsional, tombol Duplikat (`/sales/opportunity/baru?dari=`), item bisa digeser
(form). "Keberhasilan" diganti "% Win".
**Revisi Sales #3 (2026-12-04) — invoice per tagihan & sales process:** **Pending Invoice** (`/sales/invoice`) mendaftar
TAGIHAN opportunity Win: setiap termin item (`SalesPaymentTerm.invoicedAt`), atau item tanpa termin = satu tagihan seluruh
nilainya (`SalesOpportunityItem.invoicedAt`); dicentang per tagihan dengan tanggal invoice ≤ hari ini (`listInvoiceUnits`,
`setInvoiceUnit`, tercatat di riwayat). Migrasi `20261204120000` memindahkan `invoicedAt` lama di opportunity ke semua termin &
item tanpa termin. **Revenue** = tagihan yang sudah di-invoice, diakui di TANGGAL INVOICE tagihan itu, COGS item dibagi
sebanding nilai termin (`billingUnits` + `revenueRecognition`, `src/lib/sales.ts`) — termin 2027 baru jadi revenue saat
di-invoice; tabel Revenue per Tahun. Ubah opportunity menulis ulang item, tanda invoice dipindah ke baris baru dengan kunci nama
item + tanggal + nominal; tagihan yang sudah di-invoice tidak bisa diubah/dihapus, dan Buka lagi / Hapus opportunity diblok
selama masih ada tagihan ter-invoice (baris opportunity dikunci `FOR UPDATE`). Pengingat termin melewati termin ter-invoice.
Laporan: "Nilai Win" = nilai kontrak menurut tanggal closing (dasar pencapaian target, bukan revenue) + tabel Nilai Win per
tahun jatuh tempo termin (`amountByDueYear`) + per Sales Process; daftar Win/Lost menampilkan pembagian per tahun & progres
invoice. `SalesOpportunity.salesProcess` (`SalesProcess`: New Customer / New Solution / Expansion / Renewal, `SALES_PROCESS_LABEL`)
wajib di form opportunity & duplikat; data lama boleh null.
**Vendor AMI & COGS per termin (2026-12-04):** item Services **Local AMI** → vendor otomatis PT Artha Mitra Interdata: form
mengisi `amiVendorId` (`itemSuggestions`) saat pilihan diubah; vendor kosong saat disimpan → `amiCompany` mencari (nama
mengandung "artha mitra interdata"), memulihkan bila terhapus, atau membuat perusahaan berlabel Vendor. **COGS termin**
`SalesPaymentTerm.cogsAmount` (migrasi `20261204130000`, opsional): kosong = COGS item dibagi sebanding nominal, diisi = dipakai
apa adanya (`termCogsSplit`, dipakai `billingUnits` → revenue/laporan); tombol "COGS penuh di termin 1" untuk vendor yang minta
bayar di muka. Validasi: butuh harga beli, Σ ≤ COGS item, bila semua diisi Σ = COGS item. Detail opportunity menampilkan kolom
COGS per tagihan. Vendor yang sudah dihapus dari master tetap tampil (nama + "sudah dihapus dari master") & boleh disimpan
selama tidak diganti; opportunity baru/duplikat tidak boleh memakainya (duplikat mengosongkannya).
**Label perusahaan (2026-12-04):** `Customer.roles` (`CompanyRole[]`: Customer/Distributor/Vendor/Principal, minimal satu) diisi
di dialog Tambah/Ubah Perusahaan & tampil di Customer & Project.
**Ringkasan isian belum lengkap (2026-12-04):** `FormErrorSummary` (`components/form/form-error-summary.tsx`) tampil setelah
Simpan gagal di semua `FormDialog` & form opportunity — daftar field (label dari DOM `label[for]`/legend) + pesan, klik → loncat.
Nominal kosong → "Nominal wajib diisi", tanggal kosong → "Tanggal wajib diisi" (`validators/common.ts`).
**Portal di Dashboard Umum (2026-12-04):** tombol Portal Sales (akun Sales & Admin) dan Portal Engineer (divisi
Engineer & Admin) di kepala Dashboard (`PortalShortcuts`).
**Portal Sales — Aktivitas: DIHAPUS (2026-12-11, permintaan user).** Halaman `/sales/aktivitas`, menu, bagian di Dashboard Sales &
detail contact/opportunity, service, validator, dan notifikasinya dibuang. Tabel `SalesActivity` (+ enum) masih ada di schema/DB
hanya supaya data lama tidak hilang — jangan dipakai lagi; menghapus tabelnya butuh migrasi terpisah atas persetujuan user.
**Portal Sales — Target & Laporan (Tahap 5, 2026-12-01):** `SalesTarget` per sales per tahun (`month` 0 = tahunan, 1–12 =
bulanan), diatur Kepala Divisi Sales & Admin di `/sales/target`. Target efektif (`effectiveTarget`): tahunan, atau Σ bulanan
bila tahunan kosong; bulan kosong = tahunan ÷ 12 (turunan). `/sales/laporan` (`services/sales-report.ts`): per sales per
bulan/tahun — Win (nilai opportunity Win menurut tanggal closing), pencapaian target, Win/Lost & keberhasilan = Win ÷ (Win +
Lost), opp baru, aktivitas selesai, pipeline saat ini; total tim (pencapaian tim hanya dari sales bertarget). Revisi 2026-12-02:
periode bulan/kuartal/tahun (`ReportPeriod`, target kuartal = Σ target efektif 3 bulan), pilih beberapa sales (`?sales=a,b`),
kartu Pencapaian (bukan Keberhasilan), revenue/COGS/gross profit + margin dari opportunity Win, daftar Win/Lost, COGS per vendor;
grafik Win vs
target per bulan (`sales-charts.tsx`, ikuti skill dataviz) dan alasan Lost terbanyak. Dashboard Sales: kartu target bulan &
tahun berjalan + pipeline per stage. Staf hanya melihat dirinya sendiri.
**Revisi Sales #4 (2026-12-10) — menggantikan aturan lama di atas bila berbeda:**
- **Target per kuartal:** `SalesTarget.quarter` (0 = tahunan, 1–4; migrasi `20261210090000` menjumlahkan target bulanan). Kuartal kosong =
  tahunan ÷ 4, tahunan kosong = Σ kuartal, laporan per bulan = kuartal ÷ 3 (`effectiveTarget`, `periodTarget`).
- **Pencapaian = REVENUE ÷ target** (bukan Win ÷ target) di Laporan, kartu target Dashboard & grafik per kuartal. "Nilai Win" → "Nilai PO
  Win". Kartu Laporan: Target → Revenue (klik = rincian `revenueItems`) → Pencapaian Revenue → Nilai PO Win; tombol Detail per sales & per
  penjualan (`laporan/report-details.tsx`). Grafik **Revenue vs Target** = satu grafik kuartal untuk sales yang dipilih lewat tombol nama
  (target tiap sales tidak dijumlahkan; `RevenueTargetBySales`, data `quarterly[].points`, 2026-12-11). Tabel "Nilai Win per Tahun Jatuh Tempo" diganti **Belum di-invoice**: semua
  tagihan Win yang belum di-invoice saat ini per tahun jatuh tempo (`pendingInvoice.byDueYear`), ikut filter sales, tidak ikut filter periode.
- **Jenis item (tampilan; enum DB tetap):** Hardware / Non Hardware (Perpetual, Subscription, Principal Warranty) / Services (External,
  Internal = `LOCAL_AMI`), lewat `ItemTypeFields` & `itemCategoryLabel`. "Lainnya" hanya untuk item lama. % GP
  (GP ÷ total) tampil di form & detail opportunity, TIDAK di Laporan.
- **Win wajib termin lengkap:** setiap item punya cara bayar & semua tanggal terisi, minimal satu item; diisi di dialog Win, dicek server
  (`requireWinPayments`, harga dari DB). Opportunity Win yang sudah lengkap tidak bisa dikosongkan lagi; Win lama yang belum lengkap tetap
  bisa diubah.
- **Pending Invoice:** nama tagihan = jenis barang; tagihan dikelompokkan per opportunity/project (2026-12-11, `groupInvoiceUnits`), satu kotak
  terpisah per project (lebar kolom sama, `InvoiceColumns`): judul = nama, nomor, sales, jumlah & subtotal tagihan (+ No SO di tab Sudah,
  selalu tampil, "—" bila kosong); kolom pertama Jatuh tempo (tab Belum) / Tanggal invoice
  (tab Sudah). Filter di browser (`lib/sales-invoice-filter.ts`) hanya Tahun (tahun jatuh tempo bila belum /
  tahun invoice bila sudah), Sales, dan Jenis barang (Hardware / Non Hardware / Services) saja (permintaan user).
- **Daftar Opportunity:** tanpa kartu % Win; di bawah nama tampil Sales Process (bukan nomor OPP, 2026-12-11; nomor tetap bisa dicari); filter beberapa pilihan (`lib/sales-opportunity-filter.ts`): tahun & kuartal closing (tanggal
  closing, atau perkiraan bila Pending), sales, sales process, status. Komponen filter bersama: `MultiFilter` (`sales/filter-chips.tsx`);
  pilihan Sales di Opportunity & Pending Invoice = semua akun Sales aktif, walau belum punya data (`salesOptions`).
- **Tampilan ringkas (permintaan user, berlaku juga untuk Portal Umum sejak 2026-12-10):** teks penjelasan seminimal mungkin — tanpa
  deskripsi halaman/tabel/kartu yang bisa dipahami dari judulnya; arti kolom cukup lewat `title`. Yang tetap ditulis, satu kalimat
  pendek: akibat aksi yang tidak bisa dibatalkan, batas/format isian, langkah berikutnya, dan keamanan (password, kunci pemulihan).
- **Laporan Sales** dibagi tab Ringkasan / Revenue & COGS / Win & Lost (`ReportTabs`); kolom Aktivitas dihapus, "Opp baru" = "Oppy", "Revenue ÷ target" = "Pencapaian Revenue".
- **Dashboard Sales** selalu hanya data pemilik akun, juga untuk Kepala Divisi & Admin (`ownTargetProgress`, `ownPipelineByStage`); data sales
  lain dilihat di Laporan (Approver divisi Sales & Admin).
- **Database Item** (`SalesCatalogItem`, `services/sales-catalog.ts`, `/sales/item`): master barang / jasa tanpa harga, soft delete; menjadi
  saran nama barang di form opportunity (mengisi brand, SKU, jenis, vendor), mengetik sendiri tetap boleh.
**Revisi Sales #5 (2026-12-21) — menggantikan aturan lama di atas bila berbeda:**
- **Database Item untuk semua sales:** semua akun Portal Sales melihat & menambah, kolom "Dibuat oleh" (`createdById`); ubah / hapus hanya
  pembuatnya, Kepala Divisi Sales, & Admin (`canManage`). Barang di opportunity otomatis masuk & ditautkan (`SalesOpportunityItem.catalogItemId`)
  saat disimpan (`linkCatalogItems`; barang sama = nama + SKU sama tanpa beda huruf besar/kecil). Barang yang sudah dihapus dari Database Item tidak
  dibuat lagi hanya karena opportunity lamanya disimpan ulang. Migrasi `20261221090000` memasukkan barang dari opportunity lama & mengisi
  pembuat lama dari AuditLog. Opportunity tetap menyimpan salinannya sendiri.
- **Brand** (opsional) di item opportunity & Database Item (`BrandField`, saran = brand yang pernah dipakai). Brand kosong di opportunity dibaca dari
  Database Item-nya (detail, form ubah, laporan).
- **Services Internal:** vendor selalu PT Artha Mitra Interdata & terkunci di form (`ItemVendorField`); server memaksakannya apa pun yang
  dikirim (`services/sales-company.ts`), juga di Database Item.
- **Customer & vendor bisa dicari** dengan mengetik (`SearchSelectField`, `SelectInputField searchable`).
- **Laporan:** kolom Target di Ringkasan dipindah ke bawah nama sales. Revenue & COGS: Per Customer (revenue saja), Per Vendor (COGS saja),
  Per Brand (revenue, COGS, GP), masing-masing dengan **% Distribution** (`sharePercent`). Tabel "Belum di-invoice" pindah ke tab ke-4 **Pending
  Invoice**: per tahun lalu per bulan jatuh tempo (`pendingInvoice.years`, `amountByDueMonth`).
- **Target GP** terpisah dari target revenue (`SalesTarget.kind` REVENUE / GROSS_PROFIT, diisi di dialog Atur yang sama). Grafik **GP vs Target** di
  sebelah Revenue vs Target, satu tombol sales untuk keduanya (`TargetCharts`). Kartu Laporan dua baris: Target Revenue →
  Revenue → Pencapaian Revenue → Nilai PO Win, lalu Target GP → Gross Profit → Pencapaian GP (GP ÷ target GP; total hanya sales bertarget GP) →
  % GP. Kolom **% GP** (GP ÷ revenue) sekarang tampil di tabel Revenue & COGS (Per Sales, Per Brand, Per Tahun). Kolom Ringkasan "Pencapaian
  Revenue" → "% Revenue". Kartu Pending Invoice berurutan: Sudah di-invoice → Sudah jatuh tempo → Belum di-invoice.
- **Menu kiri bisa disembunyikan di Portal Sales & Portal Engineer** (keputusan user; Engineer sejak 2026-12-22; layar lebar) lewat tombol
  hamburger di topbar (`SidebarFrame` / `SidebarToggle`, `hasSidebarToggle`, satu cookie `oa_sidebar` untuk kedua portal); isi halaman ikut
  melebar. Portal Umum: menu selalu tampil.

**Portal Engineer — presales & Implementation (2026-12-11):** `EngineerJob` (`services/engineer-job.ts`, aturan langkah di `lib/engineer.ts`,
nomor `ENG/YYYY/MM/NNNN`) = bantuan yang diminta Sales dari detail opportunity: Introduce / PoC / Tender (presales), lalu Implementation.
**Paket opsional, bukan alur wajib** (customer yang hanya beli barang = tanpa pekerjaan). Alur: Sales meminta (presales: status Pending &
stage ≥ Presentasi / Demo; Implementation: setelah Win & tidak ada PoC / Tender berjalan; `requestableJobTypes` + `blockedJobTypes`) → **Kepala Divisi Engineer** (Approver divisi Engineer) atau Admin menunjuk engineer (`leadsEngineers`, boleh
beberapa) → engineer mengisi langkah (`ENGINEER_JOB_STEPS`: tanggal, catatan, satu PDF; boleh tidak berurutan) → Selesaikan dengan
kesimpulan → **diperiksa** (lihat di bawah) → Selesai. Stage Sales tidak dikunci oleh pekerjaan ini.
- **Pemeriksaan sebelum Selesai (2026-12-14, `services/engineer-job-review.ts`):** Selesaikan / Tender Gagal / PoC Tidak Berhasil →
  status `REVIEW` ("Menunggu diperiksa") + approval modul `ENGINEER_JOB` (flow sendiri, **hanya Ko Yosep** — keputusan user
  2026-12-17: migrasi menyalin flow DEMO_LOAN_RETURN, lalu `20261217090000` menyisakan level pertamanya & menyalakan
  `autoApproveWhenSkipped`, jadi pekerjaan yang diselesaikan Ko Yosep sendiri langsung Selesai, tanpa Fallback; flow tanpa level =
  langsung Selesai). **Tanpa L2 (2026-12-18):** migrasi `20261218090000` menutup pemeriksaan yang macet di level 2 (level 1
  sudah disetujui / dilewati → pekerjaan Selesai) & membuang level > 1 yang masih menunggu; Setting → Approval menolak flow
  ENGINEER_JOB lebih dari satu level dan selalu menyalakan `autoApproveWhenSkipped` (`engineerJobFlowRule`, approval-flow.ts).
  Yang menekan Selesaikan = pemohon, walau engineer-nya orang lain. Selama diperiksa langkah terkunci,
  target & timer berhenti di `EngineerJob.submittedAt` (`clockDateOf`), tidak dihitung "Tanpa kabar", dan Sales belum melihat hasil /
  kesimpulan (`forSales`). Setujui → Selesai (`completedAt` = waktu disetujui, langkah kosong baru jadi Dilewati) + lonceng Sales seperti
  biasa. **Kembalikan** (tombol Tolak dengan kata "Kembalikan", alasan wajib) → Dikerjakan lagi, langkah gagal jadi Belum selesai,
  kesimpulan lama mengisi dialog; diselesaikan lagi = approval baru dari level 1 (`startJobReview` menghapus approval lama).
  Batal / opportunity Lost / dihapus selama diperiksa → pemeriksaannya ditutup REJECTED "Dibatalkan: …" (`withdrawJobReview`, bukan
  "dikembalikan"). Tanpa batalkan persetujuan setelah final — pakai "Buka lagi". Urutan kunci: pengajuan → (opportunity →) pekerjaan;
  Lost/hapus: opportunity → pengajuan → pekerjaan. Pekerjaan yang sudah Selesai sebelum fitur ini tidak berubah.
- **Tim & PIC (2026-12-18):** setiap pekerjaan ditunjuk tim + satu PIC dari tim itu (`EngineerJob.picId`, dialog "Tunjuk Tim & PIC";
  migrasi `20261218100000` mengisi PIC lama = engineer yang paling awal ditunjuk). PIC tampil pertama "(PIC)" di semua daftar (`teamText`).
  **Selesaikan / Tender Gagal / PoC Tidak Berhasil hanya PIC, Kepala Divisi Engineer, atau Admin** (2026-12-21, keputusan user;
  `closesJob` di `lib/engineer.ts`, server `findClosable`): anggota tim lain tetap mengisi / melewati langkah & mengatur jadwal, tapi
  tombolnya tidak tampil dan server menolak. PIC berhalangan → Ko Yosep / Admin yang menekan atau mengganti PIC.
- **Langkah PoC (2026-12-18):** Sizing / Assessment → Jadwal PoC (rentang tanggal: `date` mulai + `EngineerJobStep.endDate` selesai, kosong =
  satu hari; `range` di definisi langkah) → Catatan PoC → Presentasi / report. Kode langkah tetap (SIZING, SCHEDULE, EXECUTION, REPORT).
  Jadwal PoC belum tersambung ke Workload — rencana (setelah Workload Tahap 2 dites): penanda di halaman Workload, tidak dihitung beban,
  peringatan bentrok cuti / agenda, tidak menulis ke Google.
- **Kesimpulan dari catatan (2026-12-18):** dialog Selesaikan terisi `conclusionFromSteps` (per langkah selesai: "1. Label (tanggal)" lalu
  catatannya di baris bawah, baris kosong dibuang, antar langkah satu baris kosong) + sakelar "Pakai hasil kesimpulan pekerjaan" (menyala =
  isinya persis susunan itu, jadi mengubah teks mematikannya; dimatikan = kembali ke ketikan sendiri); maks `MAX_CONCLUSION` (6000).
  Rentang tanggal dipersingkat `formatDateRange`: "18 – 24 Des 2026", "28 Nov – 3 Des 2026".
- **Tender memuat langkah PoC** (RFP, proposal, klarifikasi, lalu Sizing / Assessment s.d. Report; `group: "PoC"`); nego tetap di stage Sales. Jenis
  yang sama tidak bisa dobel selama berjalan, dan PoC terpisah tidak bisa diminta selama ada Tender berjalan (`blockedJobTypes`).
  **Implementation menunggu PoC / Tender (2026-12-21, keputusan user):** selama masih ada PoC / Tender berjalan (termasuk Menunggu
  diperiksa), Implementation tidak bisa diminta — Portal Sales menyebut yang ditunggu (`implementationWaitMessage`), server menolak di
  `assertTypeFree`. Introduce tidak ditunggu. Win tetap bebas & tidak menutup presales.
- **Implementation:** Handover dari PoC → Penjadwalan → Barang datang → Staging (update versi & konfigurasi) → Pengiriman → Implementasi
  (pasang dan uji) → Transfer knowledge / report. **Handover dari PoC** (`POC_HANDOVER`, `automatic`, `services/engineer-handover.ts`) TIDAK diisi siapa pun:
  kesimpulan PoC (PoC, atau Tender yang langkah PoC-nya dikerjakan) yang sudah diperiksa disalin ke langkah ini saat Implementation
  diminta (PoC sudah selesai → langsung terisi; tanpa PoC / PoC dibatalkan / Tender tanpa langkah PoC → Dilewati). Status "Menunggu
  kesimpulan PoC" hanya tersisa untuk Implementation yang diminta sebelum 2026-12-21 (`initialPocHandover`, pengaman). Salinan
  diperbarui saat PoC selesai diperiksa (`applyReviewedJob` → `sendPocHandover`, mis. PoC dibuka lagi lalu selesai lagi).
  PIC PoC melihat & memperbaiki isinya di dialog Selesaikan. Engineer hanya bisa melewatinya. Di bawahnya tampil **rincian PoC / Tender
  asalnya** (`getEngineerJob` → `handoverSource`: langkah selesai / gagal + tanggal, catatan, file bila ada; sumber dibaca dari baris pertama
  catatan `pocHandoverSourceNumber`, hanya PoC / Tender Selesai di opportunity yang sama — dibuka lagi = rincian hilang). File PoC / Tender
  boleh dibuka tim Implementation opportunity yang sama (`file-access.ts`). **Penjadwalan** (`PLANNING`, 2026-12-18): rentang pengerjaan
  seperti Jadwal PoC, diisi engineer; terpisah dari Atur Jadwal kirim & pasang. Migrasi `20261218120000` menambahkannya ke Implementation
  yang masih berjalan. Tidak otomatis dibuat saat Win. Tanpa hasil lolos / gagal (`hasJobResult`), hanya kesimpulan. Barang datang & Pengiriman diisi
  **Operational** (`EngineerStepDefinition.operational`; engineer hanya bisa melewatinya); selama menunggu Operational (`stepProgress`)
  pekerjaan tidak dihitung "Tanpa kabar".
- **Barang pesanan** (`services/order-goods.ts` + `order-goods-queries.ts`, Inventaris → Barang Pesanan `/inventory/pesanan`): barang yang
  dibeli untuk opportunity Win, diterima Operational (`OrderReceipt` + `OrderReceiptItem`, cetak `/cetak/barang-pesanan/[id]`), boleh
  bertahap. Sengaja terpisah dari `GoodsReceipt`: barang milik customer TIDAK masuk Daftar Unit. Tertaut ke opportunity, jadi customer tanpa
  Implementation tetap bisa dicatat. Ditandai lengkap → langkah Barang datang selesai (`syncArrivalStep`). Admin hanya melihat & menghapus
  yang salah catat (alasan wajib, soft delete). Harga tidak tampil di sini. Detail per pesanan `/inventory/pesanan/[id]` (id = opportunity,
  `getOrderDetail`) dan bagian Barang di pekerjaan engineer memakai komponen yang sama (`components/shared/order-goods-detail.tsx`): dipesan
  vs datang (`matchOrderItems`, dicocokkan lewat nama), tiap penerimaan + SN, dan riwayat dari AuditLog (`order-goods-history.ts`).
- **Jadwal & timer Implementation:** barang datang → engineer Atur Jadwal kirim & pasang (`scheduleImplementation`,
  `EngineerJobStep.plannedDate`) → Operational menandai Sudah Dikirim (`markOrderSent`, butuh jadwal; hanya menutup langkah Pengiriman).
  **Dua timer (keputusan user 2026-12-18):** (1) **timer Operational** dari "PO sudah dibuat" sampai barang dikirim ke customer — BELUM dibuat,
  menunggu fitur PO (lamanya nanti di Setting → Engineer); (2) **timer pengerjaan engineer** = `EngineerJob.dueDate`, mulai saat langkah
  Penjadwalan Selesai, batasnya = tanggal selesai Penjadwalan (`saveEngineerJobStep`); Penjadwalan dibuka lagi (Belum selesai) = timer
  berhenti, dilewati = tanpa timer. Kartu "Timer Implementation" di Setting → Engineer (`engineer.timers`, tanggal kirim + N hari) dihapus;
  baris AppSetting-nya dibiarkan. Batas lama dari tanggal kirim pada Implementation yang sudah berjalan tetap sampai Penjadwalan diisi.
  Keadaan barang (`goodsStage`: belum datang / sebagian / sudah datang / siap dikirim / sudah dikirim / siap dipasang / terpasang) tampil
  di pekerjaan, Dashboard Engineer, dan opportunity.
- **Semua langkah boleh dilewati:** tombol Lewati (satu langkah / "Lewati PoC") hanya untuk langkah yang belum disentuh. Selesaikan butuh
  minimal satu langkah Selesai dan tidak ada langkah setengah terisi (`completionBlocker`); yang belum disentuh otomatis Dilewati.
- **Hasil** (`EngineerJob.result`): Selesaikan = Tender Lolos teknis / PoC Berhasil (bila Pelaksanaan PoC selesai); "Tender Gagal" / "PoC
  Tidak Berhasil" bisa di langkah mana pun, alasan wajib (langkahnya berstatus FAILED), keduanya diperiksa dulu. Opportunity **tidak**
  otomatis Lost: setelah diperiksa Sales mendapat lonceng + pesan di bagian Pekerjaan Engineer pada opportunity-nya, lalu memutuskan sendiri.
- Opportunity Lost → tender yang sudah dikerjakan tercatat Gagal di langkah berjalan dengan alasan Lost, langsung tanpa pemeriksaan
  (`recordJobFailure`); pekerjaan lain, dan semua pekerjaan bila opportunity dihapus, Dibatalkan (`engineer-job-close.ts`).
- Batal: Sales yang melihat opportunity-nya atau Kepala Divisi Engineer (alasan wajib, tidak bisa dibuka lagi); pekerjaan selesai / gagal
  bisa dibuka lagi oleh Kepala Divisi.
- Engineer hanya melihat pekerjaan yang ditugaskan kepadanya dan **tidak pernah melihat harga, COGS, termin, nilai, atau catatan
  opportunity** (`detailSelect`). File langkah dibuka lewat `FileOwner.viewerIds` (engineer yang ditunjuk, sales pemilik, Kepala Divisi
  Engineer & Sales; file PoC / Tender juga tim Implementation opportunity yang sama). Urutan kunci: opportunity → pekerjaan.
- Lonceng (`engineer-notifications.ts`): antrian permintaan (Kepala Divisi), penugasan baru (engineer), selesai / gagal / dibatalkan (sales,
  dan engineer bila ditutup gagal / dibatalkan orang lain); Implementation: barang datang, barang dikirim, timer H-7 / lewat (engineer &
  Kepala Divisi). Operational mendapat antrian barang pesanan & pengiriman di `notifications.ts`.
- **Dashboard Engineer** (`/engineer`, `services/engineer-dashboard.ts`; daftar pekerjaan di `/engineer/pekerjaan`): Kepala Divisi & Admin
  melihat semua — antrian (langsung tunjuk), beban per engineer, posisi per langkah, pelacakan pekerjaan berjalan, rekap per tahun kalender
  (`?tahun=`), aktivitas terbaru; engineer lain hanya pekerjaannya sendiri. "Tanpa kabar" = tidak ada isian ≥ `STALE_DAYS` (7) hari.
  Rata-rata lama pengerjaan presales dan Implementation dipisah.
- **Per Opportunity** (`/engineer/opportunity` & `/[id]`, `services/engineer-opportunity.ts`, 2026-12-14): semua pekerjaan satu opportunity
  dalam satu jalur (Introduce → PoC → Tender → Implementation), posisi sekarang, terlambat / tanpa kabar / timer, isi langkah, unit demo,
  barang, dan riwayat gabungan (pekerjaan + barang pesanan + perubahan stage Sales tanpa nominal & alasan Lost). Hak lihat sama dengan daftar
  pekerjaan (`loadEngineerJobs`): engineer biasa hanya opportunity & pekerjaan yang ditugaskan kepadanya (keputusan user). Dari pekerjaan,
  Dashboard, dan daftar Pekerjaan ada tautan ke halaman ini.
- **Pinjam unit demo dari PoC** (`services/engineer-loan.ts`, `/engineer/pekerjaan/[id]/pinjam-unit`): satu data, dua pintu — yang dibuat
  tetap peminjaman Inventaris biasa (`createDemoLoan`: nomor PTF, stok, approval DEMO_LOAN, langkah Operational), hanya ditautkan lewat
  `DemoLoan.engineerJobId`, kegunaan selalu POC. Oleh engineer yang ditunjuk, Kepala Divisi Engineer, atau Admin, selama pekerjaan berjalan &
  PoC-nya tidak dilewati (`canBorrowUnits`); tidak wajib, boleh beberapa. Menutup pekerjaan tidak mengubah peminjamannya (aturan menutup PoC
  saat unit belum kembali belum diputuskan user). Pengajuan lama dari menu Inventaris tetap ada. **DITAHAN 2026-12-18**
  (`FEATURES.engineerDemoLoan = false`, keputusan user: urusan Sales): tombol, halaman, & bagian Unit Demo tidak tampil di portal,
  `submitJobLoan` ditolak server; kode & data tetap.
- Portal ikut kunci jam malam Engineer. Belum dibuat: Support (ditunda), pengiriman bertahap (ditunda), PO ke vendor + timer Operational
  PO dibuat → barang dikirim ke customer (ditunda; default 30 hari, ditambahkan ke Setting → Engineer). Keputusan PO (2026-12-14): yang mencentang "PO sudah dibuat" =
  Sales atau Admin; satu opportunity = satu PO / satu timer walau barangnya dari beberapa distributor (vendor per item); perlu nomor
  PO atau tidak belum diputuskan.
- **Dashboard Engineer — Posisi pekerjaan berjalan (2026-12-17):** hanya langkah yang ada pekerjaannya; semua langkah (termasuk 0) di
  tabel "Lihat semua langkah".
- **Workload dari Google Calendar — Tahap 1: koneksi & Setting (2026-12-17, disetujui user):**
  Admin menghubungkan SATU akun Google (izin `calendar.readonly`, OAuth kode + PKCE, tanpa library) di Setting → Engineer
  (`/api/google/calendar/connect` & `/callback`, cookie `oa_gcal` pengikat `state` + Admin yang sama), lalu per kalender memilih
  Dibaca / pemilik agenda (`CalendarOwnerRule`: tamu / pembuat / nama di judul / seluruhnya milik satu engineer) / "Judul & jam" atau
  "Hanya jam sibuk" (`WorkloadCalendar`). **Semua panggilan Google di WORKER** (aplikasi web tanpa internet di produksi):
  callback hanya mengirim kode ke antrian `calendar.connect`; `calendar.sync` (tiap menit sejak 2026-12-21, penuh 02:07 WIB, tombol Admin; error yang sama berulang tidak mengubah
  `lastErrorAt`, jadi lonceng tidak muncul lagi tiap menit) menyalin
  agenda ke `WorkloadEvent` (bandingkan etag, hapus yang hilang; jangkauan rutin awal bulan lalu s.d. +1 tahun, penuh sejak 1 Jan tahun
  lalu); `calendar.revoke` saat Putuskan. Refresh token dikunci `GOOGLE_TOKEN_KEY` yang HANYA ada di worker (`lib/google/token-crypto.ts`);
  `GOOGLE_CLIENT_SECRET` juga hanya worker, aplikasi web hanya `GOOGLE_CLIENT_ID`. Disimpan minimal: tanpa deskripsi / lokasi, judul
  hanya bila "Judul & jam" & agenda tidak pribadi, tamu / pembuat hanya email akun aplikasi. Kalender dimatikan → salinannya dihapus;
  Putuskan → koneksi, kalender, & salinan dihapus. Gagal sinkron → lonceng Admin `calendarsync:<waktu>`. Setup Tim IT:
  docs/07-DEPLOYMENT.md §4.6. Libur nasional sudah dari Google sejak 2026-11-18 (`holiday.sync`), tidak lewat fitur ini.
- **Workload — Tahap 2: halaman Workload (2026-12-17):** `/engineer/workload` (`services/workload.ts`, hitungan murni di `lib/workload.ts`):
  tampilan Minggu / Bulan (`?tampilan=&tanggal=`), filter engineer (Kepala Divisi Engineer & Admin) & kategori (`?kategori=`, hanya
  kalender). Kepala Divisi & Admin melihat semua engineer & agenda; engineer lain hanya agenda & bebannya sendiri. Pemilik (`resolveOwners`:
  aturan kalender; "Tamu" tanpa tamu engineer → pembuatnya; yang menolak undangan tidak dihitung; nama di judul = nama lengkap atau nama
  depan yang unik, kata utuh) & kategori (`WorkloadCategory`, migrasi `20261217150000`, diatur Admin di Setting → Engineer: kata di judul
  dan/atau warna agenda Google, cocok pertama menurut urutan; kata di judul = **kata utuh** sejak 2026-12-21, keputusan user,
  `categoryMatchers`; 7 kategori bawaan — Introduce, PoC, Tender, Implementation, Support, Meeting internal, Training — dari migrasi
  `20261221090000`, boleh diubah / dihapus Admin) dihitung SAAT DIBACA, tidak disimpan per agenda. **Beban** = jam agenda di
  dalam jam kerja tersedia ÷ jam kerja tersedia (jam kerja Setting Absensi di hari kerja, dikurangi cuti disetujui & agenda "Di luar
  kantor"); tumpukan dihitung sekali; agenda seharian = sepanjang jam kerja, hanya hari kerja bukan cuti (penanda Bebas diabaikan karena
  Google otomatis menandainya Bebas); agenda berjam bertanda Bebas ditampilkan tapi tidak dihitung; lokasi kerja & ulang tahun tidak
  ditampilkan. Rekap: beban %, di luar jam kerja, bentrok (agenda berjam bertumpuk), cuti, jam per kategori. "Perlu dirapikan" (Kepala
  Divisi & Admin): agenda tanpa pemilik / tanpa kategori di periode itu.
- **Workload — alat analisis, Tahap A (2026-12-22):** periode Minggu / Bulan / Kuartal / Rentang bebas (`?tampilan=kuartal|rentang`,
  `?dari=&sampai=`, maks 6 bulan = `MAX_RANGE_DAYS`, lebih panjang dipotong); filter engineer (Kepala Divisi & Admin), kategori (+ "Tanpa
  kategori" = `tanpa`), & kalender (bila > 1) masing-masing boleh beberapa (`?engineer=a,b`, panel `MultiFilter` Portal Sales). Alamat dibuat
  `workloadHref`; toolbar client (`workload-toolbar.tsx`) memakai transition + `useOptimistic`: pilihan langsung berubah, hasil lama meredup
  sampai data baru datang. **Filter kategori / kalender ikut mengubah semua angka** (beban = porsi jam kerja untuk pilihan itu), tapi "Di luar
  kantor" dari kalender mana pun tetap mengurangi jam tersedia. Tingkat beban (`loadLevel`): Ringan < 50%, Normal 50–100%, Berlebih > 100%.
  Kartu ringkasan (`summarizeLoads`): beban gabungan = Σ jam terjadwal ÷ Σ jam tersedia (bukan rata-rata persen), jumlah engineer berlebih,
  di luar jam kerja, bentrok, cuti. Jam kerja per hari = jam masuk–pulang **tanpa potong istirahat** (keputusan user 2026-12-22). Batas baca
  `MAX_EVENTS` 20.000 agenda per periode.
- **Workload — Tahap B (2026-12-22):** `computeLoad` juga memberi rincian per tanggal (`daily`, `DayLoad`; hanya di server, tidak dikirim
  ke browser). `buildTimeline`: periode ≤ 31 hari dibagi per hari, lebih panjang per minggu Senin–Minggu (dipotong batas periode).
  **Peta beban** (`workload-timeline.tsx`): baris per engineer (+ "Gabungan" bila > 1), warna biru makin gelap per 25%, merah > 100%, abu
  = tidak ada jam kerja (akhir pekan / libur / cuti "C" / di luar kantor), titik = ada agenda di luar jam kerja. **Tren beban**: beban
  gabungan per hari kerja / minggu (kolom tanpa jam tersedia dilewati), garis 100%, balon berisi engineer tertinggi. **Jam kosong**
  (`freeTime`) = jam tersedia − terjadwal; periode yang memuat hari ini juga dihitung "mulai hari ini" (hari ini penuh) — kartu ringkasan +
  grafik per engineer terbanyak di atas (hanya bila > 1 engineer).
- **Workload — Tahap C (2026-12-22, keputusan user):** **pembanding = periode tepat sebelumnya** (sama jenis & panjang, `previousPeriodOf`,
  `PREVIOUS_LABEL`), dihitung ulang dengan aturan pemilik & kategori saat ini; dilewati bila agenda periode itu terpotong. Tampil sebagai
  naik/turun di kartu (beban dalam poin persen, berlebih, di luar jam kerja, bentrok) & kolom Sebelumnya / Selisih di tabel beban.
  **Komposisi kategori per engineer** (`CategoryMix`, hanya bila > 1 engineer): tabel porsi % jam agenda tiap engineer per kategori, satu
  warna biru makin gelap (tanpa warna per kategori). **Ekspor Excel** (`/api/export/workload`, `services/workload-export.ts`, dialog
  `workload-export.tsx`): **hanya Kepala Divisi Engineer & Admin**, **angka saja — tanpa judul / daftar agenda**, dicatat `recordDataAccess`
  (entity `Workload`). Periode Minggu / Bulan / Kuartal / **Tahun** / Rentang ≤ 1 tahun (`MAX_EXPORT_DAYS`), rincian per hari / minggu /
  bulan (`defaultExportUnit`), filter mengikuti halaman, batas baca 50.000 agenda. Sheet: Ringkasan (+ pembanding), Per kategori (jam & porsi),
  Beban per <rincian> (matriks berwarna), Data per <rincian> (baris panjang untuk pivot). Service halaman & ekspor memakai bagian yang sama
  (`workloadScope`, `readEvents`, `readDaysOff`, `classifyEvents`, `loadItemsOf`, `summarizePeriod`).
- **Workload — susunan panel (2026-12-22, permintaan user):** panel yang isinya sudah ada di panel lain tidak ditampilkan — Beban per
  engineer saat satu engineer (sudah di kartu Beban), Jam per kategori saat > 1 engineer (sudah di Komposisi kategori), kartu & grafik Jam
  kosong untuk periode yang sudah lewat (`ahead = none`), Tren beban untuk periode ≤ 7 hari (sama dengan baris peta beban). Urutan > 1
  engineer: kartu → Beban per engineer (+ Jam kosong) → **kalender agenda** → Komposisi kategori → peta beban → tren → Perlu dirapikan;
  satu engineer: kartu → kalender → Jam per kategori (+ tren) → peta beban.
**Portal Sales — notifikasi lonceng (2026-12-01):** `services/sales-notifications.ts` (digabung di `getNotifications`):
termin (per item) opportunity Win yang jatuh tempo hari ini s.d. 14 hari lagi (`salesterm:<id>:<tanggal>`)
untuk pemilik + Kepala Divisi Sales & Admin. Belum ada email (status bayar termin tidak dicatat).
**Login (hardening 2026-10):** gagal dicatat `LOGIN_FAILED` di AuditLog (dengan IP). Ditahan 15 menit bila 5 gagal
dari email+IP yang sama, 20 gagal ke satu email, atau 20 gagal dari satu IP (`login-throttle.ts`). Password baru 15–128
karakter (`lib/password-policy.ts`); akun baru & hasil reset Admin wajib ganti password (`/ganti-password`). Sesi: idle
1 jam, absolut 12 jam; ganti/reset password **dan logout** mencabut semua sesi (`User.sessionVersion`; logout = semua
perangkat, `endAllSessions`, 2026-11-26). Halaman publik hanya `/login` **persis** (`isPublicPath`, bukan awalan); `src/proxy.ts`
berlaku untuk semua path kecuali `api`, `_next/static`, `_next/image`, `favicon.ico` (file di `public/` ikut dicek login & CSP;
gambar dipakai lewat `import`). **MFA (hardening Tahap 5,
2026-10-20):** semua role wajib kode TOTP authenticator (Admin & Approver sejak Tahap 5, Staf sejak 2026-10-30;
`mfaRequired` di `lib/roles.ts`, `services/mfa.ts`, halaman `/mfa`, kode cadangan sekali
pakai, reset MFA oleh Admin lain di Setting → User); email `security-notice` saat password/MFA berubah. Detail: Tech Spec §9. Kode verifikasi = 6 kotak
(`components/form/otp-input.tsx`), langsung dikirim saat lengkap; kode cadangan lewat tombol "Pakai kode cadangan".
**Audit & alarm (hardening Tahap 6, 2026-10-21):** AuditLog **permanen** (trigger menolak UPDATE/DELETE — jangan menulis
kode yang mengubah/menghapus baris audit; buka blokir login = entri `LOGIN_UNLOCK`). Aksi penting menyertakan `meta`
(`requestMeta`) untuk IP & perangkat; unduhan/export lewat `recordDataAccess`. Alarm ke Admin (`security-monitor.ts` +
`enqueueSecurityAlert`): login gagal beruntun akun Admin/Approver, ubah role (Setting → User maupun form karyawan), akun
Admin/Approver baru (Tambah karyawan / kandidat), email login diubah (sesi akun itu ikut dicabut), kunci pemulihan dibuat/diganti,
akses data besar-besaran. Service mengembalikan alarm; action mengirimnya SETELAH commit. `/api/health`.

**Absensi:** clock in / clock out oleh tiap karyawan, jam dari server (WIB), satu baris `Attendance` per
karyawan per hari. Terlambat / pulang cepat terhadap jam kerja `AppSetting attendance.workHours`
(default 08:00–17:00), tidak dihitung di akhir pekan & libur. Admin mengoreksi dengan alasan wajib (audit).
**Clock out otomatis (2026-10-30):** job `attendance.auto-clock-out` (tiap 5 menit) mengisi clock out = jam pulang untuk
yang lupa (`Attendance.autoClockOut`; clock in setelah jam pulang → 23:59). Yang lembur masih bisa clock out sendiri
sekali di hari yang sama (jam otomatis diganti); koreksi Admin menghapus tanda otomatis.
**Sedang cuti (2026-11-04):** hari kerja dalam cuti APPROVED → clock in/out ditolak server (`approvedLeaveOn`), tombol diganti
"Sedang cuti hari ini". Sabtu/Minggu/libur dalam rentang cuti & cuti yang masih menunggu tidak memblokir.
**Overtime (2026-10-30):** menu terpisah `/overtime`, hanya karyawan divisi Engineer (Admin: rekap). Boleh beberapa sesi
per hari (satu baris per sesi), satu sesi berjalan; Clock Out = finalize customer + project + pekerjaan → approval modul
`OVERTIME` (`OVT/…`, Ko Yosep; ditolak → revisi & ajukan ulang). Sesi APPROVED diajukan lewat **Reimburse Overtime**
(`/reimburse/overtime`, pengajuan terpisah — tidak bisa dicampur baris biasa) → alur modul `OVERTIME_REIMBURSE` (Ci Ika,
`flowModule` di `buildApproval`; ApprovalRequest tetap REIMBURSE). Nominal tiap sesi = 0 sampai **approver mengisinya di
dialog Setujui** (`approveRequest({ overtimeAmounts })`, tercatat koreksi). Tidak ada tarif. Detail: Tech Spec §6.4a.
**Planning overtime (2026-11-30):** tab Planning — rencana lembur rentang tanggal (mulai ≥ hari ini, maks 31 hari) + jam
rencana + customer/project + rencana pekerjaan → approval modul `OVERTIME_PLAN` (`OVP/…`, flow sendiri, awal Ko Yosep).
**Opsional**: saat Clock Out sesi boleh memilih planning disetujui yang mencakup tanggalnya (`Overtime.planId`); sesi tetap
diajukan approval OVERTIME. Pemohon bisa membatalkan planning yang belum dipakai sesi (`cancelledAt`).
**Kunci jam malam Engineer (2026-12-07):** pukul 20.00–06.00 WIB pada malam HARI KERJA (malam milik hari kerja: Jumat 20.00 →
Sabtu 06.00 terkunci, Minggu malam & malam libur tidak), akun karyawan divisi `ENGINEER` (staf & approver, mis. Ko Yosep; Admin
tidak) hanya bisa membuka Overtime, Reimburse Overtime, dan Approval pengajuan overtime (OVERTIME, OVERTIME_PLAN, reimburse
overtime) — Absensi ikut terkunci. `services/night-lock.ts` (`isNightLocked`). **Default terkunci:** `requireUser()` mengarahkan ke
`/terkunci`; halaman/aksi yang boleh dibuka WAJIB `requireUser({ nightLock: "allow" })` / `requireApprover({ nightLock: "allow" })`
+ `assertNightLockAllows(user, cek)` bila hanya data overtime yang boleh (detail/ubah reimburse, aksi & detail approval). Menu
dibatasi lewat `NavViewer.nightLocked`; antrian approval difilter `filterOvertimeApprovals`; `getReadyUser` (API file/ekspor)
menolak selama terkunci. Fitur baru otomatis ikut terkunci.
Appeal (Fase 14; 2026-11-02: kartu **daftar tanggal** yang masih bisa di-appeal, centang beberapa sekaligus — `submitAppeals`
menggabungkan tanggal yang hanya dipisah akhir pekan/libur jadi satu appeal rentang, sisanya appeal sendiri; satu surat sakit
untuk semuanya): hari kerja tidak hadir → appeal Sakit (surat keterangan sakit PDF opsional — wajib 2026-10-14, opsional sejak 2026-11-03) / Kunjungan keluar / Lainnya (keterangan wajib, tanpa lampiran, 2026-10-30) maks 7 hari (modul ATTENDANCE_APPEAL,
`APL/…`, Bu Ika; milik Bu Ika → Fallback). Lewat 7 hari tanpa appeal → job `attendance.deduct` (01:00 WIB) memotong
1 hari cuti (`LeaveAdjustment` ABSENCE), hanya untuk tanggal ≥ `attendance.deductionStartDate`.

**Ruang meeting (Fase 17, 2026-11-23):** booking **tanpa approval** (siapa cepat dia dapat) di `/ruang-meeting` (kalender bulanan +
panel hari) & `/ruang-meeting/saya`. `MeetingRoom` (Ruang Meeting 1 aktif, 2 nonaktif — dari migrasi + `seedMeetingRooms`; Admin
menyalakan di Setting → Ruang Meeting, nonaktifkan ditolak bila masih ada booking belum selesai). Bentrok dicegah **database**:
exclusion constraint `MeetingBooking_no_overlap` (btree_gist, `tsrange '[)'`, hanya ACTIVE) — jangan ganti dengan cek-lalu-simpan;
error 23P01 → `isBookingOverlapError`. Senin–Jumat bukan libur, jam operasional `AppSetting meetingRoom.hours` (default 08:30–17:30),
kelipatan 30 menit, ≤ 30 hari ke depan, agenda wajib. Pemilik ubah 1× (`editedAt`) & batal sebelum mulai; Admin batal siapa pun
(alasan wajib bila bukan miliknya). Batal = status CANCELLED. Email konfirmasi ke pemesan (dibuat/diubah/dibatalkan). Maks **10
booking aktif** (ACTIVE & belum selesai) per orang, Admin tidak dibatasi (`MAX_ACTIVE_BOOKINGS_PER_USER`, dicek saat membuat
booking dengan kunci advisory per orang, 2026-11-26). Detail: Tech Spec §6.7.

**Modul ditunda:** Inventory / Demo Unit (`FEATURES.inventory = false` di `src/lib/features.ts`) —
menu, halaman, aksi, dashboard & job `reminder.asset` nonaktif; kode & data tetap ada. Super admin tetap bisa membuka
menu, halaman & aksinya (`inventoryEnabled(user)`). **Asset Kantor** (Profil & tab karyawan, 2026-11-02 satu tampilan) =
catatan langsung Admin (`EmployeeAsset`) + unit Inventory yang diserahkan ke karyawan (`AssetAssignment`, read-only di sana);
"Inventory Saya" / tab Inventory terpisah dihapus (`/profil/inventory` → redirect).
**Peminjaman — penyelesaian sebagian (2026-12-08):** selama Perlu Tindak Lanjut, Operational bisa mengisi hasil tindak lanjut
per unit, **Selesaikan Unit yang Sudah Kembali** (centang + "Pilih semua yang sudah kembali" → approval `DEMO_LOAN_RELEASE`,
flow `DEMO_LOAN_RETURN`; disetujui → `DemoLoanItem.releasedAt`, unit bebas; semua bebas → Selesai), dan **Jadwalkan Pengambilan
Sisa Unit** (`DemoLoanPickup`, HAF nomor sama `?pengambilan=`). Unit yang masih di customer = Tidak lengkap + keterangan (tidak ada
kondisi baru). Aturan tahan unit `heldLoanItemWhere` WAJIB menyaring `releasedAt: null`. Ada verifikasi sebagian menunggu/disetujui →
"Selesaikan Tindak Lanjut" sekaligus diblok. Detail: Tech Spec §6 Peminjaman (`services/demo-loan-release.ts`).
**Hasil tindak lanjut per unit & label kondisi (perbaikan bug produksi 2026-12-18):** dialog "Isi Hasil Tindak Lanjut" = satu hasil +
catatan (≥ 5 karakter) PER UNIT, unit yang dibiarkan "Tidak diubah" tidak disentuh, minimal satu unit (`unitFollowUpSchema`,
`resolveLoanUnits`). Label kondisi di detail peminjaman, riwayat, & teks status unit WAJIB memakai **kondisi akhir** (`finalCondition` =
`resolvedCondition ?? returnCondition`), dengan kondisi saat dicek + hasil tindak lanjut sebagai keterangan (`followUpResultText`,
`returnCheckLine`). Datanya sudah benar sebelum perbaikan (hanya label yang salah), jadi data lama ikut benar tanpa migrasi.
**Nomor form inventaris (2026-12-08):** barang **keluar** dari AMI = **PTF** (peminjaman ke customer + pengembalian ke principal /
distributor, satu counter `PTF`), barang **masuk** = **HAF** (penerimaan barang + pengambilan peminjaman, counter `HAF`).
Barang pesanan customer (`OrderReceipt`, 2026-12-11) sementara ikut HAF yang sama — **keputusan user masih menggantung**, tanyakan lagi.
`GoodsReturn.number` (dulu `hafNumber`); pengembalian lama tetap bernomor HAF & dicetak sebagai HAF (`goodsReturnFormKind`). Lembar
PTF bersama: `components/print/trial-form-sheet.tsx` ("Lend To" / "Return To").
**Hapus peminjaman & penerimaan (2026-12-08, membersihkan data uji coba di produksi):** hanya **Admin**, alasan wajib, soft delete
(`services/inventory-delete.ts`). Peminjaman hanya Selesai/Dibatalkan/Ditolak (`isDeletableLoanStatus`); approval-nya disembunyikan
lewat `ApprovalRequest.entityDeletedAt` (daftar Approval, lonceng, detail WAJIB memfilter `entityDeletedAt: null`). Penerimaan: unitnya
ikut dihapus & serial dikosongkan; ditolak bila ada unit dengan riwayat peminjaman yang belum dihapus / serah terima. Nomor PTF/HAF
dibebaskan (`freedFormNumber`, akhiran `#dihapus-<id>`) supaya counter bisa diatur ulang. Riwayat Unit, kondisi terakhir unit &
hitungan "pernah dipinjam" mengabaikan peminjaman yang dihapus.

**Resign/Rehire:** tombol Resign mengisi `endDate` periode aktif dan status
RESIGNED (data tidak dihapus). Rehire dari halaman Arsip ("Aktifkan kembali") →
pakai record lama + `EmploymentPeriod` baru. NIK dipakai orang lain → ditolak.

## 8. Di Luar Scope (JANGAN dibuat)

Tools testing skill karyawan, fitur mutasi/tracking mutasi, modul laporan. Pengecualian atas permintaan user: Laporan Portal
Sales (2026-12-01) dan Workload Engineer dari Google Calendar (2026-12-17).

## 9. Open Issue & Asumsi

Bagian yang requirement-nya belum final ditandai `// TODO(OI-xx): ...` di kode,
sesuai tabel Open Issue di `docs/01-URD.md`. Jangan mengarang aturan baru di luar
asumsi yang tertulis; jika menemukan kebutuhan yang tidak ada di docs, **berhenti
dan tanyakan ke user**.

## 10. Cara Kerja

- Kerjakan **satu fase `docs/PLAN.md` per sesi**. Mulai dengan rencana singkat,
  tunggu persetujuan user, baru implementasi.
- Di dalam fase, kerjakan **per tahap** sesuai `docs/05-TAHAPAN.md`. Setelah satu
  tahap selesai (lint/typecheck/test lulus), centang item-nya lalu **berhenti** dan
  laporkan. User yang review & commit — jangan `git commit`/push sendiri.
- Jangan mengubah `prisma/schema.prisma` tanpa membuat migrasi dan menjelaskan
  alasannya.
- Sebelum menyatakan selesai: lint, typecheck, dan test harus lulus, lalu
  cocokkan dengan "Kriteria Selesai" fase tersebut.
- Tulis unit test untuk setiap service di `src/lib/services/`. Service yang menulis ke
  database dites dengan PostgreSQL sungguhan: file `*.db.test.ts`, helper `src/test/db.ts`
  (`testDb`, `resetDb`, `createTestEmployee`). DB test = `TEST_DATABASE_URL` (nama wajib
  berakhiran `_test`), dibuat ulang otomatis oleh `vitest.db-setup.ts` — DB dev tidak disentuh.
