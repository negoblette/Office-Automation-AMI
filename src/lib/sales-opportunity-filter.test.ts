import { describe, expect, it } from "vitest";
import { closingQuarter, EMPTY_OPPORTUNITY_FILTER, filterOpportunities } from "@/lib/sales-opportunity-filter";

const rows = [
  { id: "a", status: "PENDING" as const, expectedCloseDate: "2027-03-01", closedDate: null, ownerId: "darwin", salesProcess: "RENEWAL" as const },
  { id: "b", status: "PENDING" as const, expectedCloseDate: "2027-06-09", closedDate: null, ownerId: "felix", salesProcess: "NEW_CUSTOMER" as const },
  // Win: perkiraan 2027, tetapi closing Desember 2026 → dihitung 2026 Q4.
  { id: "c", status: "WON" as const, expectedCloseDate: "2027-01-15", closedDate: "2026-12-10", ownerId: "darwin", salesProcess: null },
  { id: "d", status: "LOST" as const, expectedCloseDate: "2026-10-01", closedDate: "2026-09-30", ownerId: "felix", salesProcess: "RENEWAL" as const },
];
const ids = (filter: Partial<typeof EMPTY_OPPORTUNITY_FILTER>) => filterOpportunities(rows, { ...EMPTY_OPPORTUNITY_FILTER, ...filter }).map((row) => row.id);

describe("filter daftar Opportunity (2026-12-10)", () => {
  it("kuartal dari tanggal closing, batas bulan benar", () => {
    const quarter = (date: string) => closingQuarter({ closedDate: null, expectedCloseDate: date });
    expect(["2026-01-01", "2026-03-31", "2026-04-01", "2026-06-30", "2026-07-01", "2026-09-30", "2026-10-01", "2026-12-31"].map(quarter)).toEqual(["1", "1", "2", "2", "3", "3", "4", "4"]);
  });

  it("tahun & kuartal memakai tanggal closing; Pending memakai perkiraan", () => {
    expect(ids({})).toEqual(["a", "b", "c", "d"]);
    expect(ids({ years: ["2026"] })).toEqual(["c", "d"]);
    expect(ids({ years: ["2027"], quarters: ["1"] })).toEqual(["a"]);
    expect(ids({ quarters: ["2", "4"] })).toEqual(["b", "c"]);
  });

  it("sales, sales process, dan status: sekelompok = ATAU, antar kelompok = DAN", () => {
    expect(ids({ statuses: ["WON", "LOST"] })).toEqual(["c", "d"]);
    expect(ids({ processes: ["RENEWAL"], sales: ["felix"] })).toEqual(["d"]);
    // "c" belum punya sales process → tidak ikut bila sales process dipilih.
    expect(ids({ processes: ["NEW_CUSTOMER", "NEW_SOLUTION", "EXPANSION", "RENEWAL"] })).toEqual(["a", "b", "d"]);
    expect(ids({ sales: ["darwin"], statuses: ["LOST"] })).toEqual([]);
  });
});
