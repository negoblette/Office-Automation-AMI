import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import {
  buildReimburseTemplate,
  type ImportOptions,
  ImportFileError,
  parseImportAmount,
  parseImportDate,
  parseReimburseWorkbook,
} from "@/lib/services/reimburse-import";
import { NEW_ACQUISITION } from "@/lib/validators/reimbursement";

const options: ImportOptions = {
  types: [
    { value: "t-ent", label: "Entertainment", code: "ENTERTAINMENT" },
    { value: "t-trans", label: "Transport", code: "TRANSPORT" },
  ],
  customers: [
    { value: "c-maju", label: "PT Maju Selaras" },
    { value: "c-lain", label: "PT Lain Sekali" },
  ],
  projects: [
    { value: "p-core", label: "PRJ-01 - Core Network", customerId: "c-maju" },
    { value: "p-wifi", label: "PRJ-02 - WiFi Kantor", customerId: "c-lain" },
  ],
};
const TODAY = "2026-12-08";

type Row = (string | number | Date | null)[];
/** Template asli → isi sheet "Reimburse" mulai baris 2 → buffer, seperti yang dilakukan user di Excel. */
async function fill(rows: Row[], mutate?: (sheet: ExcelJS.Worksheet) => void) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(await buildReimburseTemplate(options)) as unknown as ExcelJS.Buffer);
  const sheet = workbook.getWorksheet("Reimburse")!;
  rows.forEach((values, index) => {
    sheet.getRow(index + 2).values = values;
  });
  mutate?.(sheet);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}
const parse = async (rows: Row[], mutate?: (sheet: ExcelJS.Worksheet) => void) => parseReimburseWorkbook(await fill(rows, mutate), options, TODAY);
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

describe("impor reimburse dari Excel (2026-12-08)", () => {
  it("template: judul kolom, dropdown dari master, sheet daftar tersembunyi", async () => {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await buildReimburseTemplate(options)) as unknown as ExcelJS.Buffer);
    const sheet = workbook.getWorksheet("Reimburse")!;
    expect((sheet.getRow(1).values as string[]).slice(1)).toEqual([
      "Tanggal",
      "Perusahaan",
      "Project",
      "Tipe",
      "Pembayaran",
      "Nominal",
      "Lokasi",
      "Nama – Jabatan",
      "Aktivitas",
      "Ada Kwitansi",
    ]);
    expect(sheet.getCell("B2").dataValidation).toMatchObject({ type: "list", formulae: ["Daftar!$A$2:$A$3"] });
    expect(sheet.getCell("D2").dataValidation).toMatchObject({ type: "list", errorStyle: "stop" });
    const lists = workbook.getWorksheet("Daftar")!;
    expect(lists.state).toBe("veryHidden");
    expect([lists.getCell("B2").value, lists.getCell("B3").value]).toEqual(["Prospek Baru", "PRJ-01 - Core Network"]);
  });

  it("baris dengan tanggal + perusahaan + project sama digabung jadi satu kunjungan; nama dicocokkan longgar", async () => {
    const result = await parse([
      [day("2026-12-01"), "PT Maju Selaras", "PRJ-01 - Core Network", "Entertainment", "Pribadi", 350000, "Jakarta", "Budi – Manager IT", "Makan siang", "Ya"],
      [day("2026-12-02"), "  pt  maju   selaras ", "PRJ-01", "transport", "Perusahaan", "Rp 1.250.000", "Bekasi", "", "Tol", ""],
      [day("2026-12-01"), "PT MAJU SELARAS", "core network", "ENTERTAINMENT", "pribadi", 50000, "Jakarta", "Sari - Staff", "Kopi", "tidak"],
      ["03/12/2026", "PT Lain Sekali", "Prospek Baru", "Transport", "Pribadi", 20000, "Bogor", "", "Parkir", "Tidak"],
    ]);
    expect(result.issues).toEqual([]);
    expect(result.lineCount).toBe(4);
    expect(result.visits.map((v) => [v.date, v.customerId, v.project, v.lines.length])).toEqual([
      ["2026-12-01", "c-maju", "p-core", 2],
      ["2026-12-02", "c-maju", "p-core", 1],
      ["2026-12-03", "c-lain", NEW_ACQUISITION, 1],
    ]);
    expect(result.visits[0].lines[0]).toEqual({
      activity: "Makan siang",
      participants: "Budi – Manager IT",
      location: "Jakarta",
      typeId: "t-ent",
      hasReceipt: true,
      paymentMethod: "PERSONAL",
      amount: 350000,
    });
    expect(result.visits[1].lines[0]).toMatchObject({ typeId: "t-trans", paymentMethod: "CORPORATE", amount: 1_250_000, hasReceipt: false });
  });

  it("yang tidak cocok dikosongkan & dilaporkan per baris Excel; baris kosong dilewati", async () => {
    const result = await parse([
      [day("2026-12-01"), "PT Belum Ada", "PRJ-01", "Entertainment", "Pribadi", 10000, "Jakarta", "A – B", "Rapat", "Ya"],
      [],
      [day("2026-12-01"), "PT Maju Selaras", "PRJ-02 - WiFi Kantor", "Bensin", "Transfer", 10.5, "Jakarta", "", "Isi bensin", "mungkin"],
      ["31/02/2026", "PT Maju Selaras", "", "Transport", "", "", "Jakarta", "", "Tol", ""],
      [day("2026-12-20"), "", "", "", "Pribadi", 1000, "Jakarta", "", "Tol", ""],
    ]);
    expect(result.lineCount).toBe(4);
    expect(result.issues).toEqual([
      { row: 2, messages: ['perusahaan "PT Belum Ada" tidak ada di master — pilih di form', 'project "PRJ-01" dipilih ulang setelah perusahaan dipilih'] },
      {
        row: 4,
        messages: [
          'project "PRJ-02 - WiFi Kantor" bukan milik PT Maju Selaras — pilih di form',
          'tipe "Bensin" tidak tersedia untuk divisi Anda',
          'pembayaran "Transfer" tidak dikenali (Pribadi / Perusahaan) — diisi Pribadi',
          'nominal "10.5" harus bilangan bulat lebih dari 0',
          'kwitansi "mungkin" tidak dikenali (Ya / Tidak) — diisi Tidak',
        ],
      },
      { row: 5, messages: ['tanggal "31/02/2026" tidak dikenali (pakai dd/mm/yyyy)', "pembayaran kosong — diisi Pribadi, periksa lagi", "nominal kosong"] },
      { row: 6, messages: ["tanggal 20 Desember 2026 belum terjadi", "perusahaan kosong", "tipe kosong"] },
    ]);
    // Baris tetap masuk ke form dengan isian yang dikenali.
    expect(result.visits[0]).toMatchObject({ customerId: "", project: "", lines: [{ typeId: "t-ent", amount: 10000 }] });
    expect(result.visits[1]).toMatchObject({ customerId: "c-maju", project: "", lines: [{ typeId: "", paymentMethod: "PERSONAL", amount: null, hasReceipt: false }] });
  });

  it("kolom boleh digeser; hasil rumus dibaca", async () => {
    const result = await parse([], (sheet) => {
      sheet.spliceColumns(1, 0, ["Catatan pribadi"]); // kolom tambahan di depan
      sheet.getRow(2).values = ["abaikan", day("2026-12-01"), "PT Maju Selaras", "", "Transport", "Pribadi", { formula: "1000*3", result: 3000 }, "Jakarta", "", "Tol", "Tidak"];
    });
    expect(result.issues).toEqual([]);
    expect(result.visits).toEqual([{ date: "2026-12-01", customerId: "c-maju", project: "", lines: [expect.objectContaining({ amount: 3000, typeId: "t-trans" })] }]);
  });

  it("file bukan template / bukan xlsx / kosong / terlalu banyak baris ditolak utuh", async () => {
    await expect(parseReimburseWorkbook(new TextEncoder().encode("Tanggal,Perusahaan\n"), options, TODAY)).rejects.toThrow("File harus berformat Excel .xlsx");
    await expect(parseReimburseWorkbook(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0, 0]), options, TODAY)).rejects.toThrow("File Excel tidak bisa dibaca");

    const other = new ExcelJS.Workbook();
    other.addWorksheet("Reimburse").addRow(["Tanggal", "Customer", "Nominal"]);
    await expect(parseReimburseWorkbook(new Uint8Array(await other.xlsx.writeBuffer()), options, TODAY)).rejects.toThrow(
      "kolom Perusahaan, Tipe, Pembayaran, Lokasi, Aktivitas tidak ditemukan",
    );
    await expect(parse([])).rejects.toThrow(ImportFileError);
    const many: Row[] = Array.from({ length: 51 }, () => [day("2026-12-01"), "PT Maju Selaras", "", "Transport", "Pribadi", 1000, "Jakarta", "", "Tol", ""]);
    await expect(parse(many)).rejects.toThrow("Maksimal 50 transaksi");
  });

  it("format tanggal & nominal", () => {
    expect(parseImportDate(day("2026-12-05"))).toBe("2026-12-05");
    expect(parseImportDate(46361)).toBe("2026-12-05"); // nomor seri Excel
    expect(parseImportDate("5/12/2026")).toBe("2026-12-05");
    expect(parseImportDate("05-12-2026")).toBe("2026-12-05");
    expect(parseImportDate("2026-12-05")).toBe("2026-12-05");
    expect(parseImportDate("12/31/2026")).toBeNull();
    expect(parseImportDate("besok")).toBeNull();
    expect(parseImportAmount(150000)).toBe(150000);
    expect(parseImportAmount("Rp 1.250.000")).toBe(1_250_000);
    expect(parseImportAmount("1,250,000")).toBe(1_250_000);
    expect(parseImportAmount(0)).toBeNull();
    expect(parseImportAmount(-5)).toBeNull();
    expect(parseImportAmount("seratus")).toBeNull();
  });
});
