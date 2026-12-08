# TECHNICAL SPECIFICATION — Office Automation System

Versi 0.2 · Acuan requirement: `01-URD.md` · Skema database: `prisma/schema.prisma`

## 1. Tech Stack

| Layer | Teknologi | Catatan |
|---|---|---|
| Framework | Next.js 16 (App Router), TypeScript strict | Server Components + Server Actions; minimal 16.4.6 (patch keamanan DoS Server Actions & image optimizer, 2026-11-26) |
| Database | PostgreSQL 17 | |
| ORM | Prisma 7 | Generator `prisma-client`, driver adapter `@prisma/adapter-pg` |
| Auth | Auth.js v5 (next-auth@beta) | Credentials provider, session JWT, role di token |
| Hash password | argon2 (atau bcryptjs jika argon2 gagal build) | |
| Validasi | Zod | Schema sama untuk client & server |
| Form | React Hook Form + @hookform/resolvers | |
| UI | Tailwind CSS + shadcn/ui, tabel dengan TanStack Table | |
| Job & scheduler | pg-boss | Queue di PostgreSQL; tidak perlu Redis |
| Email | Nodemailer + React Email | Dev: Mailpit |
| Tanggal | date-fns + date-fns-tz | Zona Asia/Jakarta |
| Test | Vitest | Fokus service layer |

## 2. Model Data

Skema lengkap ada di `prisma/schema.prisma`. Ringkasan:

| Kelompok | Model |
|---|---|
| Auth | `User` (role ADMIN/STAFF, relasi 1–1 ke Employee) |
| Karyawan | `Employee`, `EmploymentPeriod`, `FamilyMember`, `Document`, `Certificate` |
| Inventory | `Asset` (+ `rackId`, `rackPosition`), `AssetAssignment`, `StorageRack`, `DemoLoan` + `DemoLoanItem` (peminjaman / Product Trial Form) |
| Project | `Customer`, `Project`, `ProjectExpense` |
| Reimburse | `ReimburseType`, `Reimbursement`, `ReimbursementItem` |
| Cuti | `LeavePolicy`, `LeaveBalance`, `LeaveRequest`, `Holiday` |
| Kesehatan | `HealthCategory`, `HealthPlafond`, `HealthClaim`, `HealthPayout` |
| Kandidat | `Candidate` (+ `Document`) |
| Approval | `ApprovalFlow`, `ApprovalFlowStep`, `ApprovalStepApprover`, `ApprovalRequest`, `ApprovalRequestStep` |
| Ruang meeting | `MeetingRoom`, `MeetingBooking` (Fase 17, §6.7) |
| Sistem | `NumberSequence`, `AppSetting`, `AuditLog`, `EmailLog`, `NotificationDismissal` |

Keputusan desain:
- **Uang** disimpan `BigInt` (IDR tanpa desimal). Dikonversi ke `number` di boundary server→client.
- **Tanggal tanpa jam** memakai `@db.Date`.
- **Status karyawan** di `Employee.status`; tanggal masuk/keluar di `EmploymentPeriod` sehingga rehire menambah periode baru.
- **Approval** disimpan sebagai snapshot per pengajuan (`ApprovalRequest` + steps), sehingga perubahan mapping tidak memengaruhi pengajuan yang sedang berjalan.

## 3. Penomoran Dokumen

Format `PREFIX/YYYY/MM/NNNN`, counter reset per bulan.

| Prefix | Modul |
|---|---|
| RMB | Reimburse |
| LV | Cuti |
| HC | Klaim Kesehatan |
| EXP | Expense Project |

Implementasi (`services/numbering.ts`): di dalam transaksi, `INSERT ... ON CONFLICT
(prefix, year, month) DO UPDATE SET "lastValue" = "lastValue" + 1 RETURNING "lastValue"`.
Satu statement atomik sehingga tidak ada nomor ganda. Nomor dibuat saat **submit**,
bukan saat draft (draft memakai nomor sementara `DRAFT-<id>`).

## 4. Approval Engine (`services/approval.ts`)

### 4.1 Pembentukan approval saat submit
```
function buildApproval(module, requester):
  if requester.employee.skipApproval:
      return APPROVED langsung (tanpa step)
  flow = cari ApprovalFlow REGULAR, module = module,
         division = requester.division (atau division null)
  steps = flow.steps urut level
  tandai step SKIPPED jika requester.userId ∈ step.approvers
  if semua step SKIPPED:
      steps = ApprovalFlow FALLBACK
  step aktif pertama → PENDING, sisanya WAITING
  status request = PENDING, currentLevel = level step aktif
```

### 4.2 Aksi approve
1. Validasi: user ADMIN/APPROVER aktif **dan** userId ∈ `approverIds` step PENDING — atau **super admin**
   (`User.isSuperAdmin`, 2026-10-30) untuk pengajuan siapa pun kecuali miliknya sendiri (`canActOnStep`, `lib/roles.ts`).
   Selain itu → 403. Super admin juga melihat semua pengajuan menunggu di antrian Approval & badge.
2. Step → APPROVED (actedBy, actedAt, note).
3. Ada step WAITING berikutnya → jadikan PENDING, email ke approver-nya + info ke pemohon.
4. Tidak ada → request & entitas APPROVED, jalankan **efek final** per modul, email ke pemohon + semua Admin.

Semua langkah dalam satu transaksi; email di-enqueue setelah commit.

**Kunci baris (audit keamanan 2026-11-26):** approve, tolak, batalkan persetujuan, dan koreksi mengunci baris
`ApprovalRequest` di awal transaksi (`lockApprovalRequest`, `SELECT … FOR UPDATE`). Tanpa kunci ini, "setujui final" dan
"batalkan persetujuan" yang terjadi bersamaan bisa membuat efek final berjalan dua kali (mis. `HealthPayout` dobel).
Urutan kunci di seluruh aplikasi: **pengajuan → data modul**. Aksi di sisi modul yang juga mengubah approval-nya — ubah /
batalkan peminjaman, batalkan perpanjangan, jadwalkan pengambilan (menutup perpanjangan menunggu), hapus sertifikat yang
sedang diverifikasi — memanggil `lockApprovalOf(tx, module, entityId)` sebelum mengunci baris modulnya, supaya tidak
deadlock dengan approver. Tabrakan/deadlock yang tersisa (Prisma `P2034`) dibatalkan PostgreSQL tanpa merusak data;
`toActionError` menampilkan "Data ini sedang diproses orang lain pada saat yang sama…".

### 4.3 Efek final per modul
| Modul | Efek saat APPROVED |
|---|---|
| REIMBURSE | set `approvedAt` |
| LEAVE | tambah `LeaveBalance.used` |
| HEALTH | buat jadwal `HealthPayout` (§6.3) |
| EXPENSE | set status APPROVED |

### 4.4 Seed flow awal
| Scope | Module | Divisi | Level 1 | Level 2 |
|---|---|---|---|---|
| REGULAR | REIMBURSE, LEAVE, EXPENSE | ENGINEER | Yosep | Rudy |
| REGULAR | REIMBURSE, LEAVE, EXPENSE | SALES | Darwin | Leonard |
| REGULAR | REIMBURSE, LEAVE, EXPENSE | UMUM | Rudy / Leonard | — |
| REGULAR | HEALTH | (semua) | Ika | — |
| FALLBACK | — | — | Rudy / Leonard | — |

`skipApproval = true`: Rudy, Leonard (divisi DIRECTOR). Tidak ada flow REGULAR untuk DIRECTOR karena
semua direktur auto-approve; bila flow REGULAR tidak ditemukan, engine melempar error (jangan menebak flow).

### 4.5 Skenario uji wajib (unit test)
| Pemohon | Modul | Hasil |
|---|---|---|
| Staf Engineer | REIMBURSE | L1 Yosep → L2 Rudy |
| Yosep | LEAVE | L1 skipped → Rudy |
| Staf Sales | REIMBURSE | Darwin → Leonard |
| Darwin | REIMBURSE | skipped → Leonard |
| Rudy | apa pun | langsung APPROVED |
| Bu Devi (Umum) | REIMBURSE | Rudy/Leonard (salah satu) |
| Bu Devi | HEALTH | Ika |
| Ika | HEALTH | skipped → FALLBACK Rudy/Leonard |
| Ika | LEAVE | Rudy/Leonard |
| Darwin coba approve reimburse Engineer | — | ditolak 403 |

## 5. Standar Validasi Input (`lib/validators/common.ts`)

| Field | Aturan | Normalisasi |
|---|---|---|
| NIK, No KK | `^\d{16}$` | hapus spasi |
| NPWP | 15 atau 16 digit | hapus `.` dan `-`; tampil `99.999.999.9-999.999` (15 digit) |
| No HP | 10–15 digit | `08…` / `62…` → `+62…` |
| Email | format email | lowercase, trim |
| Nama | 2–100 karakter | trim, rapikan spasi, Title Case |
| Serial number | opsional (2026-11-25); bila diisi 3–50 karakter & unik | trim, UPPERCASE; kosong → `NULL` |
| BPJS Ketenagakerjaan | 11 digit | hapus spasi *(keputusan user 2026-09-24)* |
| BPJS Kesehatan | 13 digit | hapus spasi *(keputusan user 2026-09-24)* |
| Password | 15–128 karakter (lihat §9) | — |
| Nominal | integer > 0 | terima input "1.250.000" → 1250000 |
| Tanggal | ISO date | end ≥ start |
| File | pdf/jpg/png, ≤5 MB | cek magic bytes, bukan hanya ekstensi |

## 6. Logika Bisnis

### 6.1 Karyawan
- **Resign** (`services/employee.ts#resign`): isi `endDate` periode aktif, `endReason = "RESIGN"`, `Employee.status = RESIGNED`, `User.isActive = false`, audit log.
- **Buat akun** (`services/employee.ts#createEmployee`, Admin): field wajib hanya nama, email, divisi, jabatan, tanggal masuk, role, dan **password awal yang diketik Admin** (diberikan ke staf; keputusan user 2026-09-24) → buat `Employee` + `EmploymentPeriod` + `User`. `nik` & `employeeNo` boleh kosong (diisi belakangan).
- **Isi data mandiri** (EMP-06): staf mengubah data dirinya sendiri lewat `/profil`. Field yang **hanya Admin** boleh ubah: `division`, `User.role`, `email`, `EmploymentPeriod.startDate/endDate` (menentukan jatah cuti), plus field sistem (`status`, `skipApproval`). Dicek di server (schema Zod terpisah untuk staf vs Admin), bukan hanya disembunyikan di form.
- **NIK unik**: bila NIK yang diisi sudah dipakai karyawan lain → tolak dengan pesan "NIK sudah terdaftar, hubungi Admin". Email & nomor karyawan juga unik. NIK tersimpan terenkripsi, jadi keunikannya dicek lewat sidik jari `Employee.nikHash` (HMAC-SHA256, unik) — hardening Tahap 4, §9.
- **Pengaman Admin**: Admin tidak bisa mengubah role akunnya sendiri dan tidak bisa me-resign dirinya sendiri (mencegah terkunci dari aplikasi).
- **Rehire**: dari `/karyawan/arsip`, Admin klik "Aktifkan kembali" → status ACTIVE, `EmploymentPeriod` baru (tanggal masuk diisi Admin), akun aktif, audit log REHIRE.
- **Konversi kandidat**: salin data & pindahkan dokumen (ownerType → EMPLOYEE).

### 6.2 Cuti
- **Periode cuti = tahun kalender** (1 Jan – 31 Des) *(OI-03 terjawab)*. `LeaveBalance.periodStart` = 1 Jan, atau tanggal masuk bila masuk/rehire di tahun itu.
- Cuti baru bisa dipakai setelah **genap 1 tahun** masa kerja (`firstAnniversary`). Contoh: masuk 10 Feb 2026 → bisa cuti mulai 10 Feb 2027, jatah 12, cutoff 31 Des 2027; 1 Jan 2028 saldo baru + carry over.
- Jatah = `LeavePolicy` untuk masa kerja (tahun penuh) **per 1 Januari**; di tahun kalender saat genap 1 tahun, masa kerja dianggap 1 tahun (jatah penuh, tidak proporsional). Kenaikan tingkat berlaku mulai Januari berikutnya.
- Saldo dibuat saat dibutuhkan dan oleh job harian pg-boss `leave.rollover`: `carriedOver = min(sisa jatah tahun lalu, AppSetting leave.maxCarryOver = 3)`, berlaku sepanjang tahun lalu hangus *(OI-02 terjawab)*.
- `workingDays` = hari dalam rentang − Sabtu/Minggu − `Holiday`.
- Submit ditolak jika sebelum genap 1 tahun masa kerja, melewati 31 Des, atau `workingDays > entitlement + carriedOver − used − (pending lain)`.
- Carry over dipakai lebih dulu sebelum jatah periode berjalan.
- **Jenis cuti (2026-10-30):** `LeaveRequest.type` = `ANNUAL` (Tahunan), `MATERNITY` (Melahirkan), `BEREAVEMENT`
  (Kematian). `deductDays` = hari kerja yang dipotong dari saldo, awal `defaultDeductDays`: tahunan = semua hari kerja,
  kematian = 0, melahirkan = hari kerja di atas jatah gratis per pengajuan (laki-laki 2, perempuan 90 hari kerja; contoh
  laki-laki 4 hari → 2 gratis + 2 potong). Cuti melahirkan wajib `Employee.gender` terisi (Data Diri). Syarat 1 tahun masa
  kerja & cek sisa saldo hanya bila `deductDays > 0` (yang dicek = `deductDays`); batas 31 Des hanya cuti tahunan;
  "pending" = jumlah `deductDays` pengajuan menunggu. Approver mengubah lewat isian **"Hari dipotong dari saldo"**
  (0..workingDays) di dialog Setujui (setiap level; tersimpan & tercatat sebagai `ApprovalCorrection` "Cuti · Hari dipotong
  dari saldo" yang terlihat pemohon). Efek final menambah `LeaveBalance.used` (saldo tahun tanggal mulai) sebanyak
  `deductDays`; batalkan approval membaliknya. Tanpa lampiran.

### 6.3 Kesehatan
- `HealthPlafond` per karyawan per tahun, diisi Admin.
- `monthlyAmount` *(TODO OI-04)*: `floor(annual / 12 / 10.000) × 10.000`; bulan Desember = `annual − 11 × monthly`.
- Submit ditolak jika amount > plafon tahunan − total klaim APPROVED/PENDING tahun itu.
- Saat approved, jadwalkan payout: mulai bulan approval, isi tiap bulan maks `monthlyAmount − payout lain di bulan itu`, sisa ke bulan berikutnya *(TODO OI-10: lintas tahun)*.
- Tidak ada carry over plafon *(TODO OI-01)*.

- **Baris klaim (2026-11-06):** satu klaim = beberapa `HealthClaimItem` (kategori, tanggal, nominal, keterangan), tanpa kunjungan.
  Kolom klaim: `amount` = total baris, `claimDate` = tanggal terawal (menentukan tahun plafon), `categoryId` = baris pertama. Semua
  baris wajib di tahun yang sama. Plafon dicek terhadap total; approver mengisi satu nominal disetujui untuk seluruh klaim.
- **Draft klaim (2026-11-23, sama dengan draft reimburse):** dialog klaim punya **Simpan Draft** tanpa cek kelengkapan. Isian lengkap →
  draft biasa (`DRAFT`, nomor sementara `DRAFT-<uuid>`, baris tersimpan, kategori harus aktif, plafon BELUM dicek); belum lengkap →
  disimpan apa adanya di `HealthClaim.draftForm` tanpa baris, `categoryId` & `claimDate` null (`saveIncompleteHealthClaimDraft`,
  `healthClaimDraftFormSchema`). Ajukan (dari dialog / tombol di detail) = cek isian + kategori + plafon + nomor `HC/…` + approval
  dalam satu transaksi (`submitHealthClaim` / `submitHealthClaimDraft`); baris klaim dikunci (`FOR UPDATE`) agar tidak terbit
  dua nomor. Draft tidak mengurangi plafon, hanya terlihat pemiliknya (Admin pun tidak melihat draft orang lain), dan dihapus
  dengan soft delete (`HealthClaim.deletedAt`, hanya status DRAFT). Revisi klaim ditolak boleh disimpan tanpa diajukan
  (harus lengkap; status tetap REJECTED). Ekspor / cetak / rekap tetap tanpa draft.

### 6.4 Reimburse
- Dropdown tipe difilter `ReimburseType.divisions has divisi pemohon`. Seed: Sales → 4 tipe Sales;
  Engineer → Transport, Allowance; Umum & Direktur → keenam tipe.
- Total dihitung server-side dari item (jangan percaya nilai dari client).
- Minimal 1 item untuk submit; hanya DRAFT yang bisa diedit/dihapus pemohon.
- **Reimburse Overtime (2026-10-30):** pengajuan terpisah (`/reimburse/overtime`, `overtimeIdsSchema`): hanya `overtimeIds`
  (sesi APPROVED milik pemohon, belum dipakai reimburse lain), tidak boleh dicampur baris biasa. Satu baris per sesi: tipe
  `OVERTIME` (`divisions` kosong → tidak ada di dropdown manual; dipilih manual ditolak), tanggal/customer/project/aktivitas
  dari sesi, payment Personal, nominal 0. Submit → flow modul `OVERTIME_REIMBURSE` (Ci Ika). Approver wajib mengisi nominal
  tiap baris overtime (> 0) di dialog Setujui; perubahan = `ApprovalCorrection` "Overtime YYYY-MM-DD · Nominal", total
  dihitung ulang. `ReimbursementItem.overtimeId` unik; hapus draft → tautan overtime dilepas.

### 6.4a Overtime (`services/overtime.ts`, 2026-10-30)
- Hanya karyawan aktif divisi `ENGINEER` (Admin melihat rekap semua di `/overtime?tab=rekap`). Terpisah dari absensi.
- Mulai Overtime (clock in, jam server) kapan saja; boleh beberapa sesi per hari, tetapi satu sesi berjalan per karyawan
  (indeks unik parsial `Overtime_open_key`). Clock out = finalize: customer (master) + project aktif milik customer itu +
  pekerjaan, semua wajib. Sesi berjalan bisa dibatalkan pemiliknya (dihapus, tercatat audit).
- Finalize → `status` PENDING, nomor `OVT/…`, approval modul `OVERTIME` (seed: semua divisi → Ko Yosep; produksi diatur
  Admin di Setting → Approval Flow). Disetujui → APPROVED (bisa di-reimburse); ditolak → REJECTED, pemohon merevisi
  customer/project/pekerjaan (jam tetap) dan mengajukan ulang dengan nomor sama. Batalkan persetujuan ditolak bila sesi
  sudah dipakai reimburse. Tidak ada tarif (`overtime.hourlyRate` dihapus migrasi); penanda weekend/libur hanya informasi.
- **Planning overtime** (permintaan user 2026-11-30; `OvertimePlan`, `services/overtime-plan.ts`, tab Planning di
  `/overtime`; migrasi `20261130090000_overtime_plan` + `20261130090100_overtime_plan_flow`): engineer mengajukan rencana
  lembur sebelum dikerjakan — **rentang tanggal** (mulai ≥ hari ini WIB, maks `MAX_OVERTIME_PLAN_DAYS` = 31 hari), jam
  rencana mulai–selesai yang sama tiap hari (selesai < mulai = lewat tengah malam, tampil "(+1 hari)"), customer (master) +
  project aktif milik customer itu, rencana pekerjaan. Boleh tumpang tindih. Nomor `OVP/…`; approval modul
  `OVERTIME_PLAN` = **Approval Flow sendiri** ("Planning Overtime" di Setting → Approval Flow), dibuat migrasi dengan
  approver sama dengan flow `OVERTIME` saat itu (Ko Yosep); seed dev/test: Ko Yosep. Ditolak → Revisi & ajukan ulang (nomor
  sama, `restartApproval`). Pemohon bisa **Batalkan** (`cancelledAt`) planning menunggu / disetujui / ditolak selama belum
  dipakai sesi dan belum lewat; yang menunggu dihapus pengajuan approval-nya (keluar dari antrian; jejak di AuditLog).
  Batalkan persetujuan (approver) ditolak bila planning sudah dipakai sesi atau dibatalkan pemohon (`overtime-plan-effects.ts`).
- **Planning opsional**: Mulai Overtime tidak mensyaratkan planning. Saat Clock Out / Revisi sesi ada pilihan Planning =
  planning milik sendiri yang DISETUJUI, tidak dibatalkan, dan mencakup tanggal sesi (`Overtime.planId`, dicek
  `finishOvertime`); satu-satunya planning yang cocok langsung terpilih dan mengisi customer, project & pekerjaan (masih bisa
  diubah). Sesi tetap diajukan approval OVERTIME sendiri; antrian & email approver menampilkan "Planning OVP/… (tanggal ·
  jam)" atau "Tanpa planning". Admin melihat planning semua karyawan di tab Planning.

### 6.5 Project
- Total expense project = Σ `ReimbursementItem` APPROVED dengan projectId + Σ `ProjectExpense` APPROVED.

### 6.6 Inventaris & unit demo (aktif lagi 2026-11-17)
Modul dinyalakan (`FEATURES.inventory = true`) untuk peminjaman unit demo ke perusahaan lain (Product Trial Form). Dikerjakan
bertahap (docs/05-TAHAPAN.md Fase 16); Tahap 1 = data, akses, rak; Tahap 2 = pengajuan, approval Ko Yosep, antrian Operational, riwayat unit.
- **Akses** (`services/inventory-access.ts`, dicek di server per halaman & aksi; `lib/auth/inventory.ts#requireInventory`):
  - lihat (stok, lokasi, riwayat): Admin, **Operational**, karyawan aktif divisi `ENGINEER` / `SALES` (kode persis);
  - kelola (daftar/ubah/hapus unit, rak & posisi): Admin & Operational;
  - **langkah Operational di peminjaman** (Item Sender, Sudah Diantar, jadwalkan / ubah / batalkan pengambilan, Pengecekan
    Unit, perpanjangan atas nama pemohon, antrian & pengingat): **hanya** user yang ditunjuk Operational
    (`InventoryAccess.isOperational`, `requireInventory("operate")`) — Admin tidak otomatis (keputusan user 2026-11-19).
    Admin yang juga ditunjuk Operational boleh karena Operational-nya.
- **Serah terima ke karyawan tidak dipakai** (2026-11-17): unit dipinjamkan ke perusahaan lain, bukan dipegang karyawan.
  Tombol, aksi, kolom Pemegang & riwayatnya dihapus dari Inventaris; data lama `AssetAssignment` dibiarkan (masih tampil
  sebagai riwayat di Asset Kantor) dan unit yang punya riwayat itu tetap tidak bisa dihapus.
- **Operational** = user aktif (role apa pun) yang dipilih Admin di Setting → Inventaris & Rak (`AppSetting
  inventory.operationalUserIds`, tercatat di audit). Mereka menyiapkan peminjaman yang sudah disetujui (Item Sender, cetak form),
  menjadwalkan pengambilan (HAF), mengisi Pengecekan Unit, dan menerima peringatan jatuh tempo. **Belum ada Operational
  aktif** → tidak ada yang bisa memproses; Admin hanya diberi peringatan (email "Belum ada Operational" saat disetujui,
  lonceng `loannoops` selama ada peminjaman `APPROVED` / `ON_LOAN` / `PICKUP`), pengingat jatuh tempo hanya ke pemohon.
- **Rak** (`StorageRack`): nama unik (tanpa beda huruf besar/kecil), kolom 1–26 (huruf A–Z) × baris 1–50. Posisi = huruf
  kolom + nomor baris (`A1`); satu posisi boleh banyak unit. Rak tidak bisa dihapus selama berisi unit dan tidak bisa
  diperkecil bila ada unit di posisi yang hilang. Hapus = soft delete; nama yang dihapus dipulihkan bila ditambah lagi.
- **Kepemilikan unit** (2026-11-17): `Asset.ownership` = `AMI` (bawaan) / `PRINCIPAL` / `DISTRIBUTOR` + `ownerName`.
  Unit titipan bisa disimpan di rak & dipinjamkan seperti unit AMI; dipisahkan lewat filter & label
  (`lib/inventory.ts#ownershipText`). **Milik AMI untuk sementara** (keputusan user 2026-11-20): peminjaman ke customer
  selalu atas nama AMI — `DemoLoan.unitOwner` = `AMI`, nomor `…/AMI-PTF/AMI/…`, satu form boleh mencampur unit AMI &
  titipan (aturan "satu form satu pemilik" 2026-11-19 dihapus; nomor yang sudah terbit tidak diubah). Asal unit tetap
  tampil sebagai keterangan. Sejak 2026-11-20 kepemilikan **tidak** ada di form Tambah / Ubah Unit
  (`assetSchema` tanpa ownership; `createAsset` selalu AMI, `updateAsset` tidak mengubahnya). Support & warranty juga
  dihapus dari form (keputusan user 2026-11-20); kolomnya tetap di database dan nilai lama tidak diubah.
- **Serial number opsional & Daftarkan Unit berbaris** (permintaan user 2026-11-25; migrasi
  `20261125090000_optional_serial_number`): `Asset.serialNo`, `DemoLoanItem.serialNo` & `GoodsReturnItem.serialNo` boleh
  `NULL` (unique index tetap — banyak `NULL` tidak bentrok). Berlaku di Daftarkan Unit, Ubah Unit & Terima Barang; yang
  diisi tetap UPPERCASE, unik (`assertSerialAvailable` melewati yang kosong) dan tidak boleh dobel antarbaris form
  (`refineUniqueSerials`). Tampilan: `snLabel` → "SN X" / "Tanpa S/N", `snSuffix` → " · SN X" / kosong; PTF & HAF
  mengelompokkan per part number (`groupLoanItems` → `{ deviceName, quantity, serials }`: unit tanpa S/N ikut dihitung di
  Qty, serialnya tidak ditulis). Unit tanpa S/N yang diterima lagi dari principal selalu jadi unit baru (tidak bisa
  dikenali). **Daftarkan Unit** = halaman `/inventory/baru` (Admin & Operational, `requireInventory("manage")`), bukan
  dialog lagi: "Tambah baris", "Salin" (baris baru dengan isian sama tanpa S/N, fokus ke S/N); `assetBatchSchema` →
  `createAssets` satu transaksi (satu baris gagal → tidak ada yang tersimpan, pesan di `units.<i>.<field>`), audit `Asset`
  CREATE per unit. Ubah Unit tetap dialog satu unit (`updateAssetAction`). Baris unit form dipakai bersama dengan Terima
  Barang (`inventory/unit-row.tsx`, `unitRowSchema`).
- **Jumlah per baris** (permintaan user 2026-11-25, Daftarkan Unit & Terima Barang): satu baris = `quantity` unit sejenis
  (bilangan bulat 1–50) dan tiap unit tetap baris `Asset` sendiri (dipinjam, dikembalikan & disimpan di rak per unit —
  bukan stok). Isian S/N (`serials`) = daftar, satu per baris (koma / titik koma / tab juga pemisah, `splitSerials`),
  opsional, tidak lebih banyak dari jumlah, tidak dobel di baris maupun antarbaris; unit sisanya tanpa S/N. Semua unit di
  satu baris memakai part number, kategori, catatan, rak & posisi yang sama. Total unit satu form ≤ `MAX_UNITS_PER_FORM`
  (50). `expandUnitRows` memecah baris jadi unit (serial dipakai berurutan); error S/N dari service menyebut serialnya
  ("Serial number sudah terdaftar: X") di `units.<i>.serials`. Di Terima Barang, serial dalam daftar yang pernah
  dikembalikan ke principal tetap mengaktifkan unit lamanya.
- **Penerimaan Barang** (2026-11-20, `GoodsReceipt`, `services/goods-receipt.ts#receiveGoods`, halaman
  `/inventory/penerimaan`): barang yang dipinjam AMI dari principal / distributor wajib dicatat di sini — **hanya
  Operational**; satu kedatangan = **satu HAF**, banyak unit. Isian: principal / distributor + nama, kontak (wajib),
  tanggal terima (≤ hari ini), PIC (Engineer / Sales aktif, `assertInventoryPic`), penerima (karyawan aktif), pengirim
  (opsional), keperluan, unit (part number, S/N opsional sejak 2026-11-25 & unik bila diisi — dobel di form & dengan unit
  terdaftar ditolak per baris `units.<i>.serialNo` —, kategori, rak & posisi, catatan; "Salin" menyalin baris tanpa S/N). Simpan → nomor HAF `NNN/AMI-HAF/<nama pemilik>/<tahun>` dari
  counter HAF yang sama dengan pengambilan peminjaman (`highestUsedSequence` memeriksa keduanya), unit dibuat dengan
  kepemilikan itu + `Asset.receiptId`, audit `Asset` CREATE (Riwayat Unit "Diterima dari Principal Cisco · HAF …") &
  `GoodsReceipt` CREATE. Cetak `/cetak/penerimaan/[id]` (lembar HAF bersama `components/print/haf-sheet.tsx`, asli +
  COPY): From = pemilik, up = kontak, Date = tanggal terima, Prepared By = Operational pencatat, Returned By = pengirim,
  Received By = penerima. Unit titipan lama tanpa penerimaan dibiarkan. Unit yang **dihapus** di Daftar Unit (soft delete,
  bukan dikembalikan) tidak dihitung / ditampilkan lagi di daftar, detail & cetak penerimaan (detail menyebut jumlahnya);
  penerimaan yang semua unitnya dihapus hilang dari daftar (2026-11-23). Serial yang pernah **dikembalikan** lalu dipinjam
  AMI lagi → baris `Asset` yang sama diaktifkan lagi (`deletedAt` & `returnedToOwnerAt` dikosongkan, `receiptId` baru;
  audit `Asset` UPDATE, Riwayat Unit "Diterima lagi dari …"); serial unit aktif tetap ditolak.
- **Pengembalian ke principal / distributor** (2026-11-20, keputusan user; `GoodsReturn` + `GoodsReturnItem`,
  `services/goods-receipt.ts#returnGoods`, halaman `/inventory/penerimaan/[id]/kembali`): **hanya Operational**, **per
  unit, boleh sebagian**. Isian: unit (milik penerimaan itu, masih di AMI — bukan di peminjaman aktif / tindak lanjut
  `heldLoanItemWhere`, bukan sedang diserahkan ke karyawan), tanggal (≥ tanggal terima, ≤ hari ini), kontak (up:,
  bawaan kontak penerimaan), karyawan AMI yang menyerahkan (Item Sender), penerima di principal (opsional), catatan.
  Simpan → **Product Trial Form** baru `NNN/AMI-PTF/<pemilik>/<tahun>` (2026-12-08, keputusan user: barang **keluar**
  dari AMI = PTF, HAF hanya barang **masuk**; counter PTF yang sama dengan peminjaman, `GoodsReturn.number`);
  `GoodsReturnItem` menyalin nama & S/N; unit keluar dari inventaris (`Asset.returnedToOwnerAt` + `deletedAt`, rak
  dikosongkan) sehingga **hilang dari Daftar Unit** & pilihan pinjam; audit `Asset` UPDATE (+ `returnNumber`; entri lama
  `returnHafNumber`, Riwayat Unit "Dikembalikan ke … · PTF/HAF …") & `GoodsReturn` CREATE. Detail penerimaan: status per
  unit (Di AMI / dipakai / Dikembalikan + nomor form), daftar pengembalian + "Cetak PTF"; daftar penerimaan: "x/y
  dikembalikan". Cetak `/cetak/pengembalian/[id]`: lembar PTF bersama peminjaman (`components/print/trial-form-sheet.tsx`):
  **Return To :** + up:, Date / PIC / Prepared By (tanpa Trial Periode), Remarks merujuk HAF penerimaan + catatan, tanda
  tangan Operational (yang mencatat) / PIC / Item Sender, Received By = penerima di principal. **Pengembalian lama**
  (2026-11-20 s.d. 2026-12-07) tetap bernomor HAF (tidak dinomori ulang — kertas & audit sudah menyebutnya) dan dicetak
  dengan lembar HAF lama ("To :"); jenis form dibaca dari nomornya (`goodsReturnFormKind`). `highestUsedSequence`
  memeriksa nomor pengembalian untuk PTF maupun HAF lama.
- **Hapus peminjaman & penerimaan barang** (2026-12-08, keputusan user — membersihkan data uji coba di produksi;
  `services/inventory-delete.ts`, migrasi `20261208110000_inventory_soft_delete`): **hanya Admin** (dicek di server),
  tombol **Hapus** di halaman detail, **alasan wajib** (5–300 karakter), **soft delete** (`deletedAt`), audit `DELETE`
  berisi isi lengkap + alasan + IP. Setelah terhapus kembali ke daftar.
  - **Peminjaman** (`deleteDemoLoan`): hanya status **Selesai / Dibatalkan / Ditolak** (`isDeletableLoanStatus`) — tidak
    menahan unit & tidak ada approval berjalan; yang masih berjalan diselesaikan dulu lewat alurnya. Kunci approval
    `DEMO_LOAN` → baris peminjaman. Semua approval-nya (DEMO_LOAN, DEMO_LOAN_RETURN, perpanjangan, pengembalian sebagian)
    diberi `ApprovalRequest.entityDeletedAt` → hilang dari antrian / monitor / "pengajuan saya" / lonceng ditolak, detail
    `/approval/[id]` 404, `revokeApproval` menolak. Daftar, detail (termasuk ubah, Pengecekan, cetak PTF/HAF), riwayat
    peminjaman unit, kondisi terakhir unit (`lastReturnConditions`), Riwayat Unit (audit peminjaman itu disaring, audit
    DELETE dilewati), dan hitungan "pernah dipinjam" (`deleteAsset`, `loanCount`) mengabaikannya; revisi pengajuan
    Ditolak yang sudah dihapus ditolak (`lockLoan`).
  - **Penerimaan barang** (`deleteGoodsReceipt`): kunci unit → penerimaan (urutan sama dengan `returnGoods`). Ditolak bila
    ada unit penerimaan itu yang punya riwayat peminjaman yang **belum dihapus** atau pernah diserahkan ke karyawan. Unit yang
    masih di AMI ikut dihapus (rak dikosongkan); **serial number semua unitnya dikosongkan** supaya unit aslinya kelak bisa
    dicatat lagi (nilai asli di audit). Pengembalian ke principal / distributor-nya ikut tersembunyi (detail & cetak 404).
    Daftar, detail, Kembalikan, cetak HAF, dan saran nama principal / distributor mengabaikannya.
  - **Nomor dibebaskan** (`freedFormNumber`): nomor PTF / HAF data yang dihapus diberi akhiran `#dihapus-<id>` (kolom unik,
    tidak terbaca parser nomor) sehingga Admin bisa mengatur ulang counter di Setting → Inventaris. Memulihkan data (oleh IT)
    = kosongkan `deletedAt` + kembalikan nomor & serial dari audit log (`entityDeletedAt` approval ikut dikosongkan).
- **Lokasi unit:** `Asset.rackId` + `rackPosition` opsional tapi berpasangan, posisi harus di dalam rak (dicek service).
  Nama perangkat tampil sebagai "Part number / deskripsi" (sesuai kolom Product Trial Form). Posisi rak tetap melekat
  selama unit dipinjam = tempat kembalinya.
- **Peminjaman** (`DemoLoan`, `services/demo-loan.ts`; Tahap 16.2, direvisi 2026-11-17):
  - **Kegunaan** (`LoanPurpose`, wajib): `BACKUP_UNIT` (pengganti sementara unit customer yang bermasalah) / `POC`
    (pengujian di customer) / `OTHER` + `purposeDetail` wajib (disimpan hanya untuk OTHER; tampil lewat
    `lib/demo-loan.ts#loanPurposeText`).
  - Pengaju: semua yang boleh melihat Inventaris (wajib punya data karyawan untuk Approval Flow). Saat diajukan nomor form
    terbit dan approval engine dibangun dengan **modul `DEMO_LOAN`** (Approval Flow; seed: Ko Yosep). Efek engine:
    disetujui final → `APPROVED` + `approvedAt`; ditolak → `REJECTED`; persetujuan dibatalkan → kembali `PENDING`
    (ditolak bila barang sudah diantar).
  - Status `PENDING` (menunggu approval) → `APPROVED` (disiapkan = antrian Operational) / `REJECTED` / `CANCELLED`;
    `ON_LOAN` (diantar) → `PICKUP` (pengambilan, HAF terbit; 2026-11-19) → `RETURNED` (sudah dicek) atau `FOLLOW_UP`
    (ada unit rusak / tidak lengkap, 2026-11-20) → `RETURNED`. Pemohon boleh mengubah selama `REJECTED`, atau
    `PENDING` yang belum disetujui level mana pun; revisi pengajuan yang ditolak = `restartApproval` (nomor sama, dari
    level 1). Batal (pemohon, `PENDING` / `REJECTED`): approval yang menunggu ditutup seperti sertifikat yang dihapus
    (level → `REJECTED` "Dibatalkan pemohon"; tidak muncul sebagai "ditolak" di lonceng).
  - Operational memilih **Item Sender** (karyawan aktif) setelah `APPROVED`; yang memilih tercatat di
    `operationalId` (nama di kolom "Operational" form cetak).
  - **Pengambilan** (2026-11-19, `scheduleLoanPickup`; Operational, `ON_LOAN` atau `PICKUP` = ubah jadwal): tanggal
    pengambilan (≥ `deliveredAt`, ≤ hari ini + `MAX_PICKUP_AHEAD_DAYS` 90) & kurir (karyawan aktif) → `PICKUP`,
    `pickupDate`, `courierId`, `hafPreparedById` = pelaku, nomor HAF terbit (dipakai lagi bila sudah pernah terbit).
    Perpanjangan `PENDING` ditutup (`closePendingExtensions`, catatan "Barang dijadwalkan diambil kembali"). Pengingat
    jatuh tempo & perpanjangan hanya untuk `ON_LOAN`, jadi berhenti. `cancelLoanPickup` (Operational, `PICKUP`) →
    kembali `ON_LOAN`, jadwal & kurir dikosongkan, `hafNumber` tetap melekat. Audit memuat `items` (Riwayat Unit:
    "Dijadwalkan diambil kembali" / "Jadwal pengambilan diubah" / "Pengambilan dibatalkan").
  - **Pengecekan Unit** (Tahap 16.5, revisi 2026-11-19, `returnDemoLoan`; Operational, hanya `PICKUP`, **kembali
    sepenuhnya**): setiap `DemoLoanItem` dicek tepat sekali — `returnCondition` (`ReturnCondition`: `GOOD` / `DAMAGED` /
    `INCOMPLETE`), `returnNote` (wajib bila bukan `GOOD`), `returnRackId` + `returnRackPosition` (berpasangan, dicek
    `assertRackPosition`; error rak/posisi dikirim ke kolom `items.<i>.<field>`). `returnedAt` (tanggal tiba) ≥
    `pickupDate` & ≤ hari ini, `returnedByName` opsional (yang menyerahkan, sesuai HAF), `returnNote` umum,
    `receivedById` = pelaku. Baris `Asset` dikunci `FOR UPDATE`; bila lokasi berubah, `Asset` diperbarui + audit `Asset`
    UPDATE (Riwayat Unit: perubahan Lokasi). **Urutan revisi 2026-11-20 (keputusan user):** ada `DAMAGED` /
    `INCOMPLETE` → **`FOLLOW_UP` dulu** (tanpa approval; lihat Tindak lanjut), semua `GOOD` → langsung `RETURN_REVIEW`
    (lihat Verifikasi Pengecekan Unit). Pengecekan (ulang) mengosongkan `resolvedCondition` semua unit & data tindak
    lanjut sebelumnya. Audit `DemoLoan` memuat `items` beserta kondisinya. Kondisi terakhir per unit
    (`demo-loan-queries.ts#lastReturnConditions`, memakai `finalCondition` = hasil tindak lanjut bila ada) menandai unit di
    Daftar Unit, detail unit & pemilih unit.
  - **Verifikasi Pengecekan Unit** (2026-11-20, keputusan user; urutan direvisi hari yang sama): dimulai saat Pengecekan
    Unit disimpan dengan semua unit `GOOD`, atau saat tindak lanjut diselesaikan — status **`RETURN_REVIEW`** (Menunggu
    verifikasi; semua unit tertahan) dan approval engine modul **`DEMO_LOAN_RETURN`** ("Verifikasi Pengembalian Unit",
    Approval Flow sendiri — bawaan & migrasi `…_demo_loan_return_flow` menyalin flow DEMO_LOAN = Ko Yosep;
    `demo-loan.ts#startReturnVerification` → `restartApproval`, jadi cek ulang = approval baru dari level 1). Engineer
    mencocokkan fisik unit dengan hasil cek **dan hasil tindak lanjutnya** (ringkasan per unit `lib/demo-loan.ts#returnCheckLine`
    + catatan tindak lanjut di Approval Center, email, detail). Efek (`demo-loan-return-effects.ts`): disetujui final →
    `RETURNED` (verifikasi yang dimulai dengan alur lama dan masih punya unit bermasalah tanpa hasil → `FOLLOW_UP` seperti
    dulu); ditolak (alasan wajib) → kembali `PICKUP`, Operational membuka Pengecekan Unit lagi (alasan tampil, isian
    sebelumnya jadi isian awal; masih bermasalah → tindak lanjut lagi). Tanpa REVERT_EFFECTS (tidak bisa dibatalkan
    setelah final). `RejectEffect` kini menerima `options.actorId` untuk audit. Riwayat Unit: "Pengecekan diverifikasi" /
    "Verifikasi pengecekan ditolak".
  - **Tindak lanjut** (2026-11-20, keputusan user): status `FOLLOW_UP` = sudah dicek tapi ada unit Rusak / Tidak lengkap,
    belum diverifikasi & belum Selesai. **Semua unit peminjaman tertahan** sampai verifikasi disetujui (revisi 2026-11-20:
    verifikasi kini SETELAH tindak lanjut dan penolakan berarti semua unit dicek ulang, jadi unit `GOOD` tidak lagi
    langsung bebas; `services/demo-loan-hold.ts#heldLoanItemWhere`, dipakai pengajuan, pilihan form, Daftar Unit & detail unit).
    Pemberitahuan ke **PIC** (akun aktif milik karyawan `picId`) & **Operational** aktif — bukan pemohon: email
    `loan-follow-up` (`mail/demo-loan-emails.ts#buildLoanFollowUpEmails`: unit + kondisi + catatan per unit, catatan
    pengembalian, Reply-To silang PIC ↔ Operational) dikirim action setelah commit, lalu diulang tiap 7 hari oleh job
    `reminder.demo-loan` (`demo-loan-reminder.ts#loanFollowUpReminders`, klaim atomik `updateManyAndReturn` pada
    `followUpRemindedAt`); lonceng `loanfollowup:<loanId>:<minggu>` (danger) sampai selesai, muncul lagi tiap minggu
    bila dihapus. Hanya **Operational** yang menutup (`resolveLoanFollowUp`): hasil tiap unit bermasalah `RESOLVED`
    (→ `resolvedCondition = GOOD`) / `UNRESOLVED` (→ sama dengan `returnCondition`, unit tetap ditandai) + catatan wajib
    5–500 → **`RETURN_REVIEW` + approval `DEMO_LOAN_RETURN`** (revisi 2026-11-20; email approval dikirim action setelah
    commit), `followUpNote` / `followUpResolvedAt` / `followUpResolvedById`; audit `items` (Riwayat Unit
    "Tindak lanjut selesai", hanya untuk unit bermasalah). Migrasi `…_demo_loan_follow_up_data` memindahkan peminjaman
    `RETURNED` lama yang punya unit bermasalah ke `FOLLOW_UP` (email pertamanya dikirim job harian).
  - **Penyelesaian sebagian** (2026-12-08, permintaan user: 26 dari 28 unit distributor sudah kembali & harus segera
    dikembalikan ke distributor, 2 masih di customer; `services/demo-loan-release.ts`, migrasi
    `20261208090000_demo_loan_partial_release`). Unit yang masih di peminjam **tidak punya kondisi sendiri** — dicatat
    `INCOMPLETE` + keterangan (mis. "masih ada di customer") dan rak dikosongkan. Selama `FOLLOW_UP`, Operational bisa:
    (1) **Isi Hasil Tindak Lanjut** per unit (`resolveLoanUnits`, `unitFollowUpSchema`: centang unit bermasalah → satu
    hasil + catatan 5–300 → `resolvedCondition` + `resolvedNote` + `resolvedAt`; boleh diubah selama unit belum bebas /
    tidak sedang diverifikasi); (2) **Selesaikan Unit yang Sudah Kembali** (`submitLoanRelease`, `loanReleaseSchema`:
    centang + "Pilih semua yang sudah kembali", catatan opsional) → `DemoLoanRelease` (`PENDING/APPROVED/REJECTED`) +
    `DemoLoanReleaseItem`, approval engine modul **`DEMO_LOAN_RELEASE`** ("Verifikasi Pengembalian Sebagian") dengan
    `flowModule = DEMO_LOAN_RETURN` (FLOWLESS, tidak diatur di Setting). Syarat unit (`lib/demo-loan.ts#releaseBlockReason`,
    dicek ulang di server dengan baris `DemoLoan` dikunci): `GOOD`, atau bermasalah yang hasil tindak lanjutnya sudah
    diisi; belum bebas & tidak sedang di verifikasi lain. Efek (`demo-loan-release-effects.ts`): final →
    `DemoLoanItem.releasedAt` (unit **bebas**: `heldLoanItemWhere` menyaring `releasedAt: null`, jadi otomatis bisa
    dipinjam lagi / dikembalikan ke principal / distributor); semua unit bebas → `RETURNED` (+ `followUpResolvedAt/ById`);
    ditolak → `REJECTED`, unit tetap tertahan & bisa diajukan lagi. Tanpa REVERT_EFFECTS. (3) **Jadwalkan Pengambilan
    Sisa Unit** (`scheduleRemainingPickup`, `remainingPickupSchema`): unit yang masih perlu tindak lanjut (`needsFollowUp`)
    + tanggal (≥ tanggal pengecekan, ≤ 90 hari) + kurir → `DemoLoanPickup`, `DemoLoanItem.pickupId`. HAF **nomor sama**:
    `/cetak/peminjaman/[id]/haf?pengambilan=<id>` hanya memuat unit pengambilan itu (Remarks "Remaining units — n of N");
    HAF tanpa parameter = pengambilan pertama tanpa unit susulan. Begitu ada verifikasi sebagian `PENDING`/`APPROVED`,
    **Selesaikan Tindak Lanjut** sekaligus (`resolveLoanFollowUp` → `RETURN_REVIEW`) ditolak: unit yang sudah bebas tidak
    boleh ikut dicek ulang bila verifikasi seluruh peminjaman ditolak; sisa unit diselesaikan lewat (2). Alur lama (semua
    Baik, atau tindak lanjut sekaligus tanpa penyelesaian sebagian) tidak berubah. Pengingat tetap email tindak lanjut
    mingguan ke PIC & Operational (merinci hanya unit yang masih perlu ditindaklanjuti, menghitung yang sudah bebas /
    tinggal diselesaikan); lonceng sama. Riwayat Unit: audit `DemoLoan` berpenanda `event` (`UNIT_FOLLOW_UP`,
    `REMAINING_PICKUP`, `RELEASE_APPROVED`, `RELEASE_REJECTED`) yang hanya memuat unit terlibat
    (`asset-history.ts`). Halaman detail: bagian **Penyelesaian unit** (`#pengembalian-sebagian`; ringkasan jumlah,
    tombol, pengambilan susulan + Cetak HAF, riwayat verifikasi + Setujui / Tolak). Penerimaan Barang → Kembalikan:
    label unit yang masih tertahan membedakan "Sudah kembali, belum diselesaikan di peminjaman" / "Menunggu verifikasi
    pengembalian sebagian" / "Masih ditindaklanjuti". Link `/inventory/peminjaman/pengembalian/[id]` → detail peminjaman.
  - **Hardware Admission Form** (HAF): nomor `NNN/AMI-HAF/<pemilik unit>/<tahun>` terbit saat **pengambilan
    dijadwalkan** (bukan lagi saat barang kembali), counter `NumberSequence` prefix `HAF`, `month = 0`, bisa diatur Admin
    seperti PTF (`getFormCounter` / `setFormCounter`, `FormKind`; pratinjau memakai segmen contoh `pemilik`). Cetak di
    `/cetak/peminjaman/[id]/haf` (`PICKUP` / `RETURNED`) — dibawa kurir AMI, jadi berisi data sebelum dicek: From / up,
    Date (tanggal pengambilan) / PIC / Prepared By (`hafPreparedBy`), unit per part number + S/N (tanpa kondisi), Remarks
    (rujukan nomor PTF, kegunaan), Returned By (peminjam, diisi tangan) / Received By (kurir).
  - **Cetak** (Tahap 16.3; asli + copy 2026-11-19): `/cetak/peminjaman/[id]` (layout `(print)`, lembar
    `components/print/trial-form-sheet.tsx` — dipakai juga PTF pengembalian ke principal / distributor), sejak `APPROVED`,
    semua user Inventaris. Sekali cetak = **2 lembar A4**: asli, lalu copy bertanda **COPY** di atas judul
    (`components/print/form-copy.tsx`); berlaku juga untuk HAF. Lembar pertama `print:break-after-page`, tinggi tetap
    268 mm. Ukuran A4 lewat `<style>@page</style>` di halaman itu saja (bukan `@page` bernama — elemen kosong sebelum form
    membuat Chrome menyisipkan lembar kosong). Identitas kantor di `lib/company.ts`, logo `src/assets/brand/`.
  - **Sudah Diantar** (Operational, `APPROVED` + Item Sender sudah dipilih): `ON_LOAN`, `deliveredAt`
    (≤ hari ini, ≥ tanggal pengajuan), `receivedByName` opsional; audit memuat `items` (Riwayat Unit). Setelah itu efek
    revert approval ditolak & Item Sender terkunci. Jatuh tempo hanya berubah lewat perpanjangan (16.4).
  - **Peringatan jatuh tempo** (Tahap 16.4, `services/demo-loan-reminder.ts`, job `reminder.demo-loan`): untuk `ON_LOAN`,
    tahap = hari relatif jatuh tempo (`lib/demo-loan.ts#dueReminderStage`): -7 (dilewati bila H-7 < tanggal mulai), -1
    (H-1 / hari H), 1, 8, 15, … (terlambat, tiap `OVERDUE_REPEAT_DAYS` = 7). Hanya tahap terbaru → worker mati tidak
    menumpuk email. Klaim lewat `DemoLoanReminder` (unik `loanId + dueDate + stage`, `createManyAndReturn` +
    `skipDuplicates`) — hanya baris baru yang dibuatkan email (`loan-due-soon` / `loan-overdue`,
    `mail/demo-loan-emails.ts#buildLoanDueEmails`) ke pemohon aktif + Operational aktif (tanpa cadangan Admin sejak
    2026-11-19), dengan Reply-To silang (pemohon ↔ Operational). Kontak peminjam tidak pernah dikirimi. `Terlambat`
    dihitung (`LoanRow.overdue`, `daysLeft`), tidak disimpan.
  - **Perpanjangan** (Tahap 16.4, `services/demo-loan-extension.ts`): `DemoLoanExtension` (previous/new due date,
    alasan, status `PENDING/APPROVED/REJECTED/CANCELLED`). Diajukan pemohon / Operational saat `ON_LOAN`; baris
    `DemoLoan` dikunci `FOR UPDATE`, maks. satu `PENDING`; tanggal baru > jatuh tempo, ≥ hari ini, ≤ `maxLoanEnd`
    (`extensionDueError`). Approval engine modul `DEMO_LOAN_EXTENSION` dengan `flowModule = DEMO_LOAN`
    (`approval-modules.ts#FLOW_MODULE_OF`; tidak bisa dipilih di Setting → Approval Flow, ditolak validator). Efek
    (`demo-loan-extension-effects.ts`, terpisah supaya tidak ada impor melingkar): final → kunci `DemoLoan`, cek masih
    `ON_LOAN` & jatuh tempo = `previousDueDate`, set `dueDate` + audit `DemoLoan` dengan `items` (Riwayat Unit "Jatuh tempo
    diperpanjang"); revert → kembali bila belum berubah lagi; reject → `REJECTED`. Batal oleh pengaju / pengambilan
    dijadwalkan (`closePendingExtensions` di `scheduleLoanPickup`) → `CANCELLED`, approval ditutup seperti pembatalan peminjaman. Final →
    email `loan-extended` ke Operational. Link `/inventory/peminjaman/perpanjangan/[id]` → detail peminjaman.
  - Unit di peminjaman `PENDING` / `APPROVED` / `ON_LOAN` / `PICKUP` / `RETURN_REVIEW` / `FOLLOW_UP` (kecuali unit yang
    sudah diselesaikan lebih dulu, `releasedAt`, 2026-12-08) tidak bisa diajukan lagi; baris `Asset` dikunci `FOR UPDATE`
    (urut id) saat mengajukan, merevisi, dan menghapus unit. Unit yang pernah diajukan tidak bisa dihapus.
  - `DemoLoanItem` menyalin nama, SN, rak & posisi saat diajukan (form cetak & riwayat tidak berubah walau data unit
    diubah belakangan).
  - Peminjam: `borrowerName` wajib; `customerId` terisi bila nama sama dengan Customer aktif (tanpa beda huruf, ejaan
    diseragamkan). Nama baru tidak menambah Customer. Input: Base UI Autocomplete (`components/form/autocomplete-input.tsx`).
  - **Jangka pinjam** (2026-11-17): pengaju mengisi tanggal mulai & tanggal selesai (`dueDate` = hari terakhir =
    jatuh tempo). Lamanya dihitung, tidak disimpan (`lib/demo-loan.ts#loanSpan` / `formatLoanDuration`): bulan penuh =
    tanggal yang sama di bulan berikutnya (dijepit ke akhir bulan), sisanya hari, keduanya inklusif — 14 Mar – 13 Apr =
    "1 bulan", 17 Nov – 31 Des = "1 bulan 15 hari", 17 Nov 2026 – 21 Jan 2028 = "1 tahun 2 bulan 5 hari". Tanggal mulai:
    boleh lampau (peminjaman yang sudah berjalan dicatat belakangan, 2026-11-25) s/d 1 tahun ke depan; tanggal selesai ≥
    tanggal mulai, maks. 2 tahun (`maxLoanEnd`). Tanggal diantar ≥ tanggal mulai atau tanggal pengajuan, mana yang lebih
    dulu (`earliestDeliveryIso`), ≤ hari ini. Form cetak:
    "1 Year 2 Months 5 Days (21 January 2028)".
  - **PIC** (2026-11-19, dulu Sales Person; kolom `picId` → `Employee`) = karyawan aktif divisi `ENGINEER` / `SALES`
    (`INVENTORY_DIVISIONS`); pemohon Engineer / Sales terpilih otomatis. Tercetak sebagai "PIC" di kotak atas & tanda
    tangan PTF serta kotak HAF. Kontak di perusahaan peminjam = `contactName` / `contactEmail` ("Kontak Peminjam (up:)",
    dulu "PIC") — hanya kontak, sistem tidak mengirim email ke peminjam (termasuk pengingat jatuh tempo). Migrasi
    `20261119090000_demo_loan_pic_pickup` hanya mengganti nama kolom (data lama tetap).
  - Nomor form `NNN/AMI-PTF/<pemilik unit>/<tahun>` (2026-11-19, dulu bulan Romawi) terbit saat diajukan; segmen pemilik
    = "AMI" atau nama principal / distributor (`DemoLoan.unitOwner`, `lib/demo-loan.ts#unitOwnerSegment`; "/" diganti
    "-"). **Satu form = satu pemilik** (`loanUnitOwners`, beda huruf besar/kecil dianggap sama; campur ditolak dengan
    pesan & ditandai di form). Revisi yang mengganti pemilik mengganti segmennya (urutan & tahun tetap, `entityNumber`
    approval ikut). Nomor lama tidak diubah; `parseTrialFormNumber` / `parseHafNumber` menerima segmen tengah apa pun.
    Counter `NumberSequence` prefix `PTF`, `month = 0` (urut per tahun) — **dipakai bersama pengembalian barang ke
    principal / distributor** sejak 2026-12-08 (satu urutan untuk semua barang keluar). Admin mengatur nomor terakhir
    tahun berjalan (Setting → Inventaris & Rak), minimal nomor tertinggi yang sudah dipakai peminjaman maupun pengembalian.
- **Riwayat Unit** (`services/asset-history.ts`, halaman detail unit): disusun dari AuditLog — `Asset` CREATE/UPDATE/DELETE
  (pelaku, waktu, kolom sebelum → sesudah; lokasi memakai nama rak), `DemoLoan` yang memuat unit di `before`/`after.items`
  (diajukan, diajukan ulang, ditambahkan/dikeluarkan saat revisi, dibatalkan, diantar, pengambilan, kembali), dan keputusan
  `ApprovalRequest` APPROVE/REJECT peminjaman itu (dicocokkan lewat nomor form; hanya selama unit masih ada di pengajuan).
  Tahap berikutnya wajib mencatat audit `DemoLoan` dengan `items` supaya ikut riwayat.

### 6.7 Booking ruang meeting (Fase 17, 2026-11-23; URD MTG-01…09)
File: `lib/meeting-room.ts` (aturan murni), `validators/meeting-room.ts`, `services/meeting-room.ts` (mutasi),
`services/meeting-room-queries.ts` (kalender, Booking Saya), `mail/meeting-booking-emails.ts`, halaman `/ruang-meeting`,
`/ruang-meeting/saya`, `/setting/ruang-meeting`.
- **Data:** `MeetingRoom` (`number` unik, `name`, `isActive`; Ruang Meeting 1 aktif & 2 nonaktif dibuat migrasi
  `20261123100000_meeting_room_booking` + `seedMeetingRooms`). `MeetingBooking` (`roomId`, `userId` pemesan = User,
  `agenda`, `startAt`/`endAt` timestamp UTC, `status` ACTIVE/CANCELLED, `editedAt` = jatah ubah 1× terpakai,
  `cancelledAt`/`cancelledById`/`cancelReason`). Batal = status CANCELLED (bukan dihapus). Tanpa approval & tanpa nomor dokumen.
- **Anti bentrok (race condition):** exclusion constraint `MeetingBooking_no_overlap` —
  `EXCLUDE USING gist ("roomId" WITH =, tsrange("startAt","endAt",'[)') WITH &&) WHERE (status = 'ACTIVE')` (extension
  `btree_gist`) + CHECK `endAt > startAt`. Dibuat manual di migrasi; Prisma tidak mengenalnya tapi tidak menghapusnya
  (`migrate diff` kosong). Booking = satu INSERT tanpa cek-lalu-simpan; permintaan bersamaan → yang kedua gagal `23P01`
  (Prisma: `PrismaClientKnownRequestError` P2039/P2010, `meta.driverAdapterError.cause.originalCode`) →
  `isBookingOverlapError` → `ServiceError` "Ruang … sudah dibooking HH:MM–HH:MM oleh …". `[)` = booking bersambung boleh.
- **Ubah 1× & batal:** `updateMany` bersyarat (`editedAt: null, startAt > now` / `status: ACTIVE`) → dua tab / klik ganda
  tidak dobel. **Booking vs saklar ruang:** booking & ubah mengunci baris ruang `SELECT … FOR SHARE` lalu cek `isActive`;
  nonaktifkan mengunci `FOR UPDATE` lalu menolak bila ada booking ACTIVE dengan `endAt > now`.
- **Aturan jadwal** (`bookingWindowProblem`): Senin–Jumat, bukan `Holiday` (deletedAt null), di dalam jam operasional
  `AppSetting meetingRoom.hours` (default 08:30–17:30; perubahan hanya untuk booking baru/diubah), kelipatan 30 menit, satu
  hari, tanggal ≤ hari ini + 30, jam mulai > sekarang. **Hak** (`bookingRights`): pemilik ubah 1× & batal sebelum mulai;
  Admin batal siapa pun sebelum selesai (alasan wajib bila bukan miliknya).
- **Batas booking aktif (audit keamanan 2026-11-26):** maks `MAX_ACTIVE_BOOKINGS_PER_USER` = 10 booking ACTIVE yang belum
  selesai (`endAt > now`) per orang; Admin tidak dibatasi. Dicek hanya saat membuat booking (ubah tidak menambah jumlah),
  setelah kunci advisory per orang (`pg_advisory_xact_lock(hashtext('meetingRoom.quota:<userId>'))`) supaya klik ganda tidak
  lolos menjadi 11. Booking ke-11 → `ServiceError` "Anda sudah punya 10 booking yang belum selesai…".
- **Email** (enqueue setelah commit, ke pemesan): `meeting-booked`, `meeting-updated` (jadwal lama → baru),
  `meeting-cancelled` (oleh siapa + alasan bila Admin). Semua aksi tercatat AuditLog (`MeetingBooking`, `MeetingRoom`,
  `AppSetting`). Action selalu `revalidatePath("/ruang-meeting")`, juga saat bentrok, supaya kalender langsung terbarui.

## 7. Notifikasi & Job (pg-boss, `worker/`)

| Job | Jadwal | Isi |
|---|---|---|
| `email.send` | on-demand | kirim email, catat `EmailLog`, retry 3× backoff |
| `leave.rollover` | harian 00:30 | buat `LeaveBalance` periode baru |
| `reminder.certificate` | harian 07:00 | sertifikat kadaluarsa H-30 |
| `reminder.asset` | harian 07:00 | support/warranty berakhir H-30 |
| `reminder.demo-loan` | harian 07:00 | jatuh tempo peminjaman unit: H-7, H-1, terlambat tiap 7 hari → pemohon & Operational (§6.6, Tahap 16.4) |
| `holiday.sync` | harian 06:00 + tombol Admin | libur nasional besok s/d akhir tahun depan dari kalender publik Google → tabel `Holiday` (lihat bawah) |

**Sinkronisasi libur nasional** (2026-11-18; `lib/holidays/google-calendar.ts` + `services/holiday-sync.ts`;
menggantikan API apipedia yang baru punya data tahun berjalan):
- **Sumber:** dua feed `.ics` publik Google "Hari Libur di Indonesia" (tanpa token): `en.indonesian` → tanggal & jenis libur
  (DESCRIPTION "Public holiday" / "Observance"; cuti bersama = nama memuat "Joint Holiday"), `id.indonesian` → nama
  ("(belum pasti)" = tentatif), dicocokkan per tanggal. Penanda feed Indonesia tidak menentukan libur: sejak 2026-11-18
  Google menandai semua acaranya "Perayaan" (perbaikan 2026-11-20). Tanggal yang berisi libur & perayaan sekaligus →
  nama perayaan yang dikenal (nama Indonesia di tanggal yang di feed Inggris hanya perayaan) dibuang. Unduh: alamat tetap HTTPS, pengalihan manual hanya ke `*.google.com` (maks. 3), timeout 15 detik, wajib
  `text/calendar`, dibaca bertahap maks. 1 juta karakter. Parser: unfold baris, hanya DTSTART/DTEND (VALUE=DATE)/SUMMARY/
  DESCRIPTION, tanggal nyata, acara maks. 14 hari & 2.000 acara, nama ≤ 150 tanpa karakter kontrol; penanda tak dikenal
  atau jumlah acara di tanggal libur kedua feed berbeda → seluruh feed ditolak (`HolidaySourceError`, pesan aman untuk Admin).
- **Model:** `Holiday.source` (MANUAL diisi Admin / SYNC), `Holiday.removedBySync`; `HolidayPendingChange` (unik
  kind+date); `HolidayChange` (riwayat per `runId`, `affectedLeaveIds`). `addHolidays` (Admin) selalu menulis MANUAL.
- **Aturan:** jangkauan besok s/d 31 Des tahun depan; tahun tanpa baris SYNC → ADD langsung (impor awal); selebihnya
  ADD / REMOVE / RENAME libur SYNC dicatat pending dan diterapkan bila masih sama ≥ `CONFIRM_AFTER_HOURS` (20) jam,
  dibatalkan bila hilang; > `MAX_CHANGES_PER_RUN` (6) siap sekaligus → `blocked`. MANUAL, dihapus Admin, hari ini & lampau
  tidak disentuh; MANUAL nasional yang tidak ada di sumber hanya dilaporkan (`unmanaged`). REMOVE = soft delete +
  `removedBySync` (boleh dipulihkan sinkronisasi). Satu transaksi + `pg_advisory_xact_lock`; audit CREATE/UPDATE/DELETE.
- **Cuti terdampak:** per ADD/REMOVE pada hari kerja, `LeaveRequest` PENDING/APPROVED yang rentangnya memuat tanggal itu →
  `HolidayChange.affectedLeaveIds`; saldo tidak dikoreksi. Email `holiday-change` (`mail/holiday-emails.ts`) & lonceng
  (`holidaychange:<runId>`, `holidaysync:blocked:<tgl>`) ke penerima `AppSetting` `holiday.notifyUserIds` (Setting →
  Jatah Cuti; kosong = Admin aktif).
- **Tombol** "Sinkronkan sekarang" = `enqueueJob("holiday.sync", { requestedBy })` `singletonSeconds: 60`; worker
  memastikan `requestedBy` Admin aktif sebelum dipakai sebagai pelaku audit. Status di `AppSetting` `holiday.sync.last`.
| `attendance.auto-clock-out` | tiap 5 menit | absen tanpa clock out yang sudah lewat jam pulang (`attendance.workHours`) → clock out = jam pulang, `Attendance.autoClockOut = true` (clock in setelah jam pulang → 23:59). Karyawan yang lembur masih bisa clock out sendiri sekali di hari yang sama (2026-10-30) |

Template email: `approval-requested`, `approval-progress`, `approval-final`, `reminder-expiry`. Semua berisi nomor dokumen, ringkasan, dan link ke halaman detail.
Peminjaman unit (Fase 16.2): pengajuan, keputusan & pembatalan persetujuan memakai email approval engine (rincian
kegunaan, peminjam, periode, unit + SN). Setelah disetujui final, `loan-approved` (`lib/mail/demo-loan-emails.ts`) ke
Operational aktif (belum diatur → Admin aktif): "siapkan barang & cetak form". Tidak ada email ke perusahaan peminjam.
Tahap 16.4: `loan-due-soon`, `loan-overdue` (pengingat), `loan-extended` (perpanjangan disetujui → Operational).

**Akun pengirim & kebersihan header** (Tahap 16.4, 2026-11-18): semua email dikirim dari satu akun SMTP
(`ami.zoom@arthamitra.co.id`, `SMTP_USER` = alamat `MAIL_FROM`), dipasang Tim IT di `.env.production` service worker
saja (07-DEPLOYMENT §4.4). `OutgoingEmail.replyTo` opsional (header Reply-To). Worker (`processEmailJob`) menolak
penerima yang bukan satu alamat polos, membuang Reply-To yang tidak valid, dan membersihkan subjek dari karakter kontrol
(`mail/headers.ts#safeSubject` / `isSingleAddress`) — isian user (mis. nama peminjam) di subjek tidak bisa menyisipkan
header. Isi email dirender React Email (ter-escape).

**Lonceng notifikasi** (`services/notifications.ts`): isinya dihitung dari data terkini (dokumen/sertifikat akan berakhir,
antrian approval, pengajuan ditolak 30 hari terakhir). Sejak 2026-11-16 notifikasi yang **dibuka** (diklik) atau
**dihapus** (tombol ×, bisa diurungkan ±6 detik) disembunyikan untuk user itu lewat `NotificationDismissal` (`userId` +
`key`, berlaku di semua perangkat, tanpa data pribadi). Kunci memuat versi notifikasi, jadi kejadian baru tetap muncul:

| Notifikasi | Kunci | Muncul lagi bila |
|---|---|---|
| Pengajuan ditolak | `rejected:<id approval>:<waktu tolak>` | diajukan ulang lalu ditolak lagi (approval baru) |
| Dokumen / sertifikat | `expiry:<doc\|cert>-<id>:<tanggal berakhir>:<month\|week\|expired>` | naik tahap (30 hari → ≤ 7 hari → kadaluarsa) atau tanggal berakhir diganti |
| Antrian approval | `approval` + `context` = id pengajuan yang dilihat saat dihapus | ada pengajuan menunggu yang belum ada di `context` |
| Peminjaman unit disetujui, siap disiapkan (Operational & Admin, 2026-11-17) | `loanqueue` + `context` (sama dengan antrian approval) | ada peminjaman disetujui baru yang belum ada di `context` |

Catatan berlaku 60 hari (`DISMISSAL_RETENTION_DAYS`; lebih lama diabaikan & dibersihkan saat user menghapus notifikasi
berikutnya). Aksi `dismissNotificationAction` / `restoreNotificationAction` hanya menerima kunci berformat di atas
(`validators/notification.ts`) dan hanya mencatat notifikasi yang memang sedang berlaku untuk user itu. Tidak ditulis ke
AuditLog (preferensi tampilan pribadi, bukan data bisnis).

## 8. File Storage (`lib/storage/`)
Interface `put(bytes, ext) → key`, `get(key) → bytes`, `delete(key)`. Implementasi awal `LocalStorage` (`UPLOAD_DIR`), siap ditambah `S3Storage`. Key = `<uuid>.<pdf|jpg|png>` (format lain ditolak → aman dari path traversal). Upload lewat `saveUpload(file)`: validasi magic bytes + ukuran, lalu simpan. Isi file disimpan terenkripsi AES-256-GCM (header `OAE1`, key file sebagai AAD) dan dibuka di dalam `get()`, jadi ukuran, unduhan, dan hak akses tidak berubah; file lama tanpa header tetap terbaca (hardening Tahap 4).

Route `/api/files/[key]` (key, bukan id, karena file tersimpan sebagai `fileKey` di `Document` (termasuk dokumen kandidat), `Certificate`, dan `AttendanceAppeal`). Pemilik dicari di tabel-tabel itu. Izin: Admin (approver selalu Admin, §4.2), atau karyawan pemilik file. Belum login → 401, tidak berhak → 403, tidak ada → 404.

## 9. Keamanan
- Password hash argon2. Password baru 15–128 karakter tanpa aturan komposisi; ditolak bila berupa
  karakter berulang, deret (123…/qwerty…), kata umum + angka/simbol, atau memuat nama/email pemilik
  (`lib/password-policy.ts`, NIST SP 800-63B-4) — hardening 2026-10.
- Akun baru, hasil konversi kandidat, dan hasil reset Admin wajib ganti password saat login berikutnya
  (`User.mustChangePassword` → `/ganti-password`). Karyawan bisa ganti password sendiri (password lama wajib benar).
- Session JWT httpOnly; role, employeeId & `sessionVersion` di token. Sesi berakhir setelah 1 jam tidak aktif
  atau 12 jam sejak login. Ganti/reset password menaikkan `User.sessionVersion` → semua sesi lama dicabut.
  **Logout juga mencabut semua sesi akun itu** di semua perangkat (`endAllSessions`, audit keamanan 2026-11-26), supaya
  cookie yang sempat tersalin tidak bisa dipakai lagi. User nonaktif ditolak saat login dan di setiap request.
- Guard `requireUser()` / `requireAdmin()` di setiap Server Action & page. `src/proxy.ts` (cek login cepat + CSP) berlaku
  untuk semua path kecuali `api`, `_next/static`, `_next/image`, `favicon.ico`; halaman publik hanya `/login` **persis**
  (`isPublicPath`). Dulu pencocokan awalan (`startsWith("/login")`) membuat `/loginx` dkk. publik sehingga Server Action
  login bisa dipanggil di luar batas login nginx (`location = /login`); dulu path berakhiran `.png/.jpg/…` juga dilewati
  proxy (tanpa CSP) — keduanya ditutup 2026-11-26.
- **Akun yang dilindungi** (`services/account-protection.ts`, audit keamanan 2026-11-26): super admin tidak bisa diubah
  Admin lain mana pun; akun **pemegang kunci pemulihan** (email di `RECOVERY_KEY_HOLDERS`) — role, aktif/nonaktif, reset
  password/MFA, resign/rehire, email login — hanya boleh diubah super admin (`assertCanManageAccount`). Email pemegang
  kunci hanya bisa dipasang/dilepas super admin, juga di akun sendiri (`assertCanSetLoginEmail`), karena status pemegang
  kunci mengikuti email login: tanpa ini Admin lain bisa memindahkan email direktur ke akunnya, membuat kunci pemulihan,
  lalu ikut membuka backup. Berlaku di Setting → User, form Karyawan (ubah / tambah / resign / rehire), dan konversi
  kandidat. Mengganti email login seseorang lewat form karyawan mencabut semua sesi akun itu.
- Rate limit login (`LOGIN_FAILED` di AuditLog, dengan IP): ditahan 15 menit bila 5 gagal dari email+IP yang sama,
  20 gagal ke satu email, atau 20 gagal dari satu IP. Email tak terdaftar tetap menjalankan argon2 (anti enumerasi akun).
- **MFA (hardening Tahap 5, 2026-10-20):** semua role wajib kode 6 digit TOTP (awalnya Admin & Approver; Staf ikut
  wajib sejak 2026-10-30 — `mfaRequired` di `lib/roles.ts`) (Google/Microsoft Authenticator;
  RFC 6238, SHA-1, 30 detik, toleransi ±1 langkah) — `services/mfa.ts`, library `otpauth` + `qrcode`. Belum terdaftar →
  setelah login (dan setelah ganti password awal) diarahkan ke `/mfa` sebelum bisa memakai aplikasi; route API memakai
  `getReadyUser()`. Login dua langkah: password benar → form meminta kode (`mfa_required`); kode salah dihitung
  `LOGIN_FAILED`. Kode yang sama tidak bisa dipakai dua kali (`User.mfaLastStep`). Rahasia disimpan terenkripsi
  (`User.mfaSecret`, `encryptText`). 10 kode cadangan sekali pakai (`MfaBackupCode`, hanya hash SHA-256), ditampilkan
  sekali, bisa dibuat ulang di `/mfa` dengan kode authenticator. Admin me-reset MFA user lain (Setting → User, bukan
  akun sendiri) → data MFA dihapus, sesi dicabut, tercatat di audit (`after.mfaReset`). Email `security-notice` ke
  pemilik akun setiap password diganti/di-reset, MFA diaktifkan/di-reset, kode cadangan dibuat ulang atau dipakai.
- Audit log: CREATE/UPDATE/DELETE, APPROVE, RESIGN, REHIRE, LOGIN — dengan IP & user agent bila berasal dari request.
- **Audit, monitoring & alarm (hardening Tahap 6, 2026-10-21):**
  - IP & perangkat juga dicatat di ubah role / aktif-nonaktif / reset password / reset MFA, approve / tolak / batalkan /
    koreksi approval. Unduhan file (`/api/files`, `DOWNLOAD`) dan export Excel (`EXPORT`) ikut tercatat.
  - **Audit log permanen:** trigger `AuditLog_immutable` menolak UPDATE/DELETE (migrasi `audit_log_immutable`), plus
    `oa_app` tidak punya hak UPDATE/DELETE/TRUNCATE di tabel itu. Akibatnya User dengan riwayat audit tidak bisa dihapus
    permanen (memang dinonaktifkan). Pengganti hapus catatan gagal: Admin **buka blokir login** di Setting → User
    (`LOGIN_UNLOCK`; gagal sebelum unlock tidak dihitung lagi untuk email itu, batas per IP tetap).
  - **Alarm email ke semua Admin aktif** (`services/security-monitor.ts`, template `security-alert`, dicatat
    `SECURITY_ALERT` sekaligus anti-email ganda): ≥ 5 login gagal ke akun Admin/Approver dalam 15 menit (sekali per
    jendela); setiap perubahan role — di Setting → User **maupun** form Karyawan; akun Admin/Approver baru (Tambah
    karyawan / konversi kandidat, `PRIVILEGED_ACCOUNT_CREATED`); email login diganti lewat form Karyawan
    (`LOGIN_EMAIL_CHANGED`); kunci pemulihan dibuat/diganti; ≥ 50 unduhan/export/buka data pribadi oleh satu user dalam
    1 jam (sekali per jam). Service mengembalikan alarm di dalam transaksi; action mengirimnya SETELAH commit.
  - **SMTP wajib TLS di produksi** (`smtpTransportOptions`): 465 TLS langsung, port lain wajib STARTTLS, minimal TLS 1.2,
    sertifikat valid. Dev Mailpit tanpa TLS (`SMTP_REQUIRE_TLS=true` untuk memaksa).
  - **`GET /api/health`** (tanpa login): `{status, database}` 200 / 503, tanpa detail; dipakai healthcheck Docker app.
  - Salinan backup ke luar server: `scripts/backup-offsite.sh` (cron di host, rsync ke NAS ber-penanda `.oa-offsite` dan/atau
    `rclone` ke cloud; cek backup terbaru lengkap & < 26 jam, cek salinan, retensi `OFFSITE_KEEP_DAYS`, ping monitor
    opsional) — panduan `docs/07-DEPLOYMENT.md` §7. Tujuan (NAS / cloud) menunggu keputusan manajemen.
- **Upload & file (hardening Tahap 7, 2026-10-21):**
  - Setiap upload dicatat di `UploadedFile` (pengunggah, ukuran). File **hanya bisa ditautkan ke data oleh pengunggahnya**
    (`assertFileKeyAvailable(tx, key, actorId)` → `assertUploadedBy`); key tanpa catatan upload ditolak.
  - Kuota per orang: 30 file / jam, 200 MB / 24 jam (`UPLOAD_QUOTA`).
  - PDF berisi JavaScript, Launch, SubmitForm/ImportData, file tersemat, RichMedia, atau XFA ditolak saat upload
    (`pdfActiveContent`, juga memeriksa nama ber-escape `#xx` dan stream FlateDecode / object stream). Link & /OpenAction
    untuk zoom tetap boleh.
  - `/api/files`: CSP ketat (`default-src 'none'`, tanpa skrip/form/frame), `sandbox` untuk gambar lama; PDF tanpa
    `sandbox` supaya penampil PDF Chrome/Edge tetap jalan. Plus `X-Download-Options: noopen`.
  - Job `storage.orphan-purge` (harian 03:00 WIB): file di storage berumur ≥ 24 jam yang tidak dipakai data apa pun
    (termasuk data yang di-soft-delete — file-nya tetap disimpan) dihapus & dicatat audit (`DELETE` entity `File`).
  - ClamAV belum dipasang (opsional, bisa ditambah nanti).
- Content Security Policy bernonce per request (`src/proxy.ts`, `lib/security/csp.ts`); semua halaman dirender
  dinamis (`connection()` di root layout). Mode lewat `CSP_MODE` (produksi: enforce; dev: report-only). Script, font,
  gambar, atau koneksi ke domain luar harus ditambahkan ke CSP lebih dulu. Header tambahan: COOP & CORP same-origin.
- Produksi hanya lewat reverse proxy nginx (`deploy/nginx/`): HTTPS TLS 1.2/1.3, HSTS 1 tahun, header IP ditimpa
  (X-Real-IP), hanya jaringan di `ALLOWED_SUBNETS`, port diikat ke `BIND_IP`, rate limit per IP (umum 10/dtk,
  POST 2/dtk, login 10/mnt, export 6/mnt), upload maks 6 MB. Port aplikasi tidak dibuka ke host. Sertifikat di
  `deploy/certs/` (atau Let's Encrypt lewat `TLS_CERT_PATH`/`TLS_KEY_PATH`), di-reload otomatis tiap 6 jam.
- Data pribadi terenkripsi AES-256-GCM per kolom (hardening Tahap 4, `docs/08-INVENTARIS-DATA.md`): NIK, No KK, NPWP,
  BPJS TK/Kesehatan, No HP, tanggal lahir (disimpan `YYYY-MM-DD`), kontak darurat (Employee); NIK & tanggal lahir
  keluarga; NIK & HP kandidat. Dikunci/dibuka di lapisan service/query
  (`services/personal-data.ts`), jadi logika & tampilan memakai nilai terbuka seperti biasa. Urutan anggota keluarga
  dihitung di aplikasi (`compareFamilyMembers`, sama dengan ORDER BY sebelumnya). Kunci di env:
  `DATA_ENCRYPTION_KEYS` (ring `v1:…`, entri pertama aktif → rotasi tanpa kehilangan data lama) & `DATA_INDEX_KEY`.
  Data lama / rotasi: `npm run data:encrypt` (produksi: otomatis setelah migrasi). Data asli hanya dibuka lewat aplikasi
  atau `data:lihat` / `data:cari-nik` di server (wajib alasan, tercatat `VIEW_PERSONAL_DATA`). Audit log tidak memuat
  data pribadi terbuka.
- Role database minimum: `oa` pemilik (migrasi/seed/Studio, `MIGRATE_DATABASE_URL`), `oa_app` aplikasi & worker (hanya
  SELECT/INSERT/UPDATE/DELETE + pemilik skema `pgboss`, tanpa hak CREATE di database), `oa_backup` hanya baca
  (`deploy/postgres/init-roles.sh`, dev: `npm run db:roles`).
- Produksi (`docker-compose.prod.yml`): database hanya di jaringan internal `db_net` (tanpa internet; proxy tidak
  tersambung), `pg_hba.conf` hanya `samenet` + scram-sha-256, log login/logout & DDL. Tiap service hanya menerima env
  miliknya (worker tanpa `AUTH_SECRET` & kunci data). Container: no-new-privileges, cap_drop ALL, read-only + tmpfs,
  batas memori/CPU/proses, rotasi log, versi image dikunci.
- Backup harian terenkripsi `age` (`scripts/backup.sh`, role `oa_backup`) untuk minimal 2 pemegang kunci (Pak Rudy &
  Pak Leonard, env `RECOVERY_KEY_HOLDERS`); pulihkan dengan `scripts/restore.sh`. Folder `backups/` wajib disalin ke
  luar server (`docs/07-DEPLOYMENT.md`).
- Kunci pemulihan (2026-10-21, `services/recovery-key.ts`, tabel `RecoveryKey`): pemegang kunci membuat **kata sandi
  pemulihan** di Setting → Kunci Pemulihan (hanya untuk mereka; konfirmasi password login; min. 15 karakter, beda dari
  password login) — tanpa perintah teknis. Aplikasi membuat kunci `age` X25519 per pemegang, menguncinya dengan kata
  sandi itu (scrypt), dan menyimpannya sebagai file di `RECOVERY_DIR` (volume `recovery`, bukan database), lalu menulis
  `penerima.txt` (gembok backup) & `kunci-data.age` (titipan `DATA_ENCRYPTION_KEYS`/`DATA_INDEX_KEY`). Service `migrate`
  memperbarui titipan di setiap deploy (`recovery:refresh`). Setiap backup ikut menyalin folder itu (`kunci_*.tar`);
  `restore.sh` meminta pemegang kunci yang hadir mengetik kata sandinya. Buat/ganti kunci → audit + alarm email ke semua
  Admin; uji kata sandi (5 salah / 15 menit → ditahan) dan pengingat dashboard bila belum dibuat / > 90 hari belum diuji.
- Dev: data karyawan asli dilarang; data contoh `npm run dev:data-palsu`; `npm run lint` menolak `$queryRawUnsafe` /
  `$executeRawUnsafe`; terminal dev tidak mencetak argumen Server Action (`logging.serverFunctions: false`).
