// Filter Pending Invoice (2026-12-10): beberapa kelompok sekaligus, tiap kelompok boleh beberapa pilihan. Pilihan dalam satu
// kelompok = ATAU, antar kelompok = DAN; kelompok kosong = semua. Jatuh tempo hanya menyaring tagihan yang belum di-invoice dan
// No SO hanya yang sudah, sesuai kolom yang tampil di tab masing-masing.

export const DUE_FILTERS = [
  { value: "DUE", label: "Sudah jatuh tempo" },
  { value: "THIS_MONTH", label: "Sisa bulan ini" },
  { value: "LATER", label: "Setelah bulan ini" },
  { value: "NONE", label: "Tanpa tanggal" },
] as const;
export type DueFilter = (typeof DUE_FILTERS)[number]["value"];

export const SO_FILTERS = [
  { value: "FILLED", label: "Sudah ada No SO" },
  { value: "EMPTY", label: "Belum ada No SO" },
] as const;

export type InvoiceFilter = { search: string; years: string[]; sales: string[]; customers: string[]; types: string[]; due: string[]; so: string[] };

export const EMPTY_INVOICE_FILTER: InvoiceFilter = { search: "", years: [], sales: [], customers: [], types: [], due: [], so: [] };

type FilterableUnit = {
  ownerId: string;
  customerId: string;
  typeFilter: string;
  typeLabel: string;
  itemName: string;
  number: string;
  title: string;
  salesOrderNo: string | null;
  dueDate: string | null;
  invoicedAt: string | null;
};

/** Tahun tagihan: tahun invoice bila sudah di-invoice, selain itu tahun jatuh tempo ("" = tanpa tanggal). */
export function invoiceUnitYear(unit: Pick<FilterableUnit, "dueDate" | "invoicedAt">): string {
  return (unit.invoicedAt ?? unit.dueDate ?? "").slice(0, 4);
}

/** Kelompok jatuh tempo sebuah tagihan terhadap hari ini (tanggal ISO). */
export function dueBucket(dueDate: string | null, today: string): DueFilter {
  if (!dueDate) return "NONE";
  if (dueDate <= today) return "DUE";
  return dueDate.slice(0, 7) === today.slice(0, 7) ? "THIS_MONTH" : "LATER";
}

export function filterInvoiceUnits<T extends FilterableUnit>(units: readonly T[], filter: InvoiceFilter, today: string): T[] {
  const search = filter.search.trim().toLowerCase();
  const matches = (selected: string[], value: string) => selected.length === 0 || selected.includes(value);
  return units.filter(
    (unit) =>
      matches(filter.years, invoiceUnitYear(unit)) &&
      matches(filter.sales, unit.ownerId) &&
      matches(filter.customers, unit.customerId) &&
      matches(filter.types, unit.typeFilter) &&
      (unit.invoicedAt ? matches(filter.so, unit.salesOrderNo ? "FILLED" : "EMPTY") : matches(filter.due, dueBucket(unit.dueDate, today))) &&
      (!search || [unit.title, unit.number, unit.salesOrderNo, unit.typeLabel, unit.itemName].some((text) => text?.toLowerCase().includes(search))),
  );
}
