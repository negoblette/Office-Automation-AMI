"use client";

import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { useMemo } from "react";
import { Input } from "@/components/ui/input";
import { DUE_FILTERS, EMPTY_INVOICE_FILTER, type InvoiceFilter, invoiceUnitYear, SO_FILTERS } from "@/lib/sales-invoice-filter";
import type { InvoiceUnitRow } from "@/lib/services/sales-opportunity";
import { Chip, FilterGroup } from "../filter-chips";

type Option = { value: string; label: string };
type GroupKey = Exclude<keyof InvoiceFilter, "search">;

/** Pilihan unik dari tagihan yang ada, urut nama. */
function optionsOf(units: InvoiceUnitRow[], pick: (unit: InvoiceUnitRow) => Option): Option[] {
  return [...new Map(units.map((unit) => [pick(unit).value, pick(unit)])).values()].sort((a, b) => a.label.localeCompare(b.label, "id"));
}

/**
 * Filter Pending Invoice (2026-12-10): pencarian + tahun, sales, customer, jenis barang, dan jatuh tempo (tab Belum) atau No SO
 * (tab Sudah) — semuanya bisa dipilih lebih dari satu dan langsung berlaku. Filter aktif tampil sebagai tombol yang bisa dihapus satu per satu.
 */
export function InvoiceFilterBar({
  units,
  invoiced,
  showOwner,
  filter,
  onChange,
}: {
  units: InvoiceUnitRow[];
  /** Tab yang tampil: sudah di-invoice atau belum. */
  invoiced: boolean;
  showOwner: boolean;
  filter: InvoiceFilter;
  onChange: (filter: InvoiceFilter) => void;
}) {
  const groups = useMemo(
    () =>
      [
        { key: "years" as const, label: "Tahun", options: optionsOf(units, (u) => ({ value: invoiceUnitYear(u), label: invoiceUnitYear(u) })).filter((o) => o.value) },
        ...(showOwner ? [{ key: "sales" as const, label: "Sales", options: optionsOf(units, (u) => ({ value: u.ownerId, label: u.ownerName })) }] : []),
        { key: "customers" as const, label: "Customer", options: optionsOf(units, (u) => ({ value: u.customerId, label: u.customerName })) },
        { key: "types" as const, label: "Jenis barang", options: optionsOf(units, (u) => ({ value: u.typeFilter, label: u.typeFilter })) },
        invoiced
          ? { key: "so" as const, label: "No SO", options: SO_FILTERS as readonly Option[] }
          : { key: "due" as const, label: "Jatuh tempo", options: DUE_FILTERS as readonly Option[] },
      ] satisfies { key: GroupKey; label: string; options: readonly Option[] }[],
    [units, invoiced, showOwner],
  );
  const toggle = (key: GroupKey, value: string) =>
    onChange({ ...filter, [key]: filter[key].includes(value) ? filter[key].filter((item) => item !== value) : [...filter[key], value] });
  const active = groups.flatMap((group) => group.options.filter((option) => filter[group.key].includes(option.value)).map((option) => ({ ...option, key: group.key })));

  return (
    <div className="flex flex-col gap-3 border-b border-border p-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="relative w-full sm:w-72">
          <span className="sr-only">Cari tagihan</span>
          <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input value={filter.search} onChange={(event) => onChange({ ...filter, search: event.target.value })} placeholder="Cari tagihan…" className="pl-10" />
        </label>
        <details className="group relative w-full sm:w-auto">
          <summary className="flex h-11 w-full cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-input bg-background px-4 text-sm">
            <span className="flex items-center gap-2">
              <SlidersHorizontal className="size-4 text-ink-3" aria-hidden />
              <span className="font-semibold">Filter</span>
              <span className="text-muted-foreground">{active.length ? `${active.length} dipilih` : "Semua"}</span>
            </span>
            <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="absolute z-20 mt-2 flex max-h-[70vh] w-[min(88vw,34rem)] flex-col gap-5 overflow-y-auto rounded-2xl bg-card p-5 shadow-lg">
            {groups.map(
              (group) =>
                group.options.length > 0 && (
                  <FilterGroup key={group.key} label={group.label}>
                    {group.options.map((option) => (
                      <Chip key={option.value} active={filter[group.key].includes(option.value)} onClick={() => toggle(group.key, option.value)}>
                        {option.label}
                      </Chip>
                    ))}
                  </FilterGroup>
                ),
            )}
          </div>
        </details>
      </div>
      {active.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {active.map((option) => (
            <button
              key={`${option.key}:${option.value}`}
              type="button"
              onClick={() => toggle(option.key, option.value)}
              aria-label={`Hapus filter ${option.label}`}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-info-soft px-3 py-1 text-sm font-medium hover:bg-info-soft/70"
            >
              {option.label} <X className="size-3.5" aria-hidden />
            </button>
          ))}
          <button type="button" onClick={() => onChange({ ...EMPTY_INVOICE_FILTER, search: filter.search })} className="cursor-pointer text-sm font-semibold text-brand hover:underline">
            Hapus semua
          </button>
        </div>
      )}
    </div>
  );
}
