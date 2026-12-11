import { describe, expect, it } from "vitest";
import type { SalesItemGroup } from "@/lib/sales";
import { EMPTY_INVOICE_FILTER, filterInvoiceUnits, groupInvoiceUnits } from "@/lib/sales-invoice-filter";

const base = {
  ownerId: "felix",
  typeGroup: "HARDWARE" as SalesItemGroup,
  typeLabel: "Hardware · Server",
  itemName: "Server rack 2U",
  number: "OPP/2026/12/0001",
  title: "PT ABC - Server",
  salesOrderNo: null as string | null,
  dueDate: null as string | null,
  invoicedAt: null as string | null,
};
const unit = (id: string, values: Partial<typeof base> = {}) => ({ id, ...base, ...values });
const units = [
  unit("a", { dueDate: "2026-12-10", salesOrderNo: "SO-77" }),
  unit("b", { ownerId: "sinta", typeGroup: "SERVICE", dueDate: "2026-12-31" }),
  unit("c", { title: "PT XYZ - Lisensi", typeGroup: "NON_HARDWARE", dueDate: "2027-01-01" }),
  unit("d"),
  unit("e", { dueDate: "2027-03-01", invoicedAt: "2026-12-09" }),
];
const ids = (filter: Partial<typeof EMPTY_INVOICE_FILTER>) => filterInvoiceUnits(units, { ...EMPTY_INVOICE_FILTER, ...filter }).map((u) => u.id);

describe("filter Pending Invoice (2026-12-10)", () => {
  it("kosong = semua; pilihan sekelompok = ATAU; antar kelompok = DAN", () => {
    expect(ids({})).toEqual(["a", "b", "c", "d", "e"]);
    expect(ids({ types: ["NON_HARDWARE", "SERVICE"] })).toEqual(["b", "c"]);
    expect(ids({ sales: ["felix"], types: ["HARDWARE"] })).toEqual(["a", "d", "e"]);
    expect(ids({ sales: ["sinta"], types: ["HARDWARE"] })).toEqual([]);
  });

  it("tahun: belum di-invoice = tahun jatuh tempo, sudah di-invoice = tahun invoice", () => {
    expect(ids({ years: ["2026"] })).toEqual(["a", "b", "e"]);
    expect(ids({ years: ["2027"] })).toEqual(["c"]);
    expect(ids({ years: ["2026", "2027"] })).toEqual(["a", "b", "c", "e"]);
  });

  it("pencarian: nama opportunity, nomor, No SO, atau barang (huruf besar/kecil bebas)", () => {
    expect(ids({ search: "so-77" })).toEqual(["a"]);
    expect(ids({ search: "pt xyz" })).toEqual(["c"]);
    expect(ids({ search: "server", sales: ["sinta"] })).toEqual(["b"]);
  });
});

describe("kelompok per project di Pending Invoice (2026-12-11)", () => {
  it("satu kelompok per opportunity, urut menurut tagihan pertamanya, dengan subtotal", () => {
    const rows = [
      { id: "1", opportunityId: "enseval", amount: 8 },
      { id: "2", opportunityId: "danamon", amount: 75 },
      { id: "3", opportunityId: "enseval", amount: 20 },
      { id: "4", opportunityId: "ikpp", amount: 30 },
      { id: "5", opportunityId: "danamon", amount: 5 },
    ];
    expect(groupInvoiceUnits(rows).map((g) => [g.opportunityId, g.units.map((u) => u.id), g.total])).toEqual([
      ["enseval", ["1", "3"], 28],
      ["danamon", ["2", "5"], 80],
      ["ikpp", ["4"], 30],
    ]);
    expect(groupInvoiceUnits([])).toEqual([]);
  });
});
