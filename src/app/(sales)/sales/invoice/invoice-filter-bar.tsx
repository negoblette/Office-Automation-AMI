"use client";

import { Search } from "lucide-react";
import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { SALES_ITEM_GROUP_LABEL } from "@/lib/sales";
import { EMPTY_INVOICE_FILTER, type InvoiceFilter, invoiceUnitYear } from "@/lib/sales-invoice-filter";
import type { InvoiceUnitRow } from "@/lib/services/sales-opportunity";
import { ActiveFilters, type FilterOption, MultiFilter, type MultiFilterGroup, salesOptions, uniqueOptions } from "../filter-chips";

type GroupKey = Exclude<keyof InvoiceFilter, "search">;

const TYPE_OPTIONS = (["HARDWARE", "NON_HARDWARE", "SERVICE"] as const).map((value) => ({ value, label: SALES_ITEM_GROUP_LABEL[value] }));

/**
 * Filter Pending Invoice (2026-12-10): pencarian + tahun, sales, dan jenis barang (Hardware / Non Hardware / Services) saja —
 * bisa dipilih lebih dari satu dan langsung berlaku. Filter aktif tampil sebagai tombol yang bisa dihapus satu per satu.
 */
export function InvoiceFilterBar({
  units,
  owners,
  filter,
  onChange,
}: {
  units: InvoiceUnitRow[];
  /** Semua akun Sales (Kepala Divisi Sales & Admin); kosong = tanpa filter Sales. */
  owners?: FilterOption[];
  filter: InvoiceFilter;
  onChange: (filter: InvoiceFilter) => void;
}) {
  const groups = useMemo<MultiFilterGroup<GroupKey>[]>(
    () => [
      { key: "years", label: "Tahun", options: uniqueOptions(units, (u) => ({ value: invoiceUnitYear(u), label: invoiceUnitYear(u) })) },
      ...(owners ? [{ key: "sales" as const, label: "Sales", options: salesOptions(owners, units) }] : []),
      { key: "types", label: "Jenis barang", options: TYPE_OPTIONS },
    ],
    [units, owners],
  );
  const toggle = (key: GroupKey, value: string) =>
    onChange({ ...filter, [key]: filter[key].includes(value) ? filter[key].filter((item) => item !== value) : [...filter[key], value] });

  return (
    <div className="flex flex-col gap-3 border-b border-border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Cari tagihan</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input value={filter.search} onChange={(event) => onChange({ ...filter, search: event.target.value })} placeholder="Cari tagihan…" className="pl-10" />
        </label>
        <MultiFilter groups={groups} selected={filter} onToggle={toggle} />
      </div>
      <ActiveFilters groups={groups} selected={filter} onToggle={toggle} onClear={() => onChange({ ...EMPTY_INVOICE_FILTER, search: filter.search })} />
    </div>
  );
}
