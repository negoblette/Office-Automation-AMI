// Impor reimburse dari Excel (2026-12-08, permintaan user): karyawan mengunduh template (.xlsx, dropdown dari master), mengisi
// satu baris per transaksi, lalu mengunggahnya di form reimburse. File hanya dibaca di memori (tidak disimpan); hasilnya
// mengisi FORM — tidak langsung disimpan/diajukan, jadi semua aturan form & service tetap berlaku saat Simpan/Ajukan.
// Baris dengan tanggal + perusahaan + project yang sama digabung jadi satu kunjungan. Nama perusahaan/project/tipe dicocokkan
// ke master (tanpa membedakan huruf besar/kecil & spasi); yang tidak cocok dibiarkan kosong + dilaporkan per baris Excel.
// Perusahaan TIDAK dibuat otomatis (aturan reimburse: wajib dari master).
import ExcelJS from "exceljs";
import type { PaymentMethod } from "@/generated/prisma/enums";
import { formatDate, toJakartaIsoDate } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/labels";
import { NEW_ACQUISITION } from "@/lib/validators/reimbursement";

/** Bagian dari `ReimbursementFormOptions` yang dipakai impor & template (sengaja struktural, supaya bisa dites tanpa DB). */
export type ImportOptions = {
  types: { value: string; label: string; code: string }[];
  customers: { value: string; label: string }[];
  projects: { value: string; label: string; customerId: string }[];
};

export type ImportedLine = {
  activity: string;
  participants: string;
  location: string;
  typeId: string;
  hasReceipt: boolean;
  paymentMethod: PaymentMethod;
  amount: number | null;
};
export type ImportedVisit = { date: string; customerId: string; project: string; lines: ImportedLine[] };
export type ImportIssue = { row: number; messages: string[] };
export type ImportResult = { visits: ImportedVisit[]; issues: ImportIssue[]; lineCount: number };

/** Batas unggahan: file kecil (template ±20 KB) & maksimal baris per pengajuan, sama dengan form. */
export const IMPORT_MAX_BYTES = 1024 * 1024;
export const IMPORT_MAX_LINES = 50;
/** Baris template yang diberi dropdown. */
const TEMPLATE_ROWS = 200;
const SHEET_NAME = "Reimburse";
const NEW_ACQUISITION_LABEL = "Prospek Baru";
const RECEIPT_YES = "Ya";
const RECEIPT_NO = "Tidak";

/** Kolom template — `key` dipakai parser, `header` dicocokkan tanpa membedakan huruf besar/kecil. */
const COLUMNS = [
  { key: "date", header: "Tanggal", width: 13, required: true, note: "Tanggal transaksi, format dd/mm/yyyy (mis. 05/12/2026)." },
  { key: "customer", header: "Perusahaan", width: 32, required: true, note: "Pilih dari daftar (master Perusahaan)." },
  { key: "project", header: "Project", width: 34, required: false, note: `Pilih dari daftar, "${NEW_ACQUISITION_LABEL}", atau kosongkan bila tanpa project.` },
  { key: "type", header: "Tipe", width: 16, required: true, note: "Pilih dari daftar." },
  { key: "payment", header: "Pembayaran", width: 13, required: true, note: "Pribadi atau Perusahaan." },
  { key: "amount", header: "Nominal", width: 15, required: true, note: "Angka saja tanpa titik/Rp (mis. 150000)." },
  { key: "location", header: "Lokasi", width: 20, required: true, note: "Mis. Jakarta Selatan." },
  { key: "participants", header: "Nama – Jabatan", width: 32, required: false, note: "Wajib kecuali tipe Transport. Beberapa orang dipisah baris baru (Alt+Enter)." },
  { key: "activity", header: "Aktivitas", width: 36, required: true, note: "Mis. Meeting kebutuhan jaringan." },
  { key: "receipt", header: "Ada Kwitansi", width: 13, required: false, note: `${RECEIPT_YES} / ${RECEIPT_NO} (kosong = ${RECEIPT_NO}).` },
] as const;
type ColumnKey = (typeof COLUMNS)[number]["key"];

/** Teks untuk pencocokan: huruf kecil, spasi tunggal, tanda pisah seragam. */
export function normalizeName(value: string): string {
  return value.normalize("NFKC").replace(/[–—]/g, "-").replace(/\s+/g, " ").trim().toLowerCase();
}

// ---------------------------------------------------------------------------------------------------------------------
// Template
// ---------------------------------------------------------------------------------------------------------------------

/** Workbook template: sheet "Reimburse" (isian, dropdown), "Petunjuk", dan "Daftar" tersembunyi (isi dropdown). */
export async function buildReimburseTemplate(options: ImportOptions): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Office Automation — PT Artha Mitra Interdata";

  const sheet = workbook.addWorksheet(SHEET_NAME, { views: [{ state: "frozen", ySplit: 1 }] });
  const guide = workbook.addWorksheet("Petunjuk");
  const lists = workbook.addWorksheet("Daftar", { state: "veryHidden" });

  sheet.columns = COLUMNS.map((column) => ({ header: column.header, key: column.key, width: column.width }));
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F3A5F" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;
  COLUMNS.forEach((column, index) => {
    header.getCell(index + 1).note = column.note;
  });

  // Isi dropdown di sheet tersembunyi (rumus daftar Excel dibatasi 255 karakter, jadi pakai rentang sel).
  const listColumns: { key: ColumnKey; values: string[]; strict: boolean }[] = [
    { key: "customer", values: options.customers.map((c) => c.label), strict: false },
    { key: "project", values: [NEW_ACQUISITION_LABEL, ...uniqueLabels(options.projects.map((p) => p.label))], strict: false },
    { key: "type", values: options.types.map((t) => t.label), strict: true },
    { key: "payment", values: Object.values(PAYMENT_METHOD_LABEL), strict: true },
    { key: "receipt", values: [RECEIPT_YES, RECEIPT_NO], strict: true },
  ];
  listColumns.forEach((list, listIndex) => {
    const letter = String.fromCharCode(65 + listIndex);
    lists.getCell(`${letter}1`).value = list.key;
    list.values.forEach((value, index) => {
      lists.getCell(`${letter}${index + 2}`).value = value;
    });
    if (!list.values.length) return;
    const columnIndex = COLUMNS.findIndex((column) => column.key === list.key) + 1;
    const validation: ExcelJS.DataValidation = {
      type: "list",
      allowBlank: true,
      formulae: [`Daftar!$${letter}$2:$${letter}$${list.values.length + 1}`],
      showErrorMessage: true,
      // Perusahaan & project: peringatan saja (master bisa bertambah setelah template diunduh); lainnya wajib dari daftar.
      errorStyle: list.strict ? "stop" : "warning",
      errorTitle: "Tidak ada di daftar",
      error: list.strict ? "Pilih salah satu dari daftar." : "Nama ini tidak ada di master. Baris ini perlu dipilih ulang di form setelah diunggah.",
    };
    for (let row = 2; row <= TEMPLATE_ROWS + 1; row++) sheet.getCell(row, columnIndex).dataValidation = validation;
  });

  const dateColumn = sheet.getColumn("date");
  dateColumn.numFmt = "dd/mm/yyyy";
  sheet.getColumn("amount").numFmt = "#,##0";
  sheet.getColumn("participants").alignment = { wrapText: true, vertical: "top" };
  for (let row = 2; row <= TEMPLATE_ROWS + 1; row++) {
    sheet.getCell(row, COLUMNS.findIndex((column) => column.key === "date") + 1).dataValidation = {
      type: "date",
      operator: "lessThanOrEqual",
      allowBlank: true,
      formulae: [new Date(`${toJakartaIsoDate()}T00:00:00Z`)],
      showErrorMessage: true,
      errorStyle: "warning",
      errorTitle: "Tanggal",
      error: "Isi tanggal transaksi (dd/mm/yyyy), tidak boleh di masa depan.",
    };
  }

  guide.columns = [{ width: 22 }, { width: 90 }];
  guide.addRow(["Template Reimburse"]).font = { bold: true, size: 14 };
  guide.addRow([`Diunduh ${formatDate(`${toJakartaIsoDate()}T00:00:00Z`)}. Daftar perusahaan, project, dan tipe mengikuti master saat diunduh.`]);
  guide.addRow([]);
  guide.addRow(["Cara pakai"]).font = { bold: true };
  [
    `1. Isi sheet "${SHEET_NAME}": satu baris per transaksi (maksimal ${IMPORT_MAX_LINES} baris).`,
    "2. Baris dengan tanggal, perusahaan, dan project yang sama otomatis digabung jadi satu kunjungan.",
    "3. Di aplikasi: Reimburse → Pengajuan Baru → Unggah Excel. Isian masuk ke form — periksa dulu, lalu Simpan Draft atau Ajukan.",
    "4. Baris yang tidak cocok dengan master (mis. perusahaan belum ada) ditandai; pilih ulang di form.",
  ].forEach((text) => guide.addRow(["", text]));
  guide.addRow([]);
  guide.addRow(["Kolom"]).font = { bold: true };
  for (const column of COLUMNS) guide.addRow([`${column.header}${column.required ? " *" : ""}`, column.note]);
  guide.addRow(["", "* wajib diisi"]);
  guide.addRow([]);
  guide.addRow(["Contoh"]).font = { bold: true };
  const example = guide.addRow(["", "05/12/2026 · PT Contoh Jaya · Prospek Baru · Entertainment · Pribadi · 350000 · Jakarta · Budi – Manager IT · Makan siang presentasi · Ya"]);
  example.font = { italic: true, color: { argb: "FF666666" } };
  guide.getColumn(2).alignment = { wrapText: true, vertical: "top" };

  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

function uniqueLabels(labels: string[]) {
  return [...new Set(labels)];
}

// ---------------------------------------------------------------------------------------------------------------------
// Impor
// ---------------------------------------------------------------------------------------------------------------------

/** Kesalahan yang membatalkan seluruh impor (file bukan template, terlalu banyak baris, dsb.). */
export class ImportFileError extends Error {}

/** Isi sel sebagai teks: hasil rumus, rich text, hyperlink, tanggal (ISO), angka. */
function cellText(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "object") {
    if ("result" in value) return cellText((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ("richText" in value) return value.richText.map((part) => part.text).join("");
    if ("text" in value) return String(value.text);
    if ("error" in value) return "";
    return "";
  }
  return String(value).trim();
}

function cellRaw(value: ExcelJS.CellValue): ExcelJS.CellValue {
  if (value && typeof value === "object" && !(value instanceof Date) && "result" in value) return (value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue;
  return value;
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Tanggal: sel tanggal Excel, nomor seri Excel, "dd/mm/yyyy" / "dd-mm-yyyy", atau "yyyy-mm-dd". */
export function parseImportDate(value: ExcelJS.CellValue): string | null {
  const raw = cellRaw(value);
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : raw.toISOString().slice(0, 10);
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw < 1) return null;
    return new Date(Math.round((raw - 25569) * 86_400_000)).toISOString().slice(0, 10);
  }
  const text = cellText(raw);
  let year: number, month: number, day: number;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (dmy) [day, month, year] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (ymd) [year, month, day] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Nominal: angka, atau teks "Rp 1.250.000" / "1,250,000". Harus bilangan bulat > 0. */
export function parseImportAmount(value: ExcelJS.CellValue): number | null {
  const raw = cellRaw(value);
  if (typeof raw === "number") return Number.isInteger(raw) && raw > 0 ? raw : null;
  const text = cellText(raw).replace(/^rp\.?\s*/i, "").replace(/[.,\s]/g, "");
  if (!/^\d+$/.test(text)) return null;
  const amount = Number(text);
  return Number.isSafeInteger(amount) && amount > 0 ? amount : null;
}

function parsePayment(text: string): PaymentMethod | null {
  const value = normalizeName(text);
  if (["pribadi", "personal"].includes(value)) return "PERSONAL";
  if (["perusahaan", "corporate", "kantor"].includes(value)) return "CORPORATE";
  return null;
}

function parseReceipt(text: string): boolean | null {
  const value = normalizeName(text);
  if (["", "tidak", "t", "no", "n", "false", "0", "tidak ada"].includes(value)) return false;
  if (["ya", "y", "yes", "true", "1", "ada"].includes(value)) return true;
  return null;
}

/**
 * Baca workbook unggahan → kunjungan untuk form + daftar masalah per baris Excel. `today` (ISO, WIB) untuk menolak tanggal
 * di masa depan. Melempar `ImportFileError` bila file bukan template / terlalu banyak baris.
 */
export async function parseReimburseWorkbook(data: Uint8Array, options: ImportOptions, today: string): Promise<ImportResult> {
  // .xlsx = arsip ZIP ("PK\x03\x04"); .xls lama, CSV, atau file lain ditolak sebelum dibaca.
  if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b || data[2] !== 0x03 || data[3] !== 0x04) {
    throw new ImportFileError("File harus berformat Excel .xlsx (unduh template dari tombol Unduh Template).");
  }
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(data) as unknown as ExcelJS.Buffer);
  } catch {
    throw new ImportFileError("File Excel tidak bisa dibaca. Pastikan file .xlsx dari template, bukan file yang rusak.");
  }
  const sheet = workbook.getWorksheet(SHEET_NAME) ?? workbook.worksheets.find((ws) => ws.state === "visible");
  if (!sheet) throw new ImportFileError(`Sheet "${SHEET_NAME}" tidak ditemukan.`);
  // Pengaman file besar (mis. ribuan baris terisi) sebelum diproses per baris.
  if (sheet.actualRowCount > 1000) throw new ImportFileError(`Terlalu banyak baris. Maksimal ${IMPORT_MAX_LINES} transaksi per pengajuan.`);

  // Posisi kolom dari judul baris 1 (urutan kolom boleh digeser).
  const columnOf = new Map<ColumnKey, number>();
  sheet.getRow(1).eachCell((cell, columnNumber) => {
    const title = normalizeName(cellText(cell.value));
    const column = COLUMNS.find((c) => normalizeName(c.header) === title);
    if (column && !columnOf.has(column.key)) columnOf.set(column.key, columnNumber);
  });
  const missing = COLUMNS.filter((column) => column.required && !columnOf.has(column.key)).map((column) => column.header);
  if (missing.length) throw new ImportFileError(`Format tidak sesuai template: kolom ${missing.join(", ")} tidak ditemukan di baris judul.`);

  const customersByName = new Map(options.customers.map((c) => [normalizeName(c.label), c.value]));
  const typesByName = new Map(options.types.flatMap((t) => [[normalizeName(t.label), t.value], [normalizeName(t.code), t.value]] as const));
  const customerName = new Map(options.customers.map((c) => [c.value, c.label]));

  const visits: ImportedVisit[] = [];
  const visitByKey = new Map<string, ImportedVisit>();
  const issues: ImportIssue[] = [];
  let lineCount = 0;

  const rows: ExcelJS.Row[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber > 1) rows.push(row);
  });
  for (const row of rows) {
    const rowNumber = row.number;
    const value = (key: ColumnKey) => {
      const column = columnOf.get(key);
      return column ? row.getCell(column).value : null;
    };
    const text = (key: ColumnKey) => cellText(value(key));
    if (COLUMNS.every((column) => text(column.key) === "")) continue; // baris kosong

    lineCount++;
    if (lineCount > IMPORT_MAX_LINES) throw new ImportFileError(`Terlalu banyak baris. Maksimal ${IMPORT_MAX_LINES} transaksi per pengajuan.`);
    const messages: string[] = [];

    const date = parseImportDate(value("date"));
    if (!text("date")) messages.push("tanggal kosong");
    else if (!date) messages.push(`tanggal "${text("date")}" tidak dikenali (pakai dd/mm/yyyy)`);
    else if (date > today) messages.push(`tanggal ${formatDate(`${date}T00:00:00Z`)} belum terjadi`);

    const companyText = text("customer");
    const customerId = companyText ? (customersByName.get(normalizeName(companyText)) ?? "") : "";
    if (!companyText) messages.push("perusahaan kosong");
    else if (!customerId) messages.push(`perusahaan "${companyText}" tidak ada di master — pilih di form`);

    const projectText = text("project");
    let project = "";
    if (projectText) {
      const wanted = normalizeName(projectText);
      if (wanted === normalizeName(NEW_ACQUISITION_LABEL) || wanted === "new acquisition") project = NEW_ACQUISITION;
      else if (wanted === "tanpa project") project = "";
      else if (customerId) {
        const owned = options.projects.filter((p) => p.customerId === customerId);
        const match =
          owned.find((p) => normalizeName(p.label) === wanted) ??
          owned.find((p) => normalizeName(p.label).startsWith(`${wanted} - `)) ?? // hanya ID project
          owned.find((p) => normalizeName(p.label).endsWith(` - ${wanted}`)); // hanya nama project
        if (match) project = match.value;
        else if (options.projects.some((p) => normalizeName(p.label) === wanted)) {
          messages.push(`project "${projectText}" bukan milik ${customerName.get(customerId)} — pilih di form`);
        } else messages.push(`project "${projectText}" tidak ada / tidak aktif — pilih di form`);
      } else if (companyText) messages.push(`project "${projectText}" dipilih ulang setelah perusahaan dipilih`);
    }

    const typeText = text("type");
    const typeId = typeText ? (typesByName.get(normalizeName(typeText)) ?? "") : "";
    if (!typeText) messages.push("tipe kosong");
    else if (!typeId) messages.push(`tipe "${typeText}" tidak tersedia untuk divisi Anda`);

    const paymentText = text("payment");
    const payment = parsePayment(paymentText);
    if (!paymentText) messages.push("pembayaran kosong — diisi Pribadi, periksa lagi");
    else if (!payment) messages.push(`pembayaran "${paymentText}" tidak dikenali (Pribadi / Perusahaan) — diisi Pribadi`);

    const amount = parseImportAmount(value("amount"));
    if (!text("amount")) messages.push("nominal kosong");
    else if (amount === null) messages.push(`nominal "${text("amount")}" harus bilangan bulat lebih dari 0`);

    const receipt = parseReceipt(text("receipt"));
    if (receipt === null) messages.push(`kwitansi "${text("receipt")}" tidak dikenali (Ya / Tidak) — diisi Tidak`);

    const line: ImportedLine = {
      activity: text("activity").slice(0, 300),
      participants: text("participants").replace(/\r\n?/g, "\n").slice(0, 500),
      location: text("location").slice(0, 150),
      typeId,
      hasReceipt: receipt ?? false,
      paymentMethod: payment ?? "PERSONAL",
      amount,
    };
    const visitDate = date ?? "";
    // Perusahaan yang tidak cocok tetap dipisah per nama supaya baris dari perusahaan berbeda tidak tercampur.
    const key = [visitDate, customerId || `?${normalizeName(companyText)}`, project].join("|");
    let visit = visitByKey.get(key);
    if (!visit) {
      visit = { date: visitDate, customerId, project, lines: [] };
      visitByKey.set(key, visit);
      visits.push(visit);
    }
    visit.lines.push(line);
    if (messages.length) issues.push({ row: rowNumber, messages });
  }

  if (lineCount === 0) throw new ImportFileError(`Tidak ada baris yang diisi di sheet "${sheet.name}".`);
  return { visits, issues, lineCount };
}
