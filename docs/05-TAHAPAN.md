# TAHAPAN PENGERJAAN — Office Automation System

Rincian `docs/PLAN.md` per tahap kecil. Setiap **Tahap** adalah satu titik henti:
Claude Code selesai mengerjakan satu tahap → lint, typecheck, dan test lulus → berhenti
dan melapor → user review & commit sendiri → baru lanjut ke tahap berikutnya.

**Cara pakai**
- Centang `[x]` item yang sudah selesai supaya progres terlihat di sesi berikutnya.
- Awali sesi dengan: *"Kerjakan Tahap X.Y dari docs/05-TAHAPAN.md"*.
- Bagian **Cek** adalah syarat tahap dianggap selesai.
- Satu fase tetap satu sesi (lihat `CLAUDE.md` §10); `/clear` antar fase.
- Tampilan mengikuti `docs/06-DESAIN-UI.md`; elemen di §5 dokumen itu tidak dibuat sebelum diputuskan user.

---

## Fase 0 — Setup Project ✅

### Tahap 0.1 — Konversi TypeScript & struktur folder
- [x] `app/` → `src/app/`, `.js` → `.tsx`, `tsconfig.json` strict, alias `@/*` → `./src/*`
- [x] `next.config.ts`, ESLint preset `core-web-vitals` + `typescript`

### Tahap 0.2 — Dependensi & tooling
- [x] Prisma 7 + `@prisma/adapter-pg` + `pg`, Zod, React Hook Form, date-fns(-tz)
- [x] shadcn/ui (Tailwind v4), Vitest, tsx
- [x] Script: `typecheck`, `test`, `worker`, `postinstall`

### Tahap 0.3 — Database
- [x] `src/lib/db.ts` (singleton PrismaClient + PrismaPg)
- [x] `docker compose up -d`, migrasi `init`
- **Cek:** [x] `npm run dev` 200 · [x] 34 tabel ada · [x] lint/typecheck/test lulus

---

## Fase 1 — Seed Data ✅

### Tahap 1.1 — Kerangka seed & user
- [x] `prisma/seed.ts` dijalankan lewat `tsx`, hash password `SEED_PASSWORD` (argon2)
- [x] Tambah `SEED_PASSWORD` ke `.env.example`
- [x] Upsert 5 Admin + `Employee`-nya: Yosep (ENGINEER), Darwin (SALES), Ika (UMUM), Rudy & Leonard (DIRECTOR)
- [x] `skipApproval = true` untuk Rudy & Leonard
- [x] Staf contoh per divisi: 1 Engineer, 1 Sales, Bu Devi (UMUM) — masing-masing dengan `EmploymentPeriod`
- **Cek:** [x] seed jalan 2× tanpa duplikat

### Tahap 1.2 — Master data
- [x] `LeavePolicy` 0/12/15/18 (0, 1–4, 5–14, 15+ — digeser 2026-10-02)
- [x] `AppSetting` `leave.maxCarryOver = 3`
- [x] `ReimburseType` (field `divisions[]`): Entertainment, Meals, Gift, Accommodation → SALES, UMUM, DIRECTOR; Transport, Allowance → ENGINEER, UMUM, DIRECTOR
- [x] `HealthCategory`: rawat jalan dokter, vitamin, kacamata
- **Cek:** [x] seed 2× tanpa duplikat · [x] seed tidak menimpa perubahan Admin di Setting

### Tahap 1.3 — Approval flow
- [x] REGULAR × (REIMBURSE, LEAVE, EXPENSE, REVENUE) × (ENGINEER, SALES, UMUM) sesuai Tech Spec §4.4
- [x] REGULAR HEALTH (division null) → Ika
- [x] FALLBACK → Rudy / Leonard
- [x] Tidak ada flow REGULAR untuk DIRECTOR (Rudy & Leonard selalu `skipApproval`)
- **Cek:** [x] 14 flow cocok dengan tabel §4.4 · [x] seed idempoten (run ulang = 0 flow baru)

---

## Fase 2 — Auth, Guard & Layout ✅

> Next 16: `middleware` sudah diganti `proxy` — baca `node_modules/next/dist/docs/01-app/01-getting-started/16-proxy.md` dan cek kompatibilitas Auth.js v5 sebelum mulai.

### Tahap 2.1 — Auth.js
- [x] Install `next-auth@beta`, `argon2` (fallback `bcryptjs` bila gagal build)
- [x] `src/lib/auth/` : config Credentials, `authorize` cek password + `User.isActive`
- [x] Callback JWT/session berisi `userId`, `role`, `employeeId`; augment tipe `next-auth`
- [x] Route handler `/api/auth/[...nextauth]`
- **Cek:** [x] login benar → session berisi role & employeeId · [x] password salah → ditolak · [x] user nonaktif → ditolak (`code=inactive`)

### Tahap 2.2 — Guard & proteksi route
- [x] `requireUser()`, `requireAdmin()` (redirect/403) untuk page & Server Action
- [x] `requireUser()` cek ulang `User.isActive` di DB, supaya sesi JWT user yang di-resign langsung tidak berlaku
- [x] `proxy.ts`: grup `(main)` wajib login → redirect `/login`
- [x] Audit log event LOGIN (diisi di Tahap 3.3)
- **Cek:** [x] Staf buka `/karyawan`, `/setting`, `/approval` → `/akses-ditolak` dari server · [x] akun dinonaktifkan saat sesi aktif → langsung ke `/login`

### Tahap 2.3 — Halaman login & layout
- [x] Tema shadcn (`globals.css`) & shell sidebar/topbar mengikuti `docs/06-DESAIN-UI.md` §1–2
- [x] `/(auth)/login` dengan RHF + Zod, pesan error Bahasa Indonesia
- [x] Layout `(main)`: sidebar responsif (HP & desktop), header user + logout
- [x] Menu sesuai `docs/04-MAPPING-MENU.md` (Admin vs Staf), halaman placeholder tiap route
- **Cek:** [x] menu sidebar berbeda Admin vs Staf · [x] logout berfungsi · [ ] pesan "akun nonaktif" di form login (uji manual oleh user)

---

## Fase 3 — Fondasi Bersama ✅

### Tahap 3.1 — Validator umum
- [x] `src/lib/validators/common.ts`: NIK/KK, NPWP, HP, email, nama, serial, nominal, rentang tanggal (Tech Spec §5)
- [x] Unit test valid & invalid tiap field, termasuk normalisasi (`08…` → `+62…`, `"1.250.000"` → 1250000)
- **Cek:** [x] 67 test valid & invalid untuk semua field

### Tahap 3.2 — Format & serialisasi
- [x] `src/lib/format.ts`: Rupiah `Rp 1.291.825`, tanggal Indonesia (Asia/Jakarta), NPWP, telepon
- [x] `serializeMoney` (BigInt → number di boundary server→client) + test
- **Cek:** [x] 22 test (Rupiah, tanggal WIB termasuk lewat tengah malam, NPWP, HP, serializeMoney bersarang)

### Tahap 3.3 — Audit log
- [x] `services/audit.ts`: `log({ actorId, action, entity, entityId, before, after })`
- [x] Bisa dipanggil di dalam `$transaction` (terima `tx`) + test
- [x] Login sukses tercatat sebagai LOGIN (`lastLoginAt` + audit dalam satu transaksi)
- **Cek:** [x] BigInt/Date aman di JSON · [x] `passwordHash` tidak pernah tercatat · [x] LOGIN muncul di tabel AuditLog

### Tahap 3.4 — Storage & akses file
- [x] `src/lib/storage/`: interface `put/get/delete` + `LocalStorage` (`UPLOAD_DIR`, nama UUID)
- [x] Validasi file: pdf/jpg/png via magic bytes, ≤ 5 MB
- [x] `next.config.ts`: `serverActions.bodySizeLimit = "6mb"` (default Next 1 MB); upload satu file per request
- [x] `/api/files/[key]`: izinkan Admin (termasuk approver), atau karyawan pemilik file
- **Cek:** [x] file > 5 MB / tipe lain (termasuk teks berekstensi .pdf) ditolak · [x] tanpa login 401, Staf lain 403, pemilik & Admin 200 · [x] path traversal 404

### Tahap 3.5 — Komponen reusable
- [x] Ikuti daftar komponen `docs/06-DESAIN-UI.md` §3 — `components/shared/`: PageHeader, StatCard, StatusBadge, EmptyState, ProgressBar, PersonCell (Tahap 2.3), FilterPills, FileChip, ApprovalStepper + `requestStatusBadge` (RMB-09)
- [x] `components/form/`: FormField, RupiahInput, DateInput, SelectField, FileUpload (+ `uploadFileAction`)
- [x] `components/table/`: DataTable (TanStack Table v9) dengan pencarian, sorting & paginasi
- [x] Tambah komponen shadcn yang dibutuhkan (select, table, tabs, dialog, textarea)
- **Cek:** [x] cek visual & interaksi (cari, sort, paginasi, input Rupiah, select) · [ ] upload via FileUpload diuji nyata di Tahap 4.4 (butuh login di browser)

---

## Fase 4 — Master Karyawan (EMP, DOC, CERT) ✅ (sisa: uji klik UI)

### Tahap 4.1 — Service & validator karyawan
- [x] `validators/employee.ts` memakai `common.ts` (+ BPJS TK 11 digit, BPJS Kes 13 digit, password min 8)
- [x] Schema: `employeeCreateSchema` (akun minimal + password awal dari Admin), `employeeAdminUpdateSchema` (semua field), `employeeSelfSchema` (data diri tanpa divisi/role/email/tanggal masuk-keluar)
- [x] `services/employee.ts`: createEmployee, updateByAdmin, updateSelf, resignEmployee, rehireEmployee — semua dalam transaksi + audit log
- [x] Test: staf mengirim `division`/`role`/`email`/tanggal masuk → dibuang; NIK/email duplikat → ditolak
- [x] Infrastruktur test database (`*.db.test.ts`, DB `office_automation_test`)
- **Cek:** [x] 13 test DB + 13 test schema lulus · [x] DB dev tidak tersentuh

### Tahap 4.2 — Daftar & form karyawan
- [x] `/karyawan` daftar aktif (cari, filter divisi, sort) + kartu statistik + distribusi divisi (desain 02)
- [x] `/karyawan/baru`: form akun minimal (nama, email, password awal, role, divisi, jabatan, tanggal masuk)
- [x] `/karyawan/[id]/edit`: Admin mengubah semua field termasuk divisi, role, email, tanggal masuk
- [x] Kolom kelengkapan data diri di daftar (persen + field yang belum diisi); kelengkapan dokumen menyusul di 4.4
- [x] Komponen form reusable: `components/form/fields.tsx` (TextInputField, SelectInputField, …), `useActionSubmit`, `EmployeeAccountSection` / `EmployeePersonalSections`
- **Cek:** [x] halaman 200 untuk Admin, Staf → `/akses-ditolak`, id salah → 404 · [ ] submit form Buat Akun & Simpan lewat UI (butuh login di browser pane)

### Tahap 4.3 — Detail karyawan & Resign
- [x] `/karyawan/[id]` dengan tab (`?tab=`) Data Diri / Keluarga / Dokumen / Sertifikat / Inventory / Riwayat Kerja — tab Keluarga, Dokumen (4.4), Sertifikat (4.5), Inventory (Fase 9) masih placeholder
- [x] Tombol Resign (dialog + tanggal keluar) → periode ditutup, status RESIGNED, akun nonaktif, audit
- [x] `/karyawan/arsip` + tombol "Aktifkan kembali" (Rehire, dialog + tanggal masuk baru)
- **Cek:** [x] resign pindah ke arsip, data tetap (DB test + cek halaman dengan data uji) · [x] rehire menambah `EmploymentPeriod` pada record lama (DB test) · [ ] klik Resign / Aktifkan kembali lewat UI (butuh login di browser pane)

### Tahap 4.4 — Keluarga & dokumen
- [x] CRUD `FamilyMember` (1 pasangan untuk status Menikah, anak bisa banyak); bagian keluarga hanya muncul jika status bukan Belum menikah
- [x] Upload dokumen per `DocumentType` (DOC-01, DOC-02; akte per anak) — `services/document.ts`, `dokumen-actions.ts`, komponen `DocumentSlot` / `PersonalDocumentsPanel` / `FamilyPanel` (dipakai ulang di Profil Saya)
- [x] Indikator kelengkapan dokumen (DOC-03) di daftar & detail — wajib: 9 dokumen pribadi; + surat nikah/cerai, KTP pasangan (Menikah), akte per anak
- [x] Keamanan: key file tidak bisa diklaim bila sudah dipakai data lain; ukuran & jenis dibaca ulang dari file di server
- **Cek:** [x] 9 DB test (akses, aturan keluarga, klaim file, hapus) + 5 unit test kelengkapan · [x] tab & daftar tampil benar dengan data uji (dibersihkan) · [ ] upload lewat UI (butuh login di browser pane)

### Tahap 4.5 — Sertifikat
- [x] CRUD sertifikat (jenis, nama, penerbit, nomor, terbit, berlaku sampai — kosong = seumur hidup, file opsional) — `services/certificate.ts`, `sertifikat-actions.ts`, `CertificatesPanel`
- [x] Status Aktif / Seumur hidup / Akan Kadaluarsa (≤ 30 hari, tampil "x hari lagi") / Kadaluarsa + test
- [x] Refactor: aturan akses & cek klaim file dipindah ke `services/access.ts`; `inspectStoredFile()` di `lib/storage`
- **Cek:** [x] 7 unit test status + 6 DB test (akses, klaim file, ganti/hapus file) · [x] tampil benar dengan data uji (dibersihkan)

### Tahap 4.6 — Profil Saya (Staf)
- [x] `/profil`: staf melengkapi data diri sendiri (EMP-06); email, role, divisi, tanggal masuk tampil read-only; kartu kelengkapan
- [x] `/profil/dokumen` (dokumen + keluarga), `/profil/sertifikat`, `/profil/inventory` (placeholder Fase 9) — tab bersama `ProfileShell`
- [x] Semua query & aksi memakai `employeeId` dari session
- **Cek:** [x] Staf hanya melihat datanya sendiri (Sinta tidak melihat sertifikat Andi) · [x] divisi/role/email/tanggal masuk dibuang schema staf (unit + DB test) · [ ] simpan form & upload lewat UI (butuh login di browser pane)

---

## Fase 5 — Approval Engine, Penomoran & Email ✅ (sisa: uji klik UI)

### Tahap 5.1 — Penomoran
- [x] `services/numbering.ts`: `INSERT … ON CONFLICT … RETURNING` di dalam transaksi
- [x] Format `PREFIX/YYYY/MM/NNNN`, reset per bulan (Asia/Jakarta)
- **Cek:** [x] 50 submit paralel → 50 nomor unik tanpa lompatan · [x] transaksi gagal tidak menghabiskan nomor

### Tahap 5.2 — Approval: build
- [x] `services/approval.ts#buildApproval`: skipApproval, flow REGULAR per module+division (fallback division null), SKIPPED, FALLBACK (step yang dilewati tetap tampil di snapshot)
- [x] Snapshot ke `ApprovalRequest` + `ApprovalRequestStep`; approver nonaktif tidak masuk snapshot
- [x] Unit test semua skenario pembentukan di Tech Spec §4.5 (memakai seed asli lewat `prisma/seed-lib.ts` + `src/test/seed.ts`)

### Tahap 5.3 — Approval: approve
- [x] `approveRequest()`: cek ADMIN aktif & approver step PENDING (selain itu `ForbiddenError`), lanjut step / final; update bersyarat mencegah approve ganda bersamaan
- [x] Efek final per modul: map eksplisit `services/approval-effects.ts` (diisi Fase 6–9)
- [x] Status REJECTED disiapkan tanpa UI — `TODO(OI-05)`
- [x] Unit test sisa skenario §4.5 (termasuk Darwin approve reimburse Engineer → 403) + balapan Rudy/Leonard
- **Cek:** [x] 20 DB test lulus

### Tahap 5.4 — Worker & email
- [x] `pg-boss` 12, `nodemailer` 8 (sesuai peer next-auth), `@react-email/components`; `worker/index.ts` nyata
- [x] Job `email.send` (retry 3× backoff eksponensial) + `EmailLog` (QUEUED → SENT / FAILED)
- [x] Template `approval-requested`, `approval-progress`, `approval-final` (`lib/mail/templates/approval-email.tsx`)
- [x] `enqueueApprovalNotifications()` dipanggil **setelah commit** transaksi; web hanya mengirim job (maintenance di worker)
- **Cek:** [x] email tampil di Mailpit — uji end-to-end submit → L1 → final: 9 email (approver, progres ke pemohon, final ke pemohon + 5 Admin), semua SENT

### Tahap 5.5 — Halaman Approval
- [x] `/approval`: tab Antrian Saya + Monitor Semua, filter per modul/status, stepper alur, kartu statistik (desain 01)
- [x] Aksi Setujui (dialog + catatan opsional) → engine → email di-enqueue; badge "N Pending" di sidebar (desktop & HP)
- **Cek:** [x] hanya approver step aktif yang melihat tombol Setujui; server tetap menolak yang lain (`ForbiddenError`, DB test) · [x] Staf → `/akses-ditolak` · [ ] klik Setujui lewat UI (butuh login di browser pane)

---

## Fase 6 — Reimburse (RMB) ✅ (sisa: uji klik UI)

### Tahap 6.1 — Service & validator
- [x] `validators/reimbursement.ts` (per baris: Date, Company, Project, Names–Position, Activities, Location, Type, Receipt, Payment By, Total) + `reimbursementTotals`
- [x] `services/reimbursement.ts`: simpan draft (nomor sementara `DRAFT-…`), total/subtotal Cash/CC dihitung di server, submit (nomor RMB + approval dalam satu transaksi), hapus draft
- [x] Company: pilih dari master Customer atau ketik baru → otomatis ditambahkan (keputusan user 2026-09-24); project menentukan customer
- [x] Efek final: status APPROVED + `approvedAt` (`approval-effects.ts`)
- **Cek:** [x] 9 DB test (total, tipe per divisi, akses pemohon, kwitansi wajib file, alur Engineer & Sales, Direktur auto-approve, nomor berurutan)

### Tahap 6.2 — Form multi-baris
- [x] `/reimburse/baru` & `/reimburse/[id]/edit`: baris dinamis (tambah/hapus), dropdown tipe sesuai divisi, datalist Company, pilihan project
- [x] Kwitansi Ya/Tidak + upload per baris (satu file per request); subtotal Cash, Kartu Kredit, Total tampil otomatis; Simpan Draft & Ajukan

### Tahap 6.3 — Daftar & detail
- [x] `/reimburse`: Admin semua pengajuan + draft sendiri, Staf milik sendiri; filter status Draft / Menunggu / Disetujui; kartu statistik (desain 03)
- [x] `/reimburse/[id]`: baris, subtotal, kwitansi, catatan, riwayat approval (stepper); Edit/Hapus/Ajukan hanya untuk pemohon saat DRAFT
- **Cek:** [x] alur Engineer → Yosep → Rudy dan Sales → Darwin → Leonard (DB test) + email (Fase 5) · [x] akses halaman & kwitansi benar dengan data uji (dibersihkan) · [ ] isi form & klik Ajukan lewat UI (butuh login di browser pane)

---

## Fase 7 — Cuti (LV) ✅ (sisa: uji klik UI)

### Tahap 7.1 — Setting cuti & kalender libur
- [x] `/setting/cuti`: kelola `LeavePolicy` (rentang masa kerja + jatah, divalidasi berurutan tanpa celah) & `leave.maxCarryOver`; berlaku untuk saldo periode baru
- [x] `/cuti/kalender`: libur nasional & kantor per tahun; Admin tambah satu / impor banyak ("YYYY-MM-DD Nama") / hapus; Staf hanya lihat

### Tahap 7.2 — Service perhitungan
- [x] `lib/leave.ts` (murni): masa kerja tahun penuh, jatah dari policy, `leaveYear` (tahun kalender + tanggal mulai boleh cuti), hari kerja tanpa Sabtu/Minggu/Holiday, sisa saldo, carry over
- [x] Sisa saldo = jatah + carry over − terpakai − pending; carry over dipakai lebih dulu, sisanya hangus (hanya sisa jatah yang dibawa)
- [x] OI-02 & OI-03 dijawab user (2026-09-24): periode = tahun kalender, cuti setelah genap 1 tahun (jatah penuh), naik tingkat mulai Januari, carry over berlaku setahun lalu hangus
- [x] Unit test masa kerja 0, 1, 5, 6, 15, 16 tahun; akhir pekan & libur tidak terhitung; 29 Feb

### Tahap 7.3 — Saldo & rollover
- [x] `ensureLeaveBalance` (dibuat saat dibutuhkan) + job `leave.rollover` harian 00:30 WIB di worker (`boss.schedule` tz Asia/Jakarta)
- [x] `/cuti/saldo`: jatah, carry over, terpakai, menunggu, sisa (Admin semua karyawan aktif, Staf sendiri)

### Tahap 7.4 — Pengajuan cuti
- [x] `/cuti`: kartu saldo, dialog "Ajukan Cuti" dengan pratinjau hari kerja, daftar pengajuan (Admin semua, Staf sendiri)
- [x] Submit via approval engine (nomor `LV/…`); ditolak jika melebihi saldo (pending ikut dihitung, baris saldo dikunci), bertabrakan, tanpa hari kerja, atau lintas periode
- [x] Efek final: status APPROVED + `LeaveBalance.used` bertambah (`applyApprovedLeave`)
- **Cek:** [x] saldo baru terpotong setelah APPROVED final (DB test) · [x] 2 pengajuan paralel tidak melewati saldo · [x] worker menjalankan rollover (8 saldo) · [x] halaman benar dengan data uji (dibersihkan) · [ ] ajukan lewat UI (butuh login di browser pane)

---

## Fase 8 — Kesehatan (HC) ✅ (sisa: uji klik UI)

### Tahap 8.1 — Setting plafon
- [x] `/setting/kesehatan`: plafon tahunan per karyawan per tahun (pilih tahun), tidak bisa di bawah klaim yang sudah diajukan
- [x] Plafon bulanan `floor(annual/12/10.000) × 10.000`, Desember = sisa — `TODO(OI-04)` (`lib/health.ts`)

### Tahap 8.2 — Service klaim & payout
- [x] `services/health.ts`: validasi sisa plafon tahunan (APPROVED + PENDING, baris plafon dikunci), invoice wajib & tidak bisa diklaim ulang
- [x] Jadwal `HealthPayout` saat approved (`health-payout.ts`), mulai bulan approval, limpahan ke bulan berikutnya — `TODO(OI-10)`, `TODO(OI-01)`
- [x] Unit test: klaim > plafon bulanan terbagi beberapa bulan; klaim > sisa tahunan ditolak; lintas tahun; klaim kedua di bulan yang sama

### Tahap 8.3 — Pengajuan & jadwal pembayaran
- [x] `/kesehatan`: kartu plafon (sisa, disetujui, menunggu, plafon & jadwal bulan ini), dialog klaim (kategori, tanggal, nominal, invoice wajib), daftar klaim + jadwal bayar
- [x] Approval Ika; klaim Ika → FALLBACK Rudy/Leonard (lewat engine)
- [x] `/kesehatan/pembayaran`: jadwal payout per bulan untuk Finance (Admin), total/dibayar/belum, tandai dibayar
- **Cek:** [x] 10 unit test + 9 DB test · [x] halaman & akses benar dengan data uji (dibersihkan) · [ ] ajukan klaim lewat UI (butuh login di browser pane)

---

## Fase 9 — Inventory, Project, Kandidat ✅ (sisa: uji klik UI) — Inventory DITUNDA 2026-09-25

### Tahap 9.1 — Inventory / Demo Unit
- [x] `/inventory`: CRUD aset (serial unik UPPERCASE, kategori, periode support, warranty) — `services/asset.ts`, `asset-queries.ts`, dialog & tabel, `/inventory/[id]`
- [x] Assign / kembalikan dengan riwayat `AssetAssignment`; tampil di tab Inventory karyawan & `/profil/inventory`
- **Cek:** [x] 5 DB test (serial unik, assign/kembalikan, riwayat) · [x] halaman tampil dengan data uji (dibersihkan) · [ ] klik lewat UI

### Tahap 9.2 — Customer & Project
- [x] `/project/customer`: master Customer & Project (Berjalan / New Acquisition)
- [x] `/setting/master`: tipe reimburse per divisi, kategori klaim — `services/master-data.ts`
- Asumsi: Staf melihat daftar/info project dan hanya baris reimburse miliknya, tanpa angka keuangan

### Tahap 9.3 — Expense & Revenue
- [x] `/project/[id]`: input Expense (CC/Cash) & Revenue via approval engine (`EXP/…`, `REV/…`); Revenue memakai field minimal — `TODO(OI-06)`
- [x] Total expense = Σ reimburse item APPROVED + Σ ProjectExpense APPROVED + test (`projectTotals`)
- **Cek:** [x] DB test project + approval/email (31 test) · [x] halaman tampil dengan data uji (dibersihkan)

### Tahap 9.4 — Kandidat
- [x] `/kandidat`: CRUD kandidat + dokumen (jenis dokumen pribadi + Lainnya/CV), status Melamar / Interview / Diterima / Ditolak, filter status — `services/candidate.ts`, `candidate-queries.ts`
- [x] Konversi kandidat Diterima → karyawan ("Jadikan Karyawan": divisi, jabatan, tanggal masuk, role, password awal; salin NIK & HP, pindah dokumen ownerType → EMPLOYEE); kandidat terkunci setelah dikonversi. `createEmployee` dipecah jadi `createEmployeeInTx` agar dipakai ulang
- **Cek:** [x] 4 DB test (konversi, NIK bentrok → arahkan ke Rehire, belum Diterima ditolak, terkunci) · [x] `/kandidat` & detail 200 untuk Admin, Staf → redirect · [ ] klik & upload lewat UI

---

## Fase 10 — Reminder, Dashboard & Hardening ✅ (sisa: uji klik UI)

### Tahap 10.1 — Reminder
- [x] Job `reminder.certificate` & `reminder.asset` harian 07:00 WIB (H-30), template `reminder-expiry` — `services/reminder.ts`, `mail/templates/reminder-email.tsx`
- [x] Sertifikat → karyawan pemilik + semua Admin; support/garansi unit → semua Admin (INV-04). Karyawan resign dilewati
- [x] Tabel `ReminderLog` (migrasi `reminder_log`): reminder sekali per item per tanggal berakhir; item yang tinggal < 30 hari tetap di-reminder bila worker sempat mati; tanggal diubah → reminder baru
- **Cek:** [x] 5 DB test · [x] uji worker nyata: 11 email reminder (sertifikat 6, garansi 5) tampil di Mailpit, status SENT (data uji dibersihkan)

### Tahap 10.2 — Dashboard
- [x] Dashboard Admin: kartu karyawan aktif / antrian approval (per modul) / project aktif / unit dipinjam, tabel antrian persetujuan (tombol Setujui), kalender libur & cuti pekan ini, daftar sertifikat & unit berakhir ≤ 30 hari — `services/dashboard-queries.ts`
- [x] Dashboard Staf: saldo cuti, plafon kesehatan, status 8 pengajuan terakhir (stepper), reminder (sertifikat akan/sudah kadaluarsa, dokumen belum lengkap), kalender pekan ini, tombol cepat Reimburse / Cuti / Klaim
- Tidak dibuat (06-DESAIN-UI §5): filter periode, unduh ringkasan, statistik anggaran/AI
- **Cek:** [x] 3 DB test · [x] `/dashboard` 200 untuk Admin & Staf dengan isi sesuai role

### Tahap 10.3 — Setting user & approval flow
- [x] `/setting/user`: daftar akun, ubah role, aktif/nonaktif, reset password (Admin mengetik password baru; tidak masuk audit). Tidak bisa ubah/nonaktifkan akun sendiri; karyawan resign diaktifkan lewat Arsip
- [x] `/setting/approval`: tambah/ubah flow per modul & divisi (level berurutan, beberapa approver per level), aktif/nonaktif, hapus; Fallback hanya bisa diubah step-nya. Approver harus Admin aktif; flow aktif modul+divisi unik
- [x] Pengaman: Admin yang menjadi **satu-satunya** approver aktif di suatu level flow, atau di pengajuan yang masih berjalan, tidak bisa dinonaktifkan / diturunkan ke Staf / di-resign sebelum flow diubah (`assertCanLoseApproverRights`, juga dipakai Edit Karyawan & Resign)
- **Cek:** [x] 9 DB test (termasuk pengajuan berjalan tetap snapshot lama setelah flow diubah) · [x] halaman 200 untuk Admin, Staf → redirect · [ ] klik lewat UI

### Tahap 10.4 — Keamanan
- [x] Rate limit login: maks 5 gagal per email / 15 menit (dicatat `LOGIN_FAILED` di AuditLog, tanpa tabel baru); saat terkunci password benar pun ditolak — `services/login-throttle.ts`
- [x] Review 50 Server Action: semua memanggil `requireUser`/`requireAdmin` sebelum proses (kecuali login/logout); aksi Staf memakai `employeeId` dari session / cek kepemilikan di service; semua page memanggil guard
- [x] Audit log: semua service yang menulis data mencatat audit (Customer baru dari form reimburse kini ikut tercatat); efek approval & job sistem tercakup audit APPROVE / proses sistem
- [x] Header keamanan (nosniff, X-Frame-Options DENY, Referrer-Policy, Permissions-Policy), `X-Powered-By` dimatikan
- [x] Perbaikan: `src/proxy.ts` diekspor default (ekspor destructuring ditolak `next build`)
- **Cek:** [x] 2 DB test · [x] uji nyata: percobaan ke-6 → `code=rate_limited` (data uji dibersihkan) · [x] checklist Tech Spec §9 terpenuhi

### Tahap 10.5 — Produksi
- [x] `Dockerfile` multi-target: `app` (Next standalone, user non-root), `worker` (bundle esbuild `npm run build:worker`), `migrate` (`prisma migrate deploy` / `db seed`)
- [x] `docker-compose.prod.yml` (project `office-automation-prod`): db → migrate → app & worker, volume `uploads`, env dari `.env.production` (contoh: `.env.production.example`)
- [x] Service `backup` + `scripts/backup.sh`: `pg_dump` + arsip upload harian 01:00 WIB, retensi 14 hari, mode `--now` (NF-06)
- **Cek:** [x] build & `docker compose` produksi berjalan: migrasi & seed OK, login + 26 halaman 200 (Admin), Staf ter-redirect, header keamanan ada, worker siap & SMTP terjangkau, backup `--now` menghasilkan dump yang bisa dibaca `pg_restore` (stack uji, volume & image dihapus kembali)

---

## Fase 11 — Perubahan 2026-09-25: Absensi, aturan cuti, Inventory ditunda ✅ (sisa: uji klik UI)

### Tahap 11.1 — Inventory ditunda
- [x] `FEATURES.inventory = false` (`src/lib/features.ts`): menu & tab Inventory disembunyikan, `/inventory` & `/profil/inventory` 404, aksi ditolak di server, kartu unit & item unit di dashboard hilang, job `reminder.asset` tidak dijadwalkan (jadwal lama dihapus). Kode & data tetap
- **Cek:** [x] test dashboard menyesuaikan saklar · [x] `/inventory` 404, tab Inventory karyawan hilang

### Tahap 11.2 — Aturan cuti tahun pertama (LV-09)
- [x] Jatah tahun genap 1 tahun = 12 − bulan genap 1 tahun (bulan itu tidak dihitung): Feb → 10, Jan → 11, Des → 0 lalu penuh mulai Januari berikutnya; tahun-tahun berikutnya tetap per masa kerja per 1 Januari — `leaveYear().prorateMonths`, `yearEntitlement`, `firstUsableDate`
- [x] Saldo di DB dev dicek: semua sudah sesuai aturan baru (tidak ada yang perlu diubah)
- **Cek:** [x] unit test contoh user (Feb 2026 → 10 hari; Des 2026 → 0, Jan 2028 penuh) + DB test cuti diperbarui

### Tahap 11.3 — Absensi clock in / clock out (ATT-01..05)
- [x] Tabel `Attendance` (migrasi `attendance`), satu baris per karyawan per hari; jam dari server
- [x] `services/attendance.ts`: clock in (sekali/hari), clock out (update bersyarat, anti klik ganda), jam kerja di AppSetting, koreksi Admin (alasan wajib, audit); `attendance-queries.ts`: hari ini, riwayat bulan, rekap bulanan
- [x] `/absensi`: kartu Clock In/Out + jam berjalan, riwayat bulan & ringkasan; Admin: tab Rekap Karyawan (status hari ini + rekap bulan), `/absensi/[employeeId]` dengan koreksi / tambah absen; `/setting/absensi` jam kerja; menu Absensi (semua role); kartu absen di dashboard Admin & Staf
- **Cek:** [x] 7 unit test + 7 DB test · [x] halaman `/absensi`, rekap, detail, setting & dashboard 200 (Admin & Staf) · [ ] klik Clock In/Out lewat UI

---

## Fase 12 — Perubahan 2026-09-29: flow cuti & plafon kesehatan ✅

### Tahap 12.1 — Approval cuti hanya Ko Rudy
- [x] Seed: flow LEAVE satu untuk semua divisi (L1 Ko Rudy); flow LEAVE per divisi dihapus. Ko Rudy & Ko Leonard tetap otomatis disetujui (skipApproval)
- [x] DB dev: 3 flow cuti lama diganti 1 flow baru (tercatat di audit; tidak ada pengajuan cuti yang sedang berjalan)
- [x] Catatan: Ko Rudy kini satu-satunya approver cuti → pengaman approver menolak menonaktifkan/me-resign Ko Rudy sebelum flow cuti diubah
- **Cek:** [x] test approval, cuti, setting diperbarui (349 lulus)

### Tahap 12.2 — Plafon kesehatan per tahun
- [x] Plafon bulanan dihapus (migrasi `health_plafond_annual_only` menghapus kolom `monthlyAmount`); klaim disetujui dibayar penuh di bulan approval (satu `HealthPayout`)
- [x] UI: kartu plafon & Setting Kesehatan tidak lagi menampilkan plafon bulanan; OI-04 & OI-10 tidak berlaku
- **Cek:** [x] unit & DB test kesehatan diperbarui

---

## Fase 13 — Penyesuaian spesifikasi v1.14 (2026-09-29) ✅ (sisa: uji klik UI)

### Tahap 13.1 — Matriks persetujuan
- [x] Migrasi `v114_soft_delete_approval_rules`: hapus `Employee.skipApproval`; `ApprovalFlow.autoApproveWhenSkipped`; flow tanpa level = tanpa approval
- [x] Seed & DB dev disinkronkan: Reimburse/Expense/Revenue Umum & Direktur → Bu Ika (milik Bu Ika langsung disetujui); cuti Direktur tanpa approval; lainnya tetap. 3 pengajuan yang sedang berjalan tetap memakai alur lama (snapshot)
- [x] Setting → Approval Flow: opsi "Tanpa approval" & "Jika pemohon adalah approver-nya sendiri, langsung disetujui"

### Tahap 13.2 — Reimburse & kesehatan
- [x] 6 tipe reimburse untuk semua divisi (seed + DB dev); petunjuk Parkir → Allowance, bensin & tol → Transport
- [x] Klaim kesehatan: kolom `approvedAmount`; approver mengisi nominal disetujui di dialog Setujui (≤ diajukan); plafon & pembayaran memakai nominal disetujui; tabel klaim menampilkan keduanya

### Tahap 13.3 — Kalender, dokumen, project
- [x] Kalender: blok "Direktur cuti" untuk semua karyawan; dashboard Staf hanya menampilkan libur, cuti Direktur, dan cutinya sendiri
- [x] Dokumen ditampilkan per Kelompok I (identitas) & II (pendukung)
- [x] Selisih project (revenue − biaya) sudah ada sejak Fase 9, hanya untuk Admin

### Tahap 13.4 — Data tidak dihapus permanen
- [x] Soft delete (`deletedAt`) untuk dokumen, sertifikat, keluarga, kandidat, customer, libur, draft reimburse, approval flow, aset; file tidak lagi dihapus dari storage; semua query memfilter data terhapus; libur/customer yang dihapus dipulihkan bila ditambah lagi
- [x] Yang tetap diganti isinya saat diedit (tercatat di audit): level approval flow, tabel jatah cuti, baris draft reimburse
- **Cek:** [x] 359 test lulus (termasuk `v114.db.test.ts`) · [x] halaman utama 200 untuk Admin & Staf

---

## Fase 14 — Permintaan 2026-10-02 ✅ (sisa: GPS absensi ditunda, uji klik UI)

### 14.1 Sertifikat ✅
- [x] Sertifikat lewat verifikasi bertingkat: **Ko Yosep → Bu Ika** (sertifikat milik Ko Yosep: level 1 dilewati → Bu Ika). *Mengubah v1.14 "sertifikat tanpa approval"*
- [x] Label "Tanggal terbit" → "Tanggal diambil/lulus"; masa berlaku **opsional** untuk semua jenis (diubah 2026-10-06; sebelumnya wajib untuk sertifikat profesional)
- **Cek 14.1:** [x] migrasi `certificate_verification` (modul approval CERTIFICATE, nomor `CRT/…`, sertifikat lama = terverifikasi) · [x] terverifikasi → staf tidak bisa ubah (Admin bisa); hapus yang masih menunggu → verifikasi dibatalkan · [x] approver melihat ringkasan & file sertifikat di antrian · [x] 7 DB test · [ ] klik lewat UI

### 14.2 Karyawan & profil ✅
- [x] NIP boleh kosong saat karyawan baru dibuat; Bu Ika/Admin mengisinya belakangan dan langsung tampil di profil (cek alur & tampilan "belum ada NIP")
- [x] Daftar aset sederhana per karyawan di profil (nama barang, serial, tanggal terima, catatan) — **bukan** modul Inventory penuh (tetap ditunda)
- [x] Kontak darurat di profil karyawan (nama, hubungan, no HP)
- [x] Form biodata bisa di-download (PDF) dari profil karyawan — halaman cetak `/biodata/[id]` + "Cetak / Simpan PDF" (dialog print browser, tanpa library PDF)
- **Cek 14.2:** [x] migrasi `employee_emergency_assets` · [x] NIP hanya Admin (staf: read-only "Belum ada — diisi Admin") · [x] kontak darurat masuk kelengkapan data diri · [x] tab Karyawan → Aset (Admin) & Profil → Aset Saya · [x] biodata: pemilik & Admin saja · [x] 368 test lulus

### 14.3 Approval & role ✅
- [x] Sales: satu tingkat **Ko Darwin / Ko Leonard** (salah satu, adu cepat); Engineer tetap **Ko Yosep → Ko Rudy**
- [x] Reimburse divisi Umum → **Bu Ika / Ko Leonard** (salah satu); pemohon dikeluarkan dari levelnya sendiri (Darwin → Leonard, Ika → Leonard, Yosep → Rudy)
- [x] Bu Devi = karyawan biasa (Umum) tanpa peran approval/pencatatan — hapus penyebutan Bu Devi di dokumen approval
- [x] Approver bisa koreksi **nominal & keterangan** per baris (reimburse, klaim kesehatan, expense/revenue) sebelum menyetujui; setiap perubahan tercatat (sebelum → sesudah, oleh siapa) dan terlihat pemohon
- [x] Role baru **APPROVER**: akses seperti Staf (data sendiri) + halaman Approval untuk pengajuan yang ditugaskan; tanpa Karyawan/Setting
- [x] (2026-10-06) Koreksi approver diperluas: reimburse per baris (tanggal, company, project/New Acquisition, tipe, payment, nominal, lokasi, aktivitas, nama – jabatan, kwitansi), expense (tanggal, payment, nominal, keterangan), klaim (keterangan). Project dicek milik company
- [x] (2026-10-06) **Batalkan Approval** (ubah keputusan): persetujuan terakhir oleh orang (bukan otomatis), selama level berikutnya belum memutuskan, bisa dibatalkan oleh approver yang menyetujui atau Admin (bukan pemohon), alasan wajib. Step kembali PENDING (bisa dikoreksi & disetujui ulang); bila sudah final, efek modul dibatalkan (reimburse/expense/sertifikat/appeal → PENDING, saldo cuti dikembalikan, payout klaim dihapus — ditolak bila sudah dibayar). Tercatat di riwayat koreksi (`field = REVOKE`) + audit `REVOKE`; email ke approver level itu
- [x] (2026-10-06) Detail project: reimburse & expense langsung digabung jadi satu daftar **Biaya Project** (kolom Sumber: Reimburse / Expense Admin, urut tanggal); kartu jadi 2: Total biaya project (disetujui, rincian reimburse + expense) & Menunggu approval. Halaman daftar: "Total Biaya"
- [x] (2026-10-06) Total biaya project (kartu & kolom Total Biaya, kartu Menunggu approval) terlihat **semua karyawan**; daftar rinci expense Admin tetap khusus Admin, staf hanya melihat baris reimburse miliknya
- [x] (2026-10-06) Detail project: kolom Sumber → **Diajukan oleh** (pemohon reimburse / Admin penginput expense). Daftar project: **donut persentase biaya** (disetujui) per Project / per Customer — maks 7 irisan + "Lainnya", legenda = tabel nominal & persen, palet kategori tervalidasi CVD
- **Cek ubah approval:** [x] tanpa migrasi (pakai `ApprovalCorrection`) · [x] 4 DB test baru (koreksi multi-field + validasi, batalkan non-final, batalkan final reimburse, batalkan final cuti + saldo) · [x] 394 test lulus · [x] smoke `/approval` · [ ] klik Koreksi / Batalkan Approval lewat UI
- **Cek 14.3:** [x] migrasi `approver_role`, `approval_correction` · [x] DB dev: Darwin & Yosep → Approver, flow Sales/Umum diperbarui (tercatat di audit) · [x] test approval, koreksi, setting diperbarui · [x] halaman per role benar (Admin/Approver/Staf) · [ ] klik Koreksi & Setujui lewat UI
- [x] Pembagian role: **Admin** (kendali penuh) = Bu Ika, Ko Rudy, Ko Leonard; **Approver** = Ko Darwin, Ko Yosep (seed + DB dev). Engine approval & pengaman approver diubah agar approver boleh role ADMIN **atau** APPROVER

### 14.4 Invoice & retensi data ✅
- [x] Hapus upload invoice/kwitansi sepenuhnya dari reimburse & klaim kesehatan (form, validasi, tampilan)
- [x] Job purge (`invoice.purge`, harian 02:00 WIB): file invoice/kwitansi lama yang sudah tersimpan & berumur > 2 tahun dihapus dari storage (data nominal tetap) — pengecualian tertulis dari NFR "tidak dihapus permanen"
- **Cek 14.4:** [x] migrasi `health_invoice_optional` · [x] form reimburse & klaim tanpa upload ("Ada kwitansi fisik?" tetap sebagai info) · [x] worker memuat job purge; volume upload ikut di-mount ke worker produksi · [x] 364 test lulus

### 14.5 Reimburse ✅
- [x] Petunjuk tipe: Training → Allowance
- [x] Subtotal per tanggal transaksi di form & detail reimburse, lalu total pengajuan
- [x] Print / save as PDF reimburse, filter per orang & per bulan — `/cetak/reimburse?bulan=&karyawan=` (Admin pilih karyawan; lainnya hanya diri sendiri), form di halaman Reimburse
- [x] Project punya ID (`Project.code`, unik; project lama diberi `PRJ-0001…`); tampil sebagai "ID - Nama Project"
- [x] Form reimburse: Company wajib dipilih dulu, lalu dropdown "ID - Nama Project" hanya project milik company itu (dicek juga di server)
- [x] Form kunjungan → baris (permintaan 2026-10-05): tiap kunjungan = Tanggal + Company (dropdown, wajib dari master) + Project (dropdown milik company: Tanpa project / **New Acquisition (prospek)** / project); di dalamnya baris Tipe, Payment, Total, Lokasi, Names – Position, Aktivitas, kwitansi (tambah/hapus baris); "Tambah Kunjungan" untuk company/project/tanggal lain; subtotal per kunjungan + per tanggal + Cash/CC/Total. Draft lama dikelompokkan ulang otomatis saat diedit
- [x] Halaman Project: filter per customer; tombol Tambah Customer / Tambah Project untuk semua karyawan (permintaan 2026-10-05); staf hanya menambah (tidak mengubah/menghapus), project baru dari staf selalu aktif, ID project disarankan otomatis (PRJ-berikutnya). Di form reimburse: "+ Customer baru" / "+ Project baru" per kunjungan, langsung terpilih setelah disimpan
- [x] Revenue project dihapus (2026-10-05): stat Total revenue, kolom Revenue & Selisih, tombol/dialog/action Input Revenue, pilihan modul REVENUE di Setting Approval. Tabel & approval lama dibiarkan (tanpa migrasi destruktif)
- **Cek form kunjungan:** [x] migrasi `reimburse_new_acquisition` · [x] company tidak lagi dibuat otomatis dari form · [x] 3 test baru (master-only + New Acquisition, perataan kunjungan → baris, `itemsToVisits`) · [x] 389 test lulus · [x] smoke `/reimburse/baru` · [ ] klik isi & ajukan lewat UI
- **Cek 14.5:** [x] migrasi `project_code` · [x] 4 DB/unit test baru · [x] 372 test lulus · [x] halaman cetak: Staf tidak bisa membuka rekap orang lain · [ ] klik & cetak lewat UI

### 14.6 Cuti ✅
- [x] Filter/query cuti per bulan (`/cuti?bulan=`; cuti lintas bulan tampil di kedua bulan + ringkasan hari disetujui)
- [x] Kalender built-in tampilan bulan dengan blok highlight (cuti, libur, Direktur cuti) — komponen `LeaveCalendar`, di `/cuti/kalender`
- [x] "Pemutihan": Admin menyesuaikan saldo cuti karyawan secara manual (tambah/kembalikan hari) dengan alasan, tercatat di audit — `/cuti/saldo` (kolom Penyesuaian + tombol Sesuaikan + riwayat); saldo minus terbawa ke tahun berikutnya
- **Cek 14.6:** [x] migrasi `leave_adjustment` (`LeaveBalance.adjustment` + tabel `LeaveAdjustment`, juga dipakai potong cuti 14.7) · [x] unit test carry over minus + 4 DB test · [x] 381 test lulus · [ ] klik lewat UI

- [x] Kalender di dashboard (Admin & Staf) yang menandai hari ada karyawan cuti (highlight + keterangan nama/jenis). **Semua karyawan melihat cuti semua karyawan** (keputusan user 2026-10-02) — hapus pembatasan Staf di kartu "Kalender Libur & Cuti" dashboard

### 14.7 Absensi ✅ (GPS ditunda)
- [ ] ⏸ GPS (dalam/luar kantor) — **ditunda** (keputusan user 2026-10-02)
- [x] Tombol **Appeal** untuk satu hari tidak masuk (tidak bisa clock in): pilih alasan **Sakit** atau **Kunjungan keluar** + keterangan teks (tanpa lampiran). Diajukan untuk hari yang sudah lewat, maks 7 hari sejak tanggal tidak hadir
- [x] Appeal butuh approval **Bu Ika**; appeal milik Bu Ika → Ko Rudy / Ko Leonard (salah satu). Setelah disetujui, status hari itu berganti "Sakit" / "Kunjungan keluar" (bukan Tidak hadir)
- [x] Tidak hadir tanpa alasan: 7 hari sejak tanggal tidak hadir untuk appeal; lewat tanpa appeal yang disetujui → job harian memotong **1 hari saldo cuti** per hari (saldo boleh **minus**, mengurangi jatah berikutnya); tercatat di audit & riwayat absensi
- **Cek 14.7:** [x] migrasi `attendance_appeal` (modul approval ATTENDANCE_APPEAL, nomor `APL/…`) · [x] job `attendance.deduct` harian 01:00 WIB (hanya tanggal ≥ `AppSetting attendance.deductionStartDate` = hari pertama job berjalan; appeal menunggu tidak dipotong; sekali per tanggal) · [x] riwayat absensi: tombol Appeal, status Sakit / Kunjungan keluar / Appeal menunggu, "Saldo cuti dipotong"; rekap Admin + kolom Sakit, Kunjungan, Cuti dipotong · [x] 5 DB test · [x] 386 test lulus · [ ] klik Appeal & Setujui lewat UI

## Fase 15 — Permintaan 2026-10-12 ✅ (sisa: uji klik UI)

Keputusan user (2026-10-12): konfirmasi ulang password untuk fitur Admin; approval Ci Ika untuk perubahan
dokumen, sertifikat/ijazah, data diri & keluarga; divisi HR & Finance ikut alur Umum; tambah project & customer
hanya Sales + Admin; cutoff project per tahun kalender; tanggal berlaku dokumen opsional (yang diisi saja yang
diingatkan); Cash → Personal, CC → Corporate; jenjang ijazah SMA/SMK, D1–D4, S1–S3.

### 15.1 Perapian cepat ✅
- [x] (1) Menu/tab "Aset Saya" → **Inventory Kantor**
- [x] (17) Kartu "Distribusi Divisi" di halaman Karyawan dihapus
- [x] (12) Names – Position wajib untuk semua tipe reimburse **kecuali Transport**
- [x] (14) Email ke approver saat pengajuan cuti — alur sudah ada (butuh `npm run worker` jalan); isi email kini memuat tanggal, jumlah hari kerja, alasan (reimburse: total; klaim: kategori & nominal)
- **Cek 15.1:** [x] 2 test baru · [x] 396 test lulus · [x] smoke `/karyawan`, `/profil/aset`, `/reimburse/baru` · [ ] klik lewat UI

### 15.2 Payment Personal / Corporate ✅
- [x] (11) `PaymentMethod` CASH/CC → PERSONAL/CORPORATE (migrasi data: Cash → Personal, Kartu Kredit → Corporate) — reimburse, expense project, koreksi, cetak
- [x] (16) Ringkasan reimburse: Subtotal Personal / Subtotal Corporate / Total (form, detail, daftar, cetak)
- **Cek 15.2:** [x] migrasi `payment_personal_corporate` (rename enum & kolom `totalPersonal`/`totalCorporate`, data tetap) · [x] 396 test lulus · [x] smoke reimburse & cetak

### 15.3 Sertifikat & ijazah ✅
- [x] (2) Masa berlaku **wajib** diisi, kecuali dicentang **"Tidak ada masa berlaku / Permanent"**
- [x] (3) Sertifikat profesional: kolom Nomor → dropdown **Level** (Level 1 / 2 / 3)
- [x] (4) Ijazah: Nama → **Gelar** (bebas), Penerbit → **Lembaga** (bebas), Nomor → **Jenjang** (SMA/SMK, D1–D4, S1–S3), tanggal → **Tanggal mulai** & **Tanggal lulus** (ijazah tidak ikut pengingat masa berlaku)
- [x] (5) Semua upload dokumen hanya **PDF** (dokumen, sertifikat, kandidat, dll.) — dicek dari isi file di server; file JPG/PNG lama tetap bisa diunduh
- **Cek 15.3:** [x] migrasi `certificate_level_degree` (enum `EducationLevel`, kolom `level`, `degree`, `graduationDate`; ijazah lama: tanggal lulus = tanggal lama, tanpa masa berlaku) · [x] test schema & upload diperbarui · [x] 397 test lulus · [x] smoke sertifikat, dokumen, approval, biodata

### 15.4 Divisi dinamis ✅
- [x] (7) Divisi jadi master data: Umum, Engineer, Sales, Direktur, **HR**, **Finance**, bisa ditambah Admin di Setting
- [x] Divisi baru default ikut alur approval **Umum** (bisa diubah di Setting Approval); tipe reimburse & laporan mengikuti
- [x] Migrasi dari enum `Division` tanpa kehilangan data
- **Cek 15.4:** [x] migrasi `division_master` (tabel `Division`, kolom divisi → kode teks, HR & Finance ikut Umum, tipe reimburse Umum dibuka untuk HR & Finance) · [x] Setting → **Divisi** (tambah, ubah nama/acuan, nonaktifkan bila tanpa karyawan aktif) · [x] engine: alur divisi → alur divisi acuan → alur semua divisi · [x] 4 DB test baru · [x] 401 test lulus · [x] smoke halaman yang menampilkan divisi

### 15.5 Project & customer ✅
- [x] (8) Tambah project & customer hanya **divisi Sales + Admin** (server & UI; form reimburse menyesuaikan)
- [x] (13) Cutoff **per tahun kalender**: total biaya, persentase & daftar biaya per tahun; pilihan tahun untuk melihat **history**
- **Cek 15.5:** [x] `canAddCustomerProject` (Admin / divisi Sales) dicek di action; tombol tambah & tautan di form reimburse disembunyikan untuk divisi lain ("Hubungi tim Sales atau Admin") · [x] `projectTotals(…, year)`, `projectYears`, filter `?tahun=` di daftar & detail project · [x] 2 DB test baru · [x] 403 test lulus · [x] smoke Andi (Engineer) & Sinta (Sales)

### 15.6 Tolak & revisi (OI-05) ✅
- [x] (10) Approver bisa **Tolak** dengan alasan; pemohon melihat alasan, **edit/revisi** lalu **ajukan ulang** (approval mulai lagi dari level 1); berlaku untuk semua modul pengajuan; email ke pemohon
- **Cek 15.6:** [x] `rejectRequest` (alasan wajib, step & pengajuan → REJECTED, `REJECT_EFFECTS`, audit `REJECT`, email `approval-rejected` ke pemohon) · [x] `restartApproval` (hapus approval lama yang ditolak, bangun ulang dari L1; nomor dokumen tetap) · [x] revisi: reimburse (Revisi / Ajukan Ulang di detail, filter "Ditolak"), cuti & klaim (tombol Revisi di tabel), expense (Revisi di detail project), sertifikat (simpan = ajukan ulang), appeal (appeal lagi dalam batas 7 hari) · [x] alasan tolak tampil di riwayat approval & tabel pemohon · [x] 3 DB test baru · [x] 406 test lulus · [ ] klik Tolak & Revisi lewat UI

### 15.7 Approval perubahan data karyawan oleh Ci Ika ✅
- [x] (6) Perubahan **data diri, data keluarga, dokumen, sertifikat & ijazah** oleh karyawan tidak langsung tersimpan: jadi permintaan perubahan → disetujui **Ci Ika** baru diterapkan (milik Ci Ika → Fallback). Sertifikat: alur jadi Ci Ika saja
- [x] Karyawan melihat status "Menunggu persetujuan" + isi perubahan; Ci Ika melihat sebelum → sesudah di Approval
- **Cek 15.7:** [x] migrasi `profile_change_request` (tabel `ProfileChangeRequest`, enum `ProfileChangeKind`, modul approval `PROFILE_CHANGE`, nomor `PRF/…`) · [x] data milik sendiri (siapa pun role-nya) → permintaan; Admin ke karyawan lain → langsung · [x] validasi saat mengajukan = validasi saat diterapkan (dry-run transaksi) · [x] file dokumen yang menunggu bisa dibuka approver · [x] hapus sertifikat terverifikasi milik sendiri lewat persetujuan · [x] panel "Perubahan data" di semua tab Profil Saya (menunggu / ditolak + alasan / disetujui) · [x] DB dev: alur CERTIFICATE → Ci Ika, alur PROFILE_CHANGE → Ci Ika (tercatat di audit) · [x] 4 DB test baru · [x] 410 test lulus · [ ] klik ajukan & setujui perubahan lewat UI

### 15.8 Pengingat masa berlaku dokumen ✅
- [x] (9) Upload dokumen punya kolom **Berlaku sampai** (opsional); yang diisi ikut pengingat H-30 (email) bersama sertifikat
- [x] Kartu notifikasi yang mudah terlihat di **dashboard** (karyawan: dokumen/sertifikat miliknya; Ci Ika / Admin: semua karyawan) + tautan langsung ke halaman perbaikan
- **Cek 15.8:** [x] migrasi `document_valid_until` (`Document.validUntil`, `ReminderKind.DOCUMENT`) · [x] isian "Berlaku sampai (opsional)" di setiap slot dokumen + badge sisa masa berlaku · [x] job worker `reminder.document` 07:00 WIB (H-30, sekali per dokumen per tanggal) · [x] banner merah `ExpiryAlert` di bawah judul dashboard (≤ 30 hari lagi & sudah lewat ≤ 90 hari) · [x] 1 DB test baru · [x] 411 test lulus · [ ] cek tampilan banner di browser

### 15.9 Admin bisa mengubah datanya sendiri di Profil Saya ✅ (koreksi 2026-10-12)
- [x] (15) Maksud user: walau login sebagai Admin, fitur Admin di **Profil Saya** tetap terkunci. Perbaikan: Admin mendapat tautan **"Ubah Akun & Pekerjaan"** (ke `/karyawan/[id]/edit`) dan bisa **menambah / mengubah / menghapus Inventory Kantor** miliknya
- [x] "Mode Admin" (konfirmasi ulang password) yang sempat dibuat **dihapus** sesuai permintaan user
- **Cek 15.9:** [x] 411 test lulus · [x] smoke Ika: `/profil` ada tautan ubah, `/profil/aset` ada tombol Tambah Inventory, halaman Admin tanpa kunci
### 15.10 Perbaikan setelah uji user (2026-10-13) ✅
- [x] Bug: simpan sertifikat dengan Level → "Level tidak valid" (form mengirim hasil transform schema; server mem-parse ulang). Form kini mengirim isian asli & schema aman di-parse dua kali (+ test). Ini juga yang membuat revisi sertifikat gagal
- [x] Antrian approval perubahan data: ringkas ("Ubah data diri · Yosep") + tombol **Lihat perubahan (n)** → tabel Data | Sebelum | Sesudah (juga di panel Profil Saya)
- [x] Perubahan data yang ditolak: form Data Diri terisi usulan yang ditolak + alasan, tombol "Ajukan Ulang Perubahan"; diajukan ulang dengan nomor yang sama, approval mulai lagi dari L1 (keluarga / dokumen / sertifikat: ubah lagi data yang sama = revisi)
- [x] Alur approval yang belum diputuskan tampil "Menunggu approval Admin / Approver" (bukan nama); yang sudah diputuskan tetap menampilkan siapa yang menyetujui / menolak
- **Cek 15.10:** [x] 413 test lulus · [x] uji di browser (Andi): tambah sertifikat Level 2 + Permanent tersimpan · [x] `/approval` (Ika): tombol Lihat perubahan, label peran

### 15.11 Lonceng notifikasi (2026-10-13) ✅
- [x] Ikon lonceng di topbar (semua halaman) dengan angka merah: dokumen/sertifikat yang akan/sudah habis masa berlakunya (karyawan: miliknya; Admin: semua), pengajuan yang menunggu persetujuan user (Approver/Admin), pengajuan milik user yang ditolak 30 hari terakhir. Klik → langsung ke halaman terkait
- [x] Tanpa tabel baru — dihitung dari data terkini (`services/notifications.ts`); sertifikat yang dihapus pemohon tidak dihitung sebagai "ditolak"
- **Cek 15.11:** [x] 1 DB test · [x] 414 test lulus · [x] smoke Andi / Yosep / Ika

### 15.12 Bukti sakit untuk appeal (2026-10-14) ✅
- [x] Appeal alasan **Sakit**: upload **surat keterangan sakit (WAJIB sejak 2026-10-14, PDF)** di dialog Appeal (muncul hanya saat Sakit dipilih). Migrasi `appeal_sick_note` (`AttendanceAppeal.fileKey`, `fileName`)
- [x] File tampil di riwayat absensi pemohon & di antrian approval (bisa dibuka approver; staf lain tidak); appeal Kunjungan keluar tidak menyimpan file
- **Cek 15.12:** [x] 1 DB test · [x] test lulus · [x] smoke `/absensi`, `/approval`

### 15.13 Appeal rentang tanggal (2026-10-14) ✅
- [x] Dialog Appeal punya **"Sampai tanggal (opsional)"**: satu appeal (satu nomor, satu approval, satu surat sakit) untuk beberapa hari berturut-turut. Sabtu, Minggu & libur dalam rentang dilewati
- [x] Validasi: akhir ≥ mulai & sebelum hari ini, mulai masih dalam batas 7 hari, tidak ada hari kerja yang sudah absen / cuti, tidak beririsan appeal lain. Migrasi `appeal_date_range` (`AttendanceAppeal.endDate`)
- [x] Riwayat & rekap absensi, potong cuti otomatis, dan ringkasan di antrian approval memperhitungkan seluruh rentang
- **Cek 15.13:** [x] 2 DB test · [x] 417 test lulus · [x] smoke `/absensi`, `/approval`

### 15.14 Permintaan 2026-10-16 ✅
- [x] Form ijazah: **Tanggal mulai dihapus** — cukup Tanggal lulus (kolom `startDate` diisi = tanggal lulus)
- [x] Saldo cuti: kata "tersisa" dihapus ("15 / 15 hari")
- [x] **Approval hanya untuk upload sertifikat profesional.** Data diri, keluarga, dokumen, ijazah, dan hapus sertifikat langsung tersimpan (permintaan perubahan 15.7 tidak dipakai lagi untuk data baru; yang masih menunggu tetap bisa diproses di Approval)
- [x] Kategori klaim kesehatan **Obat-obatan** (migrasi `health_category_medicine` + seed)
- [x] **Cetak / PDF klaim kesehatan** `/cetak/kesehatan?tahun=&karyawan=` — rekap per orang per tahun: plafon, terpakai, menunggu, sisa, daftar klaim (kategori, status, bulan bayar, diajukan, disetujui), kolom tanda tangan. Form cetak di halaman Kesehatan (Admin bisa pilih karyawan)
- [x] Urutan kategori kesehatan: Rawat Jalan Dokter, Obat-obatan, Vitamin, Kacamata (`HealthCategory.sortOrder`, migrasi `health_category_order`; kategori baru di akhir, lalu A–Z)
- [x] **Export reimburse ke Excel** `/api/export/reimburse?bulan=YYYY-MM&karyawan=<id>|semua` (library `exceljs`): sheet *Detail* (satu baris per item, filter + header beku + total) & *Ringkasan* per karyawan (disetujui / menunggu / ditolak, Personal / Corporate). Tombol "Export Excel" di halaman Reimburse; Admin bisa pilih "Semua karyawan"; staf hanya miliknya
- **Cek 15.14:** [x] 3 DB test baru · [x] smoke Andi & Ika (export 200 / 403)

## Fase 16 — Inventaris & Peminjaman Unit Demo (Product Trial Form, permintaan 2026-11-17)

Alur (direvisi user 2026-11-17): Engineer/Sales mengajukan dengan **kegunaan Backup Unit** (pengganti sementara unit
customer yang bermasalah) **atau POC** (pengujian di customer) → **approval Ko Yosep** (Approval Center, modul
`DEMO_LOAN`) → muncul di **Operational (Devi)** → Devi mencetak Product Trial Form & barang diantar → menjelang jatuh tempo
email peringatan ke **pemohon & Operational** (tidak ke perusahaan peminjam) → barang kembali, Devi mengecek & menaruh di
posisi yang sesuai. Akses: divisi Engineer & Sales + Admin + Operational (Setting, khusus Admin). Nomor form
`NNN/AMI-PTF/<bulan Romawi>/<tahun>`, terbit saat diajukan, urut per tahun, nomor awal diatur Admin. Peringatan: 1 bulan
sebelum jatuh tempo (pinjaman < 1 bulan: 1 minggu sebelum). Setiap unit punya **Riwayat Unit** (setiap edit + setiap
pengajuan pinjam).

### 16.1 Data, akses & rak ✅
- [x] Modul Inventaris dinyalakan (`FEATURES.inventory = true`); akses per user (`inventory-access.ts`): lihat = Admin,
      Operational, divisi Engineer & Sales; kelola = Admin & Operational. Menu, layout, setiap page & aksi memakai aturan ini
- [x] Setting → **Inventaris & Rak** (Admin): pilih Operational (role apa pun, user aktif), daftar rak (kolom × baris,
      catatan; ubah, hapus rak kosong, pulihkan nama yang dihapus, tolak memperkecil bila ada unit di posisi yang hilang)
- [x] Unit: **Rak + Posisi** (posisi mengikuti ukuran rak; satu posisi banyak unit), kolom Lokasi di tabel & detail;
      Engineer/Sales hanya melihat (tanpa tombol kelola)
- [x] Migrasi `storage_rack` (tanpa drift)
- [x] **Serah terima ke karyawan dihapus dari Inventaris** (permintaan user: unit tidak pernah diserahkan ke karyawan):
      tombol Pinjamkan/Kembalikan, kolom Pemegang, filter & aksi server-nya. Diganti filter "Di rak / Tidak di rak",
      kartu "Di rak / Tidak di rak", dashboard Admin "Unit di rak". Data lama `AssetAssignment` dibiarkan
- **Cek 16.1:** [x] unit test posisi & validasi · [x] 5 DB test (akses, Operational, rak, lokasi) · [x] uji browser 16/16
  (Admin, Devi Operational di HP, Andi Engineer lihat saja, axe 0) · [x] lint/typecheck · [x] test penuh: 3 gagal lama
  dari `main` (label "Staff", alur Overtime Ko Yosep, nomor `OVT/2026/10`) — bukan dari fase ini

### 16.2 Pengajuan, approval Ko Yosep & antrian Operational ✅ (direvisi 2026-11-17)
- [x] Tabel `DemoLoan` + `DemoLoanItem` (migrasi `demo_loan` + `demo_loan_approval`, tanpa drift). Status: Menunggu
      approval → Disiapkan (antrian Operational) / Ditolak / Dibatalkan (Dipinjam & Selesai dipakai 16.3 & 16.5)
- [x] Menu Inventaris punya sub-menu **Daftar Unit** & **Peminjaman** (`/inventory/peminjaman`): daftar + filter status
      ("Pengajuan saya", Menunggu approval, Disiapkan, …), form **Ajukan** (`/baru`, juga dari tombol di detail unit),
      detail, **Ubah / Revisi** (`/[id]/ubah`)
- [x] Form: **Kegunaan** (kartu Backup Unit / POC, wajib), pilih unit (cari nama/SN/rak; unit yang sedang diajukan /
      dipinjam nonaktif + alasannya; SN & posisi rak otomatis), peminjam **hybrid** dengan **dropdown bergaya sistem**
      (Base UI Autocomplete: saran dari Customer, nama yang sama ditautkan, nama lain tersimpan di peminjaman saja), PIC
      (up:), email PIC (kontak saja), Sales Person (karyawan aktif divisi Sales; pemohon Sales terpilih otomatis), tanggal
      mulai (hari ini s/d 1 tahun) + lama (hari/minggu/bulan; *diganti tanggal selesai, lihat tambahan "jangka pinjam
      berbasis tanggal"*) → **jatuh tempo = hari terakhir** (14 Mar + 1 bulan → 13 Apr),
      keperluan. Draft sementara & peringatan tinggalkan halaman seperti form lain
- [x] Diajukan → nomor form terbit (counter `NumberSequence` PTF bulan 0) + **approval engine modul `DEMO_LOAN`** (Approval
      Flow, seed: Ko Yosep). Ko Yosep menyetujui / menolak / membatalkan persetujuan di Approval Center atau langsung di
      halaman detail. Ditolak → pemohon revisi & ajukan ulang (nomor sama, approval dari awal) atau batalkan (approval
      yang menunggu ditutup "Dibatalkan pemohon", tidak muncul sebagai "ditolak"). Persetujuan dibatalkan sebelum diantar
      → kembali menunggu
- [x] Disetujui final → status **Disiapkan** = antrian Operational: lonceng `loanqueue` (Operational & Admin) + email
      "Siapkan" ke Operational (belum diatur → Admin); Operational memilih **Item Sender**
- [x] Unit dikunci (`FOR UPDATE`) selama Menunggu approval / Disiapkan / Dipinjam → tidak bisa diajukan dua kali; unit yang
      pernah diajukan tidak bisa dihapus. Daftar Unit menampilkan status pinjamnya
- [x] Detail unit: tombol **Ubah Unit** (Admin & Operational), daftar **Peminjaman**, dan **Riwayat Unit** dari audit log:
      unit didaftarkan, setiap perubahan (siapa, kapan, kolom: sebelum → sesudah, termasuk lokasi rak), diajukan pinjam /
      diajukan ulang / dikeluarkan dari pengajuan / dibatalkan, keputusan approval (hanya selama unit ada di pengajuan itu)
- [x] Setting → Inventaris & Rak: **Nomor Product Trial Form** (nomor terakhir tahun ini, mis. lanjut dari form manual;
      tidak boleh di bawah nomor yang sudah terpakai)
- [x] DB dev: Approval Flow `DEMO_LOAN` → Ko Yosep ditambahkan (sama dengan seed). Lingkungan lain: Admin menambahkannya di
      Setting → Approval Flow (modul "Peminjaman Unit"), atau `db:seed` yang hanya menambah flow yang belum ada
- **Cek 16.2:** [x] 9 unit test (jatuh tempo, nomor, validasi, kunci lonceng) · [x] 9 DB test (ajukan + approval, kunci
  unit, batal, setuju → Operational, Item Sender, batalkan persetujuan, tolak → revisi, riwayat unit, nomor, email) ·
  [x] uji browser 27/28 (Ika Setting, Sinta ajukan dengan dropdown baru, Yosep tolak lalu setujui, Devi Operational di
  HP, Andi lihat saja; tanpa geser samping di HP). 1 catatan axe: saat daftar saran Autocomplete **terbuka**, Base UI
  menandai sisa halaman `aria-hidden` (pola combobox modal untuk pembaca layar, tidak bisa dimatikan); Tab langsung
  menutup daftar & menghapus tanda itu, form tertutup axe 0 · [x] lint/typecheck · [x] test penuh 580 lulus, 3 gagal lama
  dari `main`

### 16.3 Cetak Product Trial Form & pengantaran ✅
- [x] Logo resmi dari user (`src/assets/brand/artha-mitra-logo.png`, dipotong ruang kosongnya) & identitas kantor di satu
      tempat (`lib/company.ts`). Telepon memakai Product Trial Form 2025 — **menunggu konfirmasi** (HAF 2023 memuat nomor
      lain); awalan "Jl." alamat terpotong di foto
- [x] Halaman cetak `/cetak/peminjaman/[id]` (tanpa sidebar, tombol Simpan PDF), meniru form kertas: kop logo + "Product
      Trial Form" + nomor; kotak Date (tanggal mulai) / Sales Person / Prepared By (pemohon) / Trial Periode ("1 Month
      (13 April 2025)", bahasa Inggris seperti form); Lend To + up:; tabel Item / Qty / Part Number + semua S/N (unit sama
      dikelompokkan) / Remarks (kegunaan + keperluan); tanda tangan Operational / Sales Person / Item Sender (nama
      tercetak), Received By (Name & Date, terisi setelah diantar); alamat di kaki. **Satu lembar A4** (`@page` hanya di
      halaman ini), latar putih. Bisa dibuka semua user Inventaris sejak disetujui
- [x] Operational: pilih Item Sender (yang memilih tercatat sebagai "Operational" di form) → Cetak Form → **Sudah Diantar**
      (tanggal ≤ hari ini & ≥ tanggal pengajuan, nama penerima opsional; Item Sender wajib) → status **Dipinjam**,
      keluar dari antrian Operational, tercatat "Diantar ke peminjam" di Riwayat Unit. Setelah diantar persetujuan tidak
      bisa dibatalkan & Item Sender tidak bisa diganti; form bisa dicetak ulang (Received By terisi)
- [x] Migrasi `demo_loan_delivery` (`operationalId`, `deliveredAt`, `receivedByName`; tanpa drift)
- [x] Hardware Admission Form (HAF) ditunda saat itu (user belum yakin kegunaannya) — dikerjakan di 16.5 setelah jelas
      (2026-11-18: form penerimaan barang yang kembali, setelah dicek)
- **Cek 16.3:** [x] unit test teks form (tanggal & Trial Periode bahasa Inggris) · [x] DB test Sudah Diantar (aturan,
  status, riwayat unit, antrian, kunci setelah diantar) · [x] uji browser 14/14 (isi form, Qty per part number, nama
  tanda tangan, logo, PDF tepat 1 lembar, Sudah Diantar, cetak ulang, Andi lihat saja; axe 0) · [x] lint/typecheck

### Tambahan 2026-11-17: kegunaan "Lainnya" & kepemilikan unit ✅
- [x] Kegunaan ketiga **Lainnya** (kartu di form) + kolom **Detail kegunaan** wajib (3–200 karakter); detail tampil di
      daftar, detail, Approval Center, email, Remarks form cetak, dan riwayat unit. Detail diabaikan untuk Backup Unit/POC
- [x] Unit punya **Kepemilikan**: Milik AMI (bawaan, unit lama otomatis) / **Principal** / **Distributor** + nama
      pemiliknya (wajib bila bukan AMI). Daftar Unit: filter Kepemilikan, label "Principal · Cisco", kartu Total unit
      memisahkan milik AMI vs titipan; detail unit & pemilih unit di form pinjam menampilkan pemiliknya (bisa dicari);
      ringkasan Approval Center menandai unit titipan; perubahan kepemilikan tercatat di Riwayat Unit
- [x] Migrasi `loan_purpose_other_asset_ownership` (tanpa drift)
- **Cek:** [x] unit test (teks kegunaan, kepemilikan, validasi) · [x] DB test (detail Lainnya, unit principal di pilihan,
  Approval Center, riwayat) · [x] uji browser 15/15 (Ika daftar unit principal + filter, Sinta di HP: Lainnya + detail
  wajib, cari unit titipan; axe 0, tanpa geser samping) · [x] lint/typecheck

### Tambahan 2026-11-17: jangka pinjam berbasis tanggal ✅
- [x] Form: **Tanggal mulai** & **Tanggal selesai (jatuh tempo)** menggantikan "lama + satuan"; kotak **Lama pinjam**
      dihitung langsung dalam tahun / bulan / hari (mis. "1 tahun 2 bulan 5 hari"), bawaan 1 bulan, tanggal selesai
      dibatasi ≥ mulai & maks. 2 tahun. Detail, daftar, Approval Center, email, riwayat unit, & form cetak memakai hitungan
      yang sama
- [x] Migrasi `loan_period_dates` (hapus `durationValue` / `durationUnit` / enum `LoanDurationUnit`; tanpa drift)
- **Cek:** [x] unit test hitungan (inklusif, lintas tahun, akhir bulan, batas 2 tahun) · [x] DB test · [x] uji browser
  12/12 (hitungan langsung, tolak tanggal salah, detail tersimpan, HP tanpa geser samping, axe 0) · [x] lint/typecheck

### 16.4 Peringatan jatuh tempo & perpanjangan ✅ (2026-11-18)
Keputusan user: email pengirim **`ami.zoom@arthamitra.co.id`** (dipasang Tim IT di `.env.production`, lihat
07-DEPLOYMENT §4.4); mekanisme dijelaskan dulu lalu disetujui, dengan **secure coding**. Pertanyaan yang belum dijawab
memakai rekomendasi: satu akun untuk semua email aplikasi; jadwal H-7 / H-1 / terlambat tiap 7 hari; Sales Person tidak
ikut dikirimi; perpanjangan lewat approval Ko Yosep.
- [x] Job worker harian `reminder.demo-loan` (07:00 WIB) untuk peminjaman **Dipinjam**: **H-7** (dilewati bila jangka
      pinjam pendek), **H-1** (atau hari H), **terlambat** H+1 lalu **tiap 7 hari** selama barang belum kembali. Email ke
      **pemohon** (bila aktif) & **Operational** (belum diatur → Admin); **perusahaan peminjam / PIC tidak dikirimi**.
      Balasan pemohon diarahkan ke Operational dan sebaliknya (Reply-To)
- [x] Anti-dobel & tahan worker mati: tabel `DemoLoanReminder` unik per peminjaman + jatuh tempo + tahap, diisi
      `INSERT … ON CONFLICT DO NOTHING` (hanya baris baru yang dibuatkan email); worker mati beberapa hari → hanya tahap
      terbaru yang dikirim; jatuh tempo diperpanjang → tahap mulai lagi
- [x] Lonceng pemohon & Operational: "Peminjaman … jatuh tempo N hari lagi" (kuning, mulai H-7) / "terlambat N hari"
      (merah); dihapus → muncul lagi saat terlambat & tiap 7 hari terlambat
- [x] **Terlambat** dihitung (tidak disimpan): badge di daftar & detail, filter **Terlambat** di daftar, keterangan "Jatuh
      tempo N hari lagi / Terlambat N hari" di kolom Periode, kalimat status di detail
- [x] **Perpanjangan**: tombol **Ajukan Perpanjangan** di detail (pemohon / Operational / Admin, selama Dipinjam): tanggal
      selesai baru (setelah jatuh tempo sekarang, tidak sebelum hari ini, maks. 2 tahun sejak mulai) + alasan → approval
      engine modul **`DEMO_LOAN_EXTENSION`** yang memakai Approval Flow "Peminjaman Unit" (tidak bisa diatur terpisah di
      Setting). Satu yang menunggu per peminjaman; pengaju bisa membatalkan; disetujui → jatuh tempo pindah, tercatat di
      Riwayat Unit ("Jatuh tempo diperpanjang"), Operational dapat email "[Diperpanjang]"; persetujuan dibatalkan →
      jatuh tempo kembali; ditolak → boleh ajukan lagi; barang kembali → perpanjangan yang menunggu ditutup otomatis
- [x] Kartu **Perpanjangan** di detail (riwayat, status, alasan, approval stepper, Setujui / Tolak untuk approver);
      link email / lonceng / Approval `/inventory/peminjaman/perpanjangan/[id]` diteruskan ke detail peminjaman
- [x] Secure coding: semua aturan dicek ulang di server (Zod + service, baris `DemoLoan` dikunci `FOR UPDATE`); subjek
      email dibersihkan dari karakter kontrol (anti header injection), penerima & Reply-To wajib satu alamat polos, isi
      email di-escape React; password SMTP hanya di `.env.production` service worker (TLS wajib, sudah dari Tahap 6);
      kunci lonceng `loandue:` masuk whitelist validator
- [x] Migrasi `demo_loan_due_reminder` (enum `ApprovalModule` + `DEMO_LOAN_EXTENSION`, enum `DemoLoanExtensionStatus`,
      tabel `DemoLoanExtension` & `DemoLoanReminder`; tanpa drift)
- [x] Dokumen: 07-DEPLOYMENT §4.4 langkah memasang akun email + troubleshooting; `.env.production.example`
- **Cek 16.4:** [x] unit test tahap pengingat, label, kunci lonceng, batas perpanjangan, header email · [x] 8 DB test
  (jadwal & anti-dobel, catch-up, penerima, lonceng, aturan & alur perpanjangan, batal / barang kembali, header email) ·
  [x] uji browser 26/28 + 2 dicek ulang (yang gagal = teks harapan skrip; Leonard Admin: lonceng, daftar & filter
  Terlambat, ajukan / batalkan / setujui perpanjangan, HP tanpa geser, axe 0, link perpanjangan, riwayat unit) ·
  [x] lint/typecheck · [x] test penuh 602 lulus, 3 gagal lama dari `main`
- Belum: perpanjangan untuk peminjaman yang belum diantar (tidak perlu: jatuh tempo baru dipantau setelah Dipinjam)
### Tambahan: rekap kesehatan bulanan, pagination Riwayat Unit & Daftar Unit ✅ (2026-11-19)
- [x] **Kesehatan → Rekap bulanan (PDF)**: pilih karyawan (Admin: satu / **Semua karyawan**; staf: dirinya) & bulan (hanya
      bulan yang punya klaim menunggu / disetujui) → `/cetak/kesehatan?bulan=YYYY-MM&karyawan=<id>`: semua klaim menunggu /
      disetujui berdasarkan **tanggal klaim**, per karyawan dengan plafon & sisa tahun itu; "Semua karyawan" diawali halaman
      ringkasan (jumlah klaim, menunggu, diajukan, disetujui per karyawan + total). Query `healthMonthlyGroups`: selain
      Admin selalu hanya miliknya sendiri (parameter karyawan diabaikan); bulan & id divalidasi. Mode `?ids=` tetap
      — **Revisi 2026-11-23 (user):** PDF kesehatan tanpa kartu plafon / menunggu approval & tanpa kolom Menunggu di
      ringkasan; "Total disetujui" hanya di rekap bulanan. Panel **Rekap bulanan (PDF)** dihapus dari halaman Kesehatan
      (user: filter bulan / semua di **Pilih & Ekspor** sudah cukup); mode `?bulan=` di halaman cetak tetap ada tapi tidak
      ditautkan. PDF Rekap Reimburse kembali A4 tegak (6 kolom, tanpa Status)
- [x] **Riwayat Unit** (detail unit): 10 per halaman lewat `?riwayat=<n>#riwayat` (server, bisa dibagikan, tanpa
      JavaScript); nomor di luar jangkauan → halaman terdekat
- [x] **Daftar Unit**: 25 per halaman (satu rak umumnya muat satu halaman) + pilihan **Per halaman** 10 / 25 / 50
      (`DataTable` opsi `pageSizeOptions`, muncul bila data lebih dari pilihan terkecil)
- **Cek:** [x] 2 DB test rekap (status, batas Desember → Januari, hak akses staf) · [x] uji browser 16/16 (data uji
  3 klaim + 30 unit, dibersihkan): form & pilihan, PDF semua karyawan 3 halaman, satu karyawan, bulan tidak valid, 25 &
  ganti 10 per halaman, riwayat di luar jangkauan, axe 0 · [x] test penuh 616 lulus, 3 gagal lama · [x] lint/typecheck
- Catatan: navigasi halaman Riwayat Unit belum terlihat di data dev (unit terbanyak 6 riwayat); riwayat tidak bisa dibuat
  tiruan tanpa meninggalkan audit permanen

### Tambahan: Daftar Unit dikelompokkan per rak ✅ (2026-11-19)
Permintaan user: Daftar Unit disortir per rak dengan sekat (Rak 1, lalu Rak 2, …).
- [x] Saklar **Kelompokkan per rak** (bawaan menyala): sekat per rak berisi nama rak, jumlah unit, dan yang sedang
      dipinjam; rak urut alami (Rak 2 sebelum Rak 10), isi rak urut posisi fisik (A1, A2, …, A10, B1) lalu nama & serial;
      **Tidak di rak** paling bawah; unit yang dipinjam tetap di bawah rak asalnya (posisinya disiapkan untuk kembali)
- [x] Pencarian & filter tetap berlaku (jumlah di sekat ikut hasil, rak tanpa hasil disembunyikan); klik judul kolom
      mengurutkan isi tiap rak; halaman yang dimulai di tengah rak bersekat "(lanjutan)"
- [x] `DataTable` mendapat opsi `groupBy` (dipakai tabel lain bila perlu): urut per kelompok sebelum paginasi; sekat =
      `<th scope="rowgroup">` per `<tbody>`, di HP grup kartu berlabel. Aturan urut di `lib/inventory.ts`
      (`sortUnitsByRack`, `rackGroupKey`, `rackGroupComparator`)
- **Cek:** [x] unit test urutan · [x] uji browser (data uji 2 rak + 12 unit, dibersihkan): sekat & urutan, lanjutan di
  halaman 2, pencarian, urut kolom, saklar, HP tanpa geser, axe 0 · [x] lint/typecheck

### Tambahan: Kalender Libur mengikuti libur nasional otomatis ✅ (2026-11-18)
Permintaan user: libur nasional tidak lagi diketik manual, diambil gratis, tampil langsung, minimal 1 tahun ke depan;
"kalau ada perubahan dicek lagi, kalau sudah tetap tanggal yang salah segera diperbaiki"; notifikasi ke Ci Ika (HR) &
Ko Rudy (Direktur). Versi pertama memakai API apipedia (langkah 1–4 dikerjakan user) — diganti kalender publik Google
karena apipedia baru punya data 2026 (Google: 2021–2027, gratis tanpa token).
- [x] Pembaca kalender Google `lib/holidays/google-calendar.ts` (feed Inggris = jenis, feed Indonesia = nama; validasi
      ketat; pengalihan hanya ke google.com) — diverifikasi dengan feed sungguhan: 17 libur nasional 19 Nov 2026 – 2027,
      cuti bersama terdeteksi benar
- [x] Service `services/holiday-sync.ts`: impor awal langsung; perubahan dicek ulang ≥ 20 jam lalu diterapkan / dibatalkan;
      rem > 6 perubahan; libur manual & yang dihapus Admin tidak disentuh; libur yang dihapus sinkronisasi bisa pulih;
      pengajuan cuti terdampak dicatat (saldo tidak dikoreksi otomatis); audit; advisory lock
- [x] Job worker `holiday.sync` **harian 06:00 WIB** + tombol **Sinkronkan sekarang** (Admin, `enqueueJob`, maks. sekali
      per menit) + email `holiday-change` & lonceng ke penerima (**Setting → Jatah Cuti → Atur Penerima**; kosong = Admin)
- [x] Kartu Kalender Libur: status, menunggu konfirmasi, ditahan, libur manual yang tidak ada di sumber, perubahan 30 hari
      + cuti terdampak; badge "Otomatis" di daftar libur
- [x] Migrasi `holiday_sync` (`Holiday.source` & `removedBySync`, `HolidayPendingChange`, `HolidayChange`; libur lama =
      MANUAL; tanpa drift). Token apipedia & file klien lama dihapus; 07-DEPLOYMENT §4.5
- **Cek:** [x] 5 unit test pembaca kalender · [x] 5 DB test (impor awal, pindah tanggal + cuti terdampak + penerima,
  batal & pulih, rem, sumber error) · [x] lint/typecheck
- Belum: keputusan HR soal cuti bersama (saklar `INCLUDE_CUTI_BERSAMA`); tombol "terapkan walau ditahan" (sementara: ubah
  manual)

### 16.5 Pengembalian & Hardware Admission Form ✅ (dikerjakan sebelum 16.4, 2026-11-18)
Keputusan user: alur di bawah disetujui; **kembali sepenuhnya** dulu (kembali sebagian belum pasti); segmen tengah nomor
HAF **dikosongkan**; unit yang akhirnya dipakai/dibeli customer **belum** dibuat (dicatat untuk nanti).
- [x] Detail peminjaman **Dipinjam** → tombol **Terima Pengembalian** (Admin & Operational) → halaman
      `/inventory/peminjaman/[id]/kembali`: tanggal kembali (≥ tanggal diantar, ≤ hari ini), **Dikembalikan oleh**
      (Returned By, opsional), lalu **cek setiap unit**: kondisi **Baik / Rusak / Tidak lengkap** (wajib dipilih; radio
      asli), catatan (wajib bila Rusak / Tidak lengkap), **rak & posisi** tempat ditaruh (bawaan = posisi semula; boleh
      dipindah atau "tidak disimpan di rak"), catatan umum. Semua unit wajib dicek — tidak ada pengembalian sebagian
- [x] Simpan → status **Selesai**, **nomor HAF terbit** (`NNN/AMI-HAF//<tahun>`, counter `NumberSequence` HAF bulan 0,
      urut per tahun), penerima = user yang mencatat (Prepared / Received By). Unit langsung **tersedia lagi**; posisi
      yang berubah tercatat sebagai perubahan **Lokasi** unit (oleh Operational) di Riwayat Unit; Riwayat Unit mencatat
      "Dikembalikan dari peminjam · Kondisi … · HAF …"
- [x] Unit yang kembali **Rusak / Tidak lengkap tetap ditaruh di rak & tetap bisa dipinjam**, tapi ditandai: badge
      "Kembali rusak / tidak lengkap" di Daftar Unit, peringatan di detail unit, keterangan di pemilih unit form pengajuan
      (sampai pengembalian berikutnya Baik)
- [x] Detail peminjaman Selesai: kalimat status (jumlah unit bercatatan), info Dikembalikan & No. HAF, tabel unit dengan
      **Kondisi kembali** & **Ditaruh di**; tombol **Cetak HAF**
- [x] Halaman cetak `/cetak/peminjaman/[id]/haf` meniru form kertas HAF: kop logo + "Hardware Admission Form" + nomor;
      **From :** peminjam + up: PIC; kotak Date (tanggal kembali) / Sales Person / Prepared By (penerima); tabel Item / Qty /
      Part Number + S/N **dengan kondisi** (Good / Damaged / Incomplete + catatan) / Remarks (rujukan nomor Product Trial
      Form, kegunaan, catatan); tanda tangan **Returned By** & **Received By** (Name, Date); alamat. Satu lembar A4
- [x] Setting → Inventaris & Rak: **Nomor form** kini untuk Product Trial Form **dan** Hardware Admission Form (lanjut
      dari nomor manual; tidak boleh di bawah nomor yang sudah terpakai)
- [x] Migrasi `demo_loan_return` (enum `ReturnCondition`; kolom pengembalian di `DemoLoan` & `DemoLoanItem`; tanpa drift)
- [x] Perbaikan kecil bersama: jarak baris breadcrumb saat turun baris di HP (link tidak saling menimpa, target ≥ 24px)
- **Cek 16.5:** [x] unit test nomor HAF & validasi form kembali · [x] 2 DB test (aturan: akses, tanggal, semua unit,
  posisi rak per baris; Selesai + HAF; unit pindah & riwayat; tersedia lagi; tanpa rak; nomor HAF lanjut dari Setting) ·
  [x] uji browser 32/32 (Leonard Admin: form kembali, pesan per unit, HP tanpa geser samping, detail Selesai, HAF 1
  lembar A4, badge Daftar Unit, riwayat unit, pemilih unit; axe 0; buka `/kembali` setelah Selesai → pindah ke detail) ·
  [x] lint/typecheck · [x] test penuh 588 lulus, 3 gagal lama dari `main`
- Belum: kembali sebagian (beberapa HAF per peminjaman), unit dibeli / dipakai customer (keluar dari stok, PO / invoice)

### 16.5b Revisi alur: Operational saja, PIC, pemilik unit di nomor, HAF sebelum kembali, asli + COPY ✅ (2026-11-19)
Keputusan user: Admin **tidak** boleh memposisikan diri sebagai Operational di alur peminjaman; "Sales Person" diganti
**PIC** (Engineer juga bisa mengajukan); HAF harus sudah ada **sebelum** barang kembali karena dibawa kurir AMI, lalu
Operational **wajib** mengisi pengecekan unit setelah barang tiba; PTF & HAF dicetak **asli + copy** (tanda "COPY" di atas
judul); segmen ketiga nomor PTF & HAF = **pemilik unit** (AMI / nama principal). Daftar Unit (kelola unit & rak) tetap
Admin & Operational. Rekomendasi yang disetujui: belum ada Operational → Admin hanya diberi peringatan; kurir dipilih dari
karyawan aktif; selama pengambilan pengingat & perpanjangan berhenti; batal pengambilan → nomor HAF tetap; satu tombol
cetak langsung 2 lembar; PIC = karyawan Engineer & Sales; "Nama PIC (up:)" → "Kontak Peminjam (up:)".
- [x] **Operational saja**: Item Sender, Sudah Diantar, jadwalkan / ubah / batalkan pengambilan, Pengecekan Unit,
      perpanjangan atas nama pemohon, lonceng antrian (`loanqueue`, `loanpickup`) & pengingat jatuh tempo hanya untuk user
      yang ditunjuk Operational (`isOperational`, dicek di server; halaman `/kembali` = `requireInventory("operate")`).
      Admin yang juga ditunjuk tetap boleh. Belum ada Operational aktif → email "Belum ada Operational" ke Admin saat
      disetujui + lonceng `loannoops` (danger, ke Setting → Inventaris & Rak); pengingat jatuh tempo hanya ke pemohon
- [x] **PIC** (kolom `picId`, dulu `salesPersonId`): karyawan aktif Engineer / Sales, pemohon Engineer / Sales terpilih
      otomatis; label di form, detail, daftar ("PIC: …"), Approval Center, email, kotak & tanda tangan PTF, kotak HAF.
      Kontak peminjam = `contactName` / `contactEmail` ("Kontak Peminjam (up:)"). Data lama tetap (ganti nama kolom)
- [x] **Pemilik unit di nomor**: `NNN/AMI-PTF/<pemilik>/<tahun>` & `NNN/AMI-HAF/<pemilik>/<tahun>` (`DemoLoan.unitOwner`);
      satu form satu pemilik (ditolak + peringatan langsung di pemilih unit, pratinjau "…/AMI-PTF/<pemilik>/…"); revisi
      mengganti segmen pemilik (urutan tetap, nomor approval ikut). Nomor yang sudah terbit tidak diubah
- [x] **Pengambilan** (status baru `PICKUP`): tombol **Jadwalkan Pengambilan** (tanggal ≤ 90 hari, ≥ tanggal diantar; kurir
      karyawan aktif) → nomor HAF terbit, HAF dicetak untuk kurir; **Ubah Jadwal** (nomor tetap), **Batalkan Pengambilan**
      (kembali Dipinjam, nomor tetap melekat). Perpanjangan menunggu ditutup; unit tetap tertahan ("Pengambilan" di
      Daftar Unit); kartu & filter "Pengambilan" di daftar peminjaman; Riwayat Unit mencatat jadwal / ubah / batal
- [x] **Pengecekan Unit** (dulu Terima Pengembalian): hanya untuk status Pengambilan, tanggal tiba ≥ tanggal pengambilan;
      isi sama (kondisi tiap unit, catatan, rak) → Selesai. HAF tidak lagi memuat kondisi (terbit sebelum dicek)
- [x] **Cetak asli + COPY**: PTF & HAF satu kali cetak = 2 lembar A4, lembar 2 bertanda **COPY** di atas judul
      (`components/print/form-copy.tsx`); HAF berisi Date = tanggal pengambilan, Prepared By = Operational penerbit,
      Received By = kurir, Returned By diisi tangan peminjam
- [x] Migrasi `20261119090000_demo_loan_pic_pickup` (enum `PICKUP`; ganti nama `salesPersonId`/`picName`/`picEmail`;
      `unitOwner` diisi dari unit; `pickupDate`, `courierId`, `hafPreparedById`; tanpa drift)
- **Cek:** [x] unit test nomor & pemilik, jadwal pengambilan, validasi PIC · [x] DB test 17 (Operational saja termasuk
  Admin ditolak, PIC Engineer, pemilik campur, revisi ganti pemilik, pengambilan, ubah/batal dengan nomor HAF sama,
  Pengecekan Unit, HAF principal, peringatan belum ada Operational) + test jatuh tempo diperbarui · [x] uji browser 33/33
  (Admin tanpa tombol Operational & `/kembali` tidak ditemukan; Leonard ditunjuk Operational sementara: jadwalkan →
  HAF 003/AMI-HAF/AMI/2026 → Pengecekan → Selesai, batal pengambilan; cetak PTF & HAF 2 halaman PDF dengan COPY; form
  PIC & peringatan pemilik campur; axe 0; HP tanpa geser samping) · [x] lint/typecheck · [x] test penuh 621 lulus,
  3 gagal lama
- Belum: dokumen HAF untuk pengambilan sebagian

### 16.5c Tindak lanjut unit rusak / tidak lengkap ✅ (2026-11-20)
Keputusan user: pengecekan yang menemukan unit Rusak / Tidak lengkap **tidak dianggap Selesai** — disimpan sebagai status
tersendiri supaya diperhatikan & di-follow up; PIC internal AMI & Operational diberi notifikasi dan email beserta
catatannya. Rekomendasi yang disetujui: unit Baik langsung bebas, unit bermasalah tertahan; hanya Operational yang
menutup; pengingat email + lonceng tiap 7 hari; data lama (`004/AMI-PTF/AMI/2026`) dipindahkan.
- [x] Status baru **Tindak lanjut** (`FOLLOW_UP`): badge merah, filter & kartu di daftar peminjaman (bila ada), kalimat
      status di detail menyebut unit bermasalah + catatan; label unit "Ditindaklanjuti · unit tertahan"; form Pengecekan
      Unit memberi tahu sebelum disimpan bila ada unit rusak / tidak lengkap
- [x] Unit tertahan dihitung satu aturan (`services/demo-loan-hold.ts`): pengajuan menolak ("masih ditindaklanjuti"),
      pemilih unit & Daftar Unit menampilkan "Tindak lanjut", tombol Ajukan Peminjaman di detail unit disembunyikan
- [x] Email `loan-follow-up` ke PIC & Operational saat pengecekan disimpan, diulang tiap 7 hari (job `reminder.demo-loan`,
      klaim atomik); lonceng `loanfollowup` (muncul lagi tiap minggu bila dihapus). Belum ada Operational → peringatan Admin
      ikut menghitung peminjaman Tindak lanjut
- [x] **Selesaikan Tindak Lanjut** (Operational): hasil per unit — sudah lengkap / diperbaiki (kondisi akhir Baik, tanda di
      Daftar Unit hilang) atau tetap rusak / tidak lengkap (tetap ditandai) — + catatan wajib → Selesai; info "Tindak
      lanjut" di detail; Riwayat Unit "Tindak lanjut selesai · Kondisi akhir …"; PTF & HAF tetap bisa dicetak
- [x] Migrasi `20261120090000_demo_loan_follow_up` (enum, kolom) + `20261120090100_demo_loan_follow_up_data` (pindahkan
      data lama; dipisah karena nilai enum baru tidak boleh dipakai di transaksi yang sama); tanpa drift
- **Cek:** [x] unit test (kondisi akhir, minggu, kunci lonceng) · [x] DB test (Tindak lanjut vs langsung Selesai, email
  PIC & Operational + isi, lonceng PIC/Operational saja & muncul lagi tiap minggu, unit Baik bebas / bermasalah tertahan,
  aturan menyelesaikan, pengingat 7 hari tanpa dobel, tetap rusak tetap ditandai) · [x] uji browser 19/19 (004 hasil
  migrasi, Admin tanpa tombol, Pengecekan → Tindak lanjut + 3 email antri, Daftar Unit, dialog Selesaikan + validasi,
  Selesai; axe 0; HP tanpa geser samping) · [x] lint/typecheck

### 16.5d Penerimaan Barang principal / distributor (HAF barang masuk) ✅ (2026-11-20)
Keputusan user: HAF mendata **semua barang masuk** — termasuk barang yang dipinjam AMI dari principal / distributor; setiap
mendaftarkan barang bukan milik AMI wajib menerbitkan HAF. Satu HAF untuk satu kedatangan (banyak unit); yang mencatat
Operational; unit titipan lama dibiarkan; kontak wajib; menu tersendiri **Penerimaan Barang** di Inventaris, dan Tambah
Unit di Daftar Unit tidak lagi menampilkan kepemilikan principal / distributor.
- [x] Menu **Inventaris → Penerimaan Barang**: daftar (semua user Inventaris), **Terima Barang** (Operational) → form asal
      barang + penerimaan + banyak baris unit → unit terdaftar & HAF terbit → detail + **Cetak HAF** (asli + COPY)
- [x] Nomor `NNN/AMI-HAF/<nama pemilik>/<tahun>` satu counter dengan HAF pengambilan; Setting → Nomor form ikut memeriksa
- [x] Tambah / Ubah Unit tanpa kepemilikan (keterangan + tautan ke Penerimaan Barang); detail unit "Masuk lewat penerimaan
      barang · HAF …"; Riwayat Unit "Diterima dari …"
- [x] Migrasi `20261120120000_goods_receipt` (tabel `GoodsReceipt`, `Asset.receiptId`; tanpa drift)
- **Cek:** typecheck bersih; test & uji alur dilakukan user (lihat langkah di laporan). Belum: menyesuaikan
  `demo-loan.db.test.ts` (`toCisco` & ekspektasi riwayat kepemilikan) dan menambah DB test penerimaan

### 16.5e Verifikasi Pengecekan Unit oleh engineer + form unit tanpa support/warranty ✅ (2026-11-20)
Keputusan user: hasil pengecekan akhir barang yang kembali dibuatkan **approval ke Ko Yosep** supaya engineer mengecek
ulang kesesuaiannya; unit yang bukan dari principal / distributor wajib milik AMI di database; kolom support & warranty
dihapus dari form unit. Rekomendasi yang disetujui: Approval Flow sendiri (bawaan Ko Yosep); ditolak → Operational cek
ulang; pemberitahuan tindak lanjut dikirim setelah disetujui.
- [x] Status **Menunggu verifikasi** (`RETURN_REVIEW`) + modul approval `DEMO_LOAN_RETURN` (Setting → Approval Flow
      "Verifikasi Pengembalian Unit"); Setujui / Tolak di Approval Center & detail peminjaman (riwayat "Verifikasi
      Pengecekan Unit"); ditolak → kembali Pengambilan dengan alasan, form Pengecekan Unit terisi hasil sebelumnya
- [x] Migrasi `20261120150000_demo_loan_return_review` (enum) + `20261120150100_demo_loan_return_flow` (flow disalin dari
      Peminjaman Unit); seed menambah flow Ko Yosep
- [x] Form Tambah / Ubah Unit tanpa support & warranty (nilai lama tetap); unit baru selalu milik AMI di server
- **Cek:** typecheck kode aplikasi & lint bersih; test & uji alur oleh user. **Perlu disesuaikan user:** `src/test/entities.ts`
  (case `DEMO_LOAN_RETURN`), `demo-loan.db.test.ts` (alur cek → verifikasi), test warranty (`asset.db.test.ts`,
  `reminder.db.test.ts`, `dashboard-queries.db.test.ts`) — sampai itu `npm run typecheck` / `next build` gagal di file test

### 16.5f Tindak lanjut sebelum verifikasi engineer ✅ (2026-11-20)
Keputusan user: pengembalian yang ada catatan rusak / tidak lengkap diselesaikan tindak lanjutnya DULU, baru minta
approval Ko Yosep. Ditolak → kembali cek ulang unit (pilihan user).
- [x] Pengecekan Unit: ada unit bermasalah → `FOLLOW_UP` tanpa approval (email tindak lanjut ke PIC & Operational);
      semua Baik → `RETURN_REVIEW` + approval. Cek ulang mengosongkan hasil tindak lanjut lama
- [x] Selesaikan Tindak Lanjut → `RETURN_REVIEW` + approval `DEMO_LOAN_RETURN`; disetujui → `RETURNED`; ditolak → `PICKUP`
- [x] Ringkasan approval (Approval Center & email) memuat hasil tindak lanjut per unit + catatannya
- [x] Semua unit tertahan selama `FOLLOW_UP` (sebelumnya unit Baik langsung bebas) karena belum diverifikasi
- [x] `src/test/entities.ts` case `DEMO_LOAN_RETURN`; DB test baru `demo-loan-return.db.test.ts` (2 skenario)
- **Cek:** typecheck, lint, unit test, DB test alur baru lulus. 4 DB test lama tetap gagal (juga di `HEAD` tanpa
  perubahan ini): `asset` (validasi support), `overtime` (nomor bergantung tanggal hari ini), `security-monitor`,
  `setting-users-flows` (pesan approver tunggal) — perlu disesuaikan terpisah.

### 16.5g Barang titipan milik AMI sementara + pengembalian ke principal ✅ (2026-11-20)
Keputusan user: semua barang yang dipinjam AMI menjadi milik AMI untuk sementara; barang pinjaman bisa dikembalikan —
per unit (boleh sebagian), memakai Hardware Admission Form, unit yang dikembalikan hilang dari Daftar Unit.
- [x] Peminjaman ke customer selalu `…/AMI-PTF/AMI/…`; satu form boleh campur unit AMI & titipan (peringatan dihapus)
- [x] Migrasi `20261120170000_goods_return` (`GoodsReturn`, `GoodsReturnItem`, `Asset.returnedToOwnerAt`; tanpa drift)
- [x] Detail Penerimaan Barang: status per unit, tombol **Kembalikan ke …** (Operational), daftar pengembalian + Cetak HAF;
      daftar penerimaan kolom Status
- [x] Form `/inventory/penerimaan/[id]/kembali` → HAF terbit; cetak `/cetak/pengembalian/[id]` (To : principal)
- [x] Serial yang pernah dikembalikan bisa diterima lagi (unit lama aktif lagi); Riwayat Unit "Dikembalikan ke …" /
      "Diterima lagi dari …"
- [x] DB test `goods-return.db.test.ts` (4 skenario); 4 DB test lama sudah diperbaiki (sesi terpisah)
- **Cek:** typecheck, lint, 281 unit test, suite DB lengkap 41 file / 285 test lulus. Pratinjau lokal (DB pratinjau):
  detail, daftar, form pengembalian, cetak HAF & Daftar Unit dirender benar (HTML server); klik kirim form belum dicoba
  di browser.

### Tambahan: Draft klaim kesehatan ✅ (2026-11-23)
Permintaan user: pengajuan klaim kesehatan bisa disimpan sebagai draft, persis seperti pengajuan reimburse.
- [x] Migrasi `20261123090000_health_claim_draft`: `HealthClaim.draftForm` (isian draft belum lengkap), `deletedAt` (hapus
      draft = soft delete), `categoryId` & `claimDate` boleh null (hanya draft belum lengkap); data lama tidak berubah, tanpa drift
- [x] Dialog Ajukan Klaim: tombol **Simpan Draft** (tanpa cek kelengkapan: lengkap → draft biasa, belum lengkap → isian
      disimpan apa adanya); pesan "Masih ada isian yang belum lengkap…" bila Ajukan ditekan saat isian kurang. Draft baru →
      halaman detail draft
- [x] Detail `/kesehatan/[id]` untuk draft: **Ubah** / **Lanjutkan Mengisi** (dialog yang sama berisi data tersimpan),
      **Hapus**, **Ajukan** (hanya bila lengkap) + catatan "Draft belum lengkap"; klaim ditolak: **Revisi** + **Ajukan Ulang**
- [x] Daftar klaim: nomor "Draft" (nomor HC terbit saat diajukan), filter status Semua / Draft / Menunggu / Disetujui /
      Ditolak, tombol Buka Draft / Lanjutkan Mengisi; Admin hanya melihat draft miliknya sendiri
- [x] Draft tidak mengurangi plafon; plafon, kategori aktif & nomor dicek saat diajukan (satu transaksi, baris dikunci)
- **Cek:** typecheck kode aplikasi & lint bersih; uji alur oleh user. **Perlu disesuaikan user:**
  `health.db.test.ts` baris 146 (`claim.claimDate` sekarang bisa null) — sampai itu `npm run typecheck` gagal di file test

### Tambahan: Serial number opsional & Daftarkan Unit berbaris ✅ (2026-11-25)
Permintaan user: serial number saat pendaftaran unit tidak wajib; pendaftaran unit bisa banyak baris sekaligus.
Keputusan user: berlaku di Daftarkan Unit & Terima Barang (juga Ubah Unit); Daftarkan Unit jadi halaman seperti Terima
Barang (Ubah Unit tetap dialog satu unit). Serial yang diisi tetap harus unik.
- [x] Migrasi `20261125090000_optional_serial_number` (`Asset`, `DemoLoanItem`, `GoodsReturnItem` `serialNo` boleh NULL;
      data lama tidak berubah, tanpa drift)
- [x] Validator & service: S/N opsional di `assetSchema` & `receiptUnitSchema`, dobel antarbaris dicek hanya yang diisi
      (`refineUniqueSerials`), `assertSerialAvailable` melewati yang kosong; `receiveGoods` tidak mencari unit lama untuk
      baris tanpa S/N
- [x] Halaman `/inventory/baru` **Daftarkan Unit**: baris unit + Tambah unit + **Salin** (tanpa S/N), maks 50 unit, satu
      transaksi (`createAssets`); tombol Daftarkan Unit di Daftar Unit membuka halaman ini. Terima Barang memakai baris unit
      yang sama (ikut punya Salin)
- [x] Tampilan unit tanpa S/N: "Tanpa S/N" (daftar, detail, peminjaman, penerimaan, profil), PTF / HAF / email
      mengelompokkan per part number dengan Qty termasuk unit tanpa S/N
- [x] Test: `asset.db.test.ts` (S/N kosong, Daftarkan Unit berbaris: sukses, dobel, rak per baris), `goods-return.db.test.ts`
      (terima, pinjam, kembalikan tanpa S/N), unit test `demo-loan.test.ts` (pengelompokan & label)
- **Cek:** typecheck, lint, 283 unit test, suite DB 41 file / 293 test lulus. Pratinjau lokal: 3 unit didaftarkan sekaligus
  (1 tanpa S/N, 2 hasil Salin), serial yang sudah terdaftar ditandai di barisnya & tidak ada yang tersimpan, detail unit
  "Tanpa S/N".

### Tambahan: Jumlah per baris di Daftarkan Unit & Terima Barang ✅ (2026-11-25)
Permintaan user: fitur quantity saat penambahan inventaris. Keputusan user: jumlah = N unit terpisah (bukan stok), S/N
boleh beberapa (satu per baris), berlaku di Daftarkan Unit & Terima Barang.
- [x] `unitRowSchema` (jumlah 1–50, `serials` daftar opsional ≤ jumlah, tidak dobel) + `unitRowsSchema` (total ≤ 50, dobel
      antarbaris) + `expandUnitRows`; dipakai `assetBatchSchema` & `goodsReceiptSchema` (`receiptUnitSchema` dihapus)
- [x] `createAssets` & `receiveGoods` memecah baris jadi unit; pesan S/N terdaftar menyebut serialnya, di baris form-nya
- [x] Baris unit: isian **Jumlah**; jumlah > 1 → S/N jadi kotak daftar + hitungan "x dari N unit ber-S/N"; judul & tombol
      simpan menghitung total unit; "Tambah unit" → "Tambah baris"
- [x] Test: unit test `validators/asset.test.ts` (5), DB test jumlah di `asset.db.test.ts` & `goods-return.db.test.ts`
- **Cek:** typecheck, lint, 288 unit test, suite DB 41 file / 295 test lulus; pratinjau lokal (lihat laporan sesi).

### 16.6 Dashboard Inventaris
- [ ] Unit di gudang (per rak/posisi), sedang dipinjam (ke mana, PIC, sampai kapan, sisa hari), terlambat, akan jatuh tempo;
      kartu ringkas di Dashboard utama untuk user terkait

---

## Fase 17 — Booking Ruang Meeting (permintaan 2026-11-23)

Keputusan user: 2 ruang meeting, baru Ruang Meeting 1 yang beroperasi; Ruang Meeting 2 dinyalakan Admin di Setting. Tanpa
approval (siapa cepat dia dapat), wajib aman dari race condition. Senin–Jumat & bukan tanggal Kalender Libur, jam
operasional di Setting (default 08:30–17:30), kelipatan 30 menit, maks 30 hari ke depan, maks satu hari jam operasional
per booking, agenda wajib. Pemilik boleh mengubah satu kali (sebelum mulai) dan membatalkan sebelum mulai; Admin boleh
membatalkan booking siapa pun (alasan wajib). Menonaktifkan ruang yang masih punya booking ditolak. Email konfirmasi ke
pemesan (dibuat / diubah / dibatalkan). Kalender bulanan sendiri: tanggal, jam, ruang, pemesan, agenda.

### 17.1 Data, service & email ✅ (2026-11-23)
- [x] Migrasi `20261123100000_meeting_room_booking`: `MeetingRoom` (2 ruang awal), `MeetingBooking`, enum
      `MeetingBookingStatus`; CHECK `endAt > startAt`; extension `btree_gist` + exclusion constraint
      `MeetingBooking_no_overlap` (`roomId =`, `tsrange(startAt, endAt, '[)') &&`, hanya ACTIVE) — tanpa drift Prisma
- [x] `seedMeetingRooms` di `seedAll` & `seedProduction` (reset DB test mengosongkan semua tabel)
- [x] Aturan murni `lib/meeting-room.ts` (slot 30 menit, hari & jam, batas 30 hari), validator `validators/meeting-room.ts`
- [x] Service `services/meeting-room.ts`: buat (satu INSERT, bentrok 23P01 → pesan berisi pemesan yang lebih dulu), ubah
      satu kali (`updateMany` bersyarat `editedAt: null`), batal (bersyarat `status: ACTIVE`), saklar ruang (`FOR UPDATE`
      vs booking `FOR SHARE`), jam operasional (`AppSetting meetingRoom.hours`); semua tercatat AuditLog
- [x] Query `services/meeting-room-queries.ts`: daftar ruang, kalender bulanan, Booking Saya
- [x] Email `meeting-booked` / `meeting-updated` / `meeting-cancelled` (`mail/meeting-booking-emails.ts`)
- **Cek:** lint bersih; typecheck kode aplikasi bersih (satu-satunya error di `health.db.test.ts` baris 146, dari draft
  klaim kesehatan). Tanpa test (preferensi user).

### 17.2 Halaman booking ✅ (2026-11-23)
- [x] Menu "Ruang Meeting" (grup Operasional & Aset): Kalender & Booking Saya
- [x] Kalender bulanan (`?bulan=`) + panel hari terpilih (`?tanggal=`) per ruang: booking, jam kosong, alasan hari yang
      tidak bisa dibooking (akhir pekan / libur / lewat / > 30 hari / jam hari ini sudah lewat); HP: kalender mini + titik per ruang
- [x] Dialog Booking / Ubah (jam dari jam operasional, jam selesai hanya setelah jam mulai), tombol Batal (pemilik: konfirmasi;
      Admin atas milik orang lain: alasan wajib). Bentrok → pesan di dialog + kalender ikut diperbarui (`revalidatePath`)
- [x] Booking Saya: mendatang (Ubah bila belum pernah diubah, Batal) + riwayat 30 hari (Selesai / Dibatalkan oleh … + alasan)

### 17.3 Setting & dokumen ✅ (2026-11-23)
- [x] Setting → Ruang Meeting: jam operasional (dropdown kelipatan 30 menit) + Nyalakan / Nonaktifkan tiap ruang (jumlah
      booking yang belum selesai ditampilkan); kartu & sub-menu Setting
- [x] Update `CLAUDE.md`, `docs/01-URD.md` (§3.10a MTG-01…09, SET-08, NTF-05), `docs/02-TECH-SPEC.md` (§6.7),
      `docs/04-MAPPING-MENU.md`, `docs/PLAN.md` (Fase 17), `docs/09-DOKUMENTASI-TEKNIS.md` (.docx belum dibuat ulang)
- **Cek:** lint bersih; typecheck kode aplikasi bersih (error tersisa hanya `health.db.test.ts` baris 146). Uji alur oleh
  user (langkah di laporan sesi).

### Tambahan: Planning Overtime ✅ (2026-11-30)
Permintaan user: fitur planning untuk overtime yang juga membutuhkan approval. Keputusan user: opsional (sesi boleh tanpa
planning), satu planning = rentang tanggal, Approval Flow sendiri (awal Ko Yosep), sesi tetap butuh approval.
- [x] Migrasi `20261130090000_overtime_plan` (`OvertimePlan`, `Overtime.planId`, enum `OVERTIME_PLAN`) +
      `20261130090100_overtime_plan_flow` (flow disalin dari flow Overtime aktif); tanpa drift. Seed dev: Ko Yosep
- [x] Service `overtime-plan.ts` (ajukan / revisi / batalkan) + efek approval `overtime-plan-effects.ts`; `finishOvertime`
      menerima planning yang disetujui & mencakup tanggal sesi
- [x] Tab **Planning** di `/overtime` (Ajukan Planning, tabel status / Revisi / Batalkan; Admin melihat semua); pilihan
      Planning di dialog Clock Out / Revisi; kolom riwayat overtime menyebut planning / "Tanpa planning"
- [x] Modul approval: label & link, antrian + detail (ringkasan planning; sesi menyebut planning-nya), email, nomor `OVP`
- [x] DB test `overtime-plan.db.test.ts` (4 skenario)
- **Cek:** typecheck & lint bersih; 288 unit test; suite DB 42 file / 299 test — 298 lulus, 1 gagal di luar fitur ini
  (`setting-users-flows.db.test.ts`: aturan pemegang kunci pemulihan 2026-11-26 + `RECOVERY_KEY_HOLDERS` di `.env`).
  Pratinjau lokal: ajukan planning (30 Nov–1 Des, 22:00–02:00) → disetujui → Clock Out otomatis memakai planning itu.
