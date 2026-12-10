import { describe, expect, it } from "vitest";
import { dueBucket, EMPTY_INVOICE_FILTER, filterInvoiceUnits } from "@/lib/sales-invoice-filter";

const today = "2026-12-10";
const unit = (id: string, values: Record<string, unknown> = {}) => ({
  id,
  ownerId: "felix",
  customerId: "abc",
  typeFilter: "Hardware",
  typeLabel: "Hardware · Server",
  itemName: "Server rack 2U",
  number: "OPP/2026/12/0001",
  title: "PT ABC - Server",
  salesOrderNo: null as string | null,
  dueDate: null as string | null,
  ...values,
});
const units = [
  unit("a", { dueDate: "2026-12-10", salesOrderNo: "SO-77" }),
  unit("b", { ownerId: "sinta", typeFilter: "Services · Internal", dueDate: "2026-12-31" }),
  unit("c", { customerId: "xyz", title: "PT XYZ - Lisensi", typeFilter: "Non Hardware · Subscription", dueDate: "2027-01-01" }),
  unit("d"),
];
const ids = (filter: Partial<typeof EMPTY_INVOICE_FILTER>) => filterInvoiceUnits(units, { ...EMPTY_INVOICE_FILTER, ...filter }, today).map((u) => u.id);

describe("filter Pending Invoice (2026-12-10)", () => {
  it("jatuh tempo: hari ini = sudah jatuh tempo, sisa bulan ini, setelah bulan ini, tanpa tanggal", () => {
    expect(["2026-12-01", "2026-12-10", "2026-12-11", "2027-12-11", null].map((date) => dueBucket(date, today))).toEqual(["DUE", "DUE", "THIS_MONTH", "LATER", "NONE"]);
  });

  it("kosong = semua; pilihan sekelompok = ATAU; antar kelompok = DAN", () => {
    expect(ids({})).toEqual(["a", "b", "c", "d"]);
    expect(ids({ due: ["DUE", "LATER"] })).toEqual(["a", "c"]);
    expect(ids({ sales: ["felix"], types: ["Hardware"] })).toEqual(["a", "d"]);
    expect(ids({ sales: ["felix"], types: ["Hardware"], so: ["EMPTY"] })).toEqual(["d"]);
    expect(ids({ customers: ["xyz"], sales: ["sinta"] })).toEqual([]);
  });

  it("pencarian: nama opportunity, nomor, No SO, atau barang (huruf besar/kecil bebas)", () => {
    expect(ids({ search: "so-77" })).toEqual(["a"]);
    expect(ids({ search: "pt xyz" })).toEqual(["c"]);
    expect(ids({ search: "server", so: ["FILLED"] })).toEqual(["a"]);
  });
});
