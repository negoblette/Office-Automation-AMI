// Filter Pending Invoice (2026-12-10): hanya tahun, sales, dan jenis barang. Tiap kelompok boleh beberapa pilihan (ATAU), antar
// kelompok = DAN; kelompok kosong = semua.
import type { SalesItemGroup } from "@/lib/sales";

export type InvoiceFilter = { search: string; years: string[]; sales: string[]; types: string[] };

export const EMPTY_INVOICE_FILTER: InvoiceFilter = { search: "", years: [], sales: [], types: [] };

type FilterableUnit = {
  ownerId: string;
  typeGroup: SalesItemGroup;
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

export function filterInvoiceUnits<T extends FilterableUnit>(units: readonly T[], filter: InvoiceFilter): T[] {
  const search = filter.search.trim().toLowerCase();
  const matches = (selected: string[], value: string) => selected.length === 0 || selected.includes(value);
  return units.filter(
    (unit) =>
      matches(filter.years, invoiceUnitYear(unit)) &&
      matches(filter.sales, unit.ownerId) &&
      matches(filter.types, unit.typeGroup) &&
      (!search || [unit.title, unit.number, unit.salesOrderNo, unit.typeLabel, unit.itemName].some((text) => text?.toLowerCase().includes(search))),
  );
}

export type InvoiceGroup<T> = { opportunityId: string; units: T[]; total: number };

/**
 * Tagihan dikelompokkan per opportunity / project (2026-12-11), supaya terlihat tagihan dari project mana. Urutan kelompok =
 * urutan tagihan pertamanya di `units` (jadi ikut urutan tab: jatuh tempo terdekat / invoice terbaru), isi kelompok tetap urut.
 */
export function groupInvoiceUnits<T extends { opportunityId: string; amount: number }>(units: readonly T[]): InvoiceGroup<T>[] {
  const groups = new Map<string, InvoiceGroup<T>>();
  for (const unit of units) {
    const group = groups.get(unit.opportunityId) ?? { opportunityId: unit.opportunityId, units: [], total: 0 };
    group.units.push(unit);
    group.total += unit.amount;
    groups.set(unit.opportunityId, group);
  }
  return [...groups.values()];
}
