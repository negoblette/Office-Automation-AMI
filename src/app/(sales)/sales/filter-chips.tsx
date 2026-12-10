"use client";

import { ChevronDown, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/** Tombol pilihan kecil (chip) untuk isi panel filter (Laporan, Pending Invoice, Opportunity). */
export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
        active ? "border-brand bg-info-soft text-foreground" : "border-border text-muted-foreground hover:bg-panel hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

export function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

export type FilterOption = { value: string; label: string };
export type MultiFilterGroup<K extends string> = { key: K; label: string; options: readonly FilterOption[] };
type MultiFilterProps<K extends string> = {
  groups: readonly MultiFilterGroup<K>[];
  selected: Record<K, string[]>;
  onToggle: (key: K, value: string) => void;
};

const activeOptions = <K extends string>({ groups, selected }: Pick<MultiFilterProps<K>, "groups" | "selected">) =>
  groups.flatMap((group) => group.options.filter((option) => selected[group.key].includes(option.value)).map((option) => ({ ...option, key: group.key })));

/** Pilihan unik dari data yang ada, urut nama; nilai kosong dilewati. */
export function uniqueOptions<T>(rows: readonly T[], pick: (row: T) => FilterOption): FilterOption[] {
  return [...new Map(rows.map(pick).map((option) => [option.value, option])).values()].filter((option) => option.value).sort((a, b) => a.label.localeCompare(b.label, "id"));
}

/** Pilihan filter Sales: semua akun Sales aktif (walau belum punya data) + pemilik lama yang masih ada di data. */
export function salesOptions(owners: readonly FilterOption[], rows: readonly { ownerId: string; ownerName: string }[]): FilterOption[] {
  return uniqueOptions([...rows.map((row) => ({ value: row.ownerId, label: row.ownerName })), ...owners], (option) => option);
}

/** Tombol "Filter" + panel pilihan (boleh lebih dari satu per kelompok, langsung berlaku). Klik di luar / Esc menutup panel. */
export function MultiFilter<K extends string>({ groups, selected, onToggle, align = "start" }: MultiFilterProps<K> & { align?: "start" | "end" }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(event.target as Node)) ref.current.open = false;
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);
  const count = activeOptions({ groups, selected }).length;
  return (
    <details
      ref={ref}
      className="group relative w-full sm:w-auto"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !ref.current?.open) return;
        ref.current.open = false;
        ref.current.querySelector("summary")?.focus();
      }}
    >
      <summary className="flex h-11 w-full cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-input bg-background px-4 text-sm">
        <span className="flex items-center gap-2">
          <SlidersHorizontal className="size-4 text-ink-3" aria-hidden />
          <span className="font-semibold">Filter</span>
          <span className="text-muted-foreground">{count ? `${count} dipilih` : "Semua"}</span>
        </span>
        <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className={cn("absolute z-20 mt-2 flex max-h-[70vh] w-[min(88vw,24rem)] flex-col gap-5 overflow-y-auto rounded-2xl bg-card p-5 shadow-lg", align === "end" && "sm:right-0")}>
        {groups.map(
          (group) =>
            group.options.length > 0 && (
              <FilterGroup key={group.key} label={group.label}>
                {group.options.map((option) => (
                  <Chip key={option.value} active={selected[group.key].includes(option.value)} onClick={() => onToggle(group.key, option.value)}>
                    {option.label}
                  </Chip>
                ))}
              </FilterGroup>
            ),
        )}
      </div>
    </details>
  );
}

/** Filter yang sedang dipakai sebagai tombol yang bisa dihapus satu per satu; tidak tampil bila tidak ada. */
export function ActiveFilters<K extends string>({ groups, selected, onToggle, onClear }: MultiFilterProps<K> & { onClear: () => void }) {
  const active = activeOptions({ groups, selected });
  if (!active.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {active.map((option) => (
        <button
          key={`${option.key}:${option.value}`}
          type="button"
          onClick={() => onToggle(option.key, option.value)}
          aria-label={`Hapus filter ${option.label}`}
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-info-soft px-3 py-1 text-sm font-medium hover:bg-info-soft/70"
        >
          {option.label} <X className="size-3.5" aria-hidden />
        </button>
      ))}
      <button type="button" onClick={onClear} className="cursor-pointer text-sm font-semibold text-brand hover:underline">
        Hapus semua
      </button>
    </div>
  );
}
