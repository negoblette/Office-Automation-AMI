// Filter daftar Opportunity (2026-12-10): tahun, kuartal, sales, sales process, status. Tiap kelompok boleh beberapa pilihan (ATAU),
// antar kelompok = DAN; kelompok kosong = semua. Tahun & kuartal mengikuti kolom Closing: tanggal closing bila Win / Lost, selain
// itu perkiraan closing.
import type { OpportunityListRow } from "@/lib/services/sales-opportunity";

export type OpportunityFilter = { years: string[]; quarters: string[]; sales: string[]; processes: string[]; statuses: string[] };

export const EMPTY_OPPORTUNITY_FILTER: OpportunityFilter = { years: [], quarters: [], sales: [], processes: [], statuses: [] };

/** Nilai filter untuk opportunity lama yang sales process-nya belum diisi. */
export const NO_PROCESS = "NONE";

type FilterableRow = Pick<OpportunityListRow, "closedDate" | "expectedCloseDate" | "ownerId" | "salesProcess" | "status">;

const closingDate = (row: Pick<FilterableRow, "closedDate" | "expectedCloseDate">) => row.closedDate ?? row.expectedCloseDate;
export const closingYear = (row: Pick<FilterableRow, "closedDate" | "expectedCloseDate">) => closingDate(row).slice(0, 4);
/** "1".."4". */
export const closingQuarter = (row: Pick<FilterableRow, "closedDate" | "expectedCloseDate">) => String(Math.ceil(Number(closingDate(row).slice(5, 7)) / 3));

export function filterOpportunities<T extends FilterableRow>(rows: readonly T[], filter: OpportunityFilter): T[] {
  const matches = (selected: string[], value: string) => selected.length === 0 || selected.includes(value);
  return rows.filter(
    (row) =>
      matches(filter.years, closingYear(row)) &&
      matches(filter.quarters, closingQuarter(row)) &&
      matches(filter.sales, row.ownerId) &&
      matches(filter.processes, row.salesProcess ?? NO_PROCESS) &&
      matches(filter.statuses, row.status),
  );
}
