"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { createContext, use, useEffect, useOptimistic, useRef, useState, useTransition } from "react";
// Komponen filter bersama Portal Sales (chip beberapa pilihan), dipakai juga di sini supaya tampilannya sama.
import { ActiveFilters, type FilterOption, MultiFilter, type MultiFilterGroup } from "@/app/(sales)/sales/filter-chips";
import { buttonVariants } from "@/components/ui/button";
import { addDays } from "@/lib/leave";
import { cn } from "@/lib/utils";
import {
  isIsoDate,
  MAX_RANGE_DAYS,
  periodLabel,
  periodOf,
  WORKLOAD_VIEW_LABEL,
  WORKLOAD_VIEWS,
  type WorkloadFilterState,
  workloadHref,
  workloadPeriod,
  workloadRange,
  type WorkloadView,
} from "@/lib/workload";

// Filter Workload (alat analisis, 2026-12-22). Semua isian tersimpan di alamat halaman (`workloadHref`). Pindah periode /
// filter berjalan sebagai transition: pilihan langsung berubah (useOptimistic), hasil lama tetap tampil meredup sampai hasil
// baru datang — tanpa layar kosong / skeleton.

type Navigation = { pending: boolean; go: (href: string, update: () => void) => void };
const WorkloadNavigation = createContext<Navigation>({ pending: false, go: () => {} });

/** Pembungkus halaman: menyimpan status memuat bersama untuk toolbar & hasil. */
export function WorkloadFrame({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const go = (href: string, update: () => void) =>
    startTransition(() => {
      update();
      router.push(href, { scroll: false });
    });
  return <WorkloadNavigation value={{ pending, go }}>{children}</WorkloadNavigation>;
}

/** Hasil analisis: meredup selama hasil baru dimuat. */
export function WorkloadResults({ children }: { children: React.ReactNode }) {
  const { pending } = use(WorkloadNavigation);
  return (
    <div aria-busy={pending} className={cn("flex flex-col gap-6 transition-opacity duration-300 motion-reduce:transition-none", pending && "opacity-55")}>
      {children}
    </div>
  );
}

type FilterKey = "engineer" | "kategori" | "kalender";

const iconButton =
  "flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-[14px] text-ink-2 transition-colors duration-300 hover:bg-ink/[0.07] hover:text-ink focus-visible:outline-2 focus-visible:outline-ink";
/** Isian kecil (tanggal / pilihan) di toolbar & dialog ekspor. */
export const FIELD_CLASS = "h-10 rounded-lg border border-input bg-background px-3 text-sm tabular-nums";
const dateInput = FIELD_CLASS;

const PREV_LABEL: Record<WorkloadView, string> = { minggu: "Minggu sebelumnya", bulan: "Bulan sebelumnya", kuartal: "Kuartal sebelumnya", rentang: "Rentang sebelumnya" };
const NEXT_LABEL: Record<WorkloadView, string> = { minggu: "Minggu berikutnya", bulan: "Bulan berikutnya", kuartal: "Kuartal berikutnya", rentang: "Rentang berikutnya" };

export function WorkloadToolbar({
  state,
  today,
  clamped,
  engineers,
  categories,
  calendars,
}: {
  state: WorkloadFilterState;
  today: string;
  /** Rentang di alamat lebih dari 6 bulan dan sudah dipotong server. */
  clamped: boolean;
  /** Kosong = tidak ada pilihan engineer (engineer biasa hanya melihat dirinya). */
  engineers: FilterOption[];
  categories: FilterOption[];
  calendars: FilterOption[];
}) {
  const { pending, go } = use(WorkloadNavigation);
  const [current, setCurrent] = useOptimistic(state);
  const [rangeTrimmed, setRangeTrimmed] = useState(false);
  const period = periodOf(current);
  const isRange = current.view === "rentang";

  const apply = (next: WorkloadFilterState) => go(workloadHref(next, today), () => setCurrent(next));

  const changeView = (view: WorkloadView) => {
    if (view === current.view) return;
    setRangeTrimmed(false);
    if (view === "rentang") return apply({ ...current, view, from: period.from, to: period.to });
    const target = workloadPeriod(view, today >= period.from && today <= period.to ? today : period.from);
    apply({ ...current, view, from: target.from, to: target.to });
  };
  const changeRange = (from: string, to: string) => {
    const range = workloadRange(from, to);
    setRangeTrimmed(range.clamped);
    apply({ ...current, from: range.from, to: range.to });
  };
  const showToday = !isRange && (today < period.from || today > period.to);
  const goToday = () => {
    if (current.view === "rentang") return;
    const target = workloadPeriod(current.view, today);
    apply({ ...current, from: target.from, to: target.to });
  };

  const groups: MultiFilterGroup<FilterKey>[] = [
    ...(engineers.length ? [{ key: "engineer" as const, label: "Engineer", options: engineers }] : []),
    { key: "kategori", label: "Kategori agenda", options: categories },
    ...(calendars.length > 1 ? [{ key: "kalender" as const, label: "Kalender", options: calendars }] : []),
  ];
  const selected: Record<FilterKey, string[]> = { engineer: current.engineer, kategori: current.kategori, kalender: current.kalender };
  const toggle = (key: FilterKey, value: string) =>
    apply({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] });
  const clearFilters = () => apply({ ...current, engineer: [], kategori: [], kalender: [] });

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Segmented label="Tampilan" value={current.view} onChange={changeView} options={WORKLOAD_VIEWS.map((view) => ({ value: view, label: WORKLOAD_VIEW_LABEL[view] }))} />

          <nav aria-label="Pilih periode" className="flex flex-wrap items-center gap-1">
            <button type="button" className={iconButton} aria-label={PREV_LABEL[current.view]} onClick={() => (isRange ? changeRange(period.prev.from, period.prev.to) : apply({ ...current, ...period.prev }))}>
              <ChevronLeft className="size-5" aria-hidden />
            </button>
            {isRange ? (
              <RangeInputs from={current.from} to={current.to} onChange={changeRange} />
            ) : (
              <span className="min-w-44 text-center text-sm font-semibold" aria-live="polite">
                {periodLabel(period)}
              </span>
            )}
            <button type="button" className={iconButton} aria-label={NEXT_LABEL[current.view]} onClick={() => (isRange ? changeRange(period.next.from, period.next.to) : apply({ ...current, ...period.next }))}>
              <ChevronRight className="size-5" aria-hidden />
            </button>
          </nav>
          {showToday && (
            <button type="button" onClick={goToday} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Hari ini
            </button>
          )}
        </div>

        <div className="flex w-full items-center gap-3 sm:w-auto">
          <span role="status" aria-live="polite" className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {pending && (
              <>
                <Loader2 className="size-3.5 animate-spin" aria-hidden /> Memuat…
              </>
            )}
          </span>
          <MultiFilter groups={groups} selected={selected} onToggle={toggle} align="end" />
        </div>
      </div>
      {isRange && (rangeTrimmed || clamped) && <p className="text-xs font-semibold text-warning">Rentang paling panjang 6 bulan — tanggal akhir disesuaikan.</p>}
      <ActiveFilters groups={groups} selected={selected} onToggle={toggle} onClear={clearFilters} />
    </div>
  );
}

/** Tombol pilihan bersambung (gaya `LinkTabs`), untuk pilihan di sisi browser: tampilan periode & isian ekspor. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string; disabled?: boolean }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="relative flex w-fit max-w-full gap-0.5 overflow-x-auto rounded-[16px] bg-panel p-1 shadow-[inset_0_0_0_1px_rgb(var(--shade)/0.05)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={option.disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              "flex min-h-[38px] shrink-0 cursor-pointer items-center rounded-[12px] px-3.5 text-sm whitespace-nowrap transition-[background-color,color,box-shadow] duration-300 ease-smooth outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink focus-visible:outline-solid disabled:cursor-not-allowed disabled:opacity-40",
              active ? "bg-white font-bold text-ink shadow-(--elev-seg)" : "font-semibold text-ink-3 hover:text-ink",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Dua isian tanggal rentang bebas. Diterapkan 0,5 detik setelah berhenti mengetik (mengetik "22" tidak memuat dua kali); isian
 * mengikuti periode yang berlaku setelah halaman dimuat (mis. digeser dengan panah).
 */
function RangeInputs({ from, to, onChange }: { from: string; to: string; onChange: (from: string, to: string) => void }) {
  const [draft, setDraft] = useState({ from, to });
  const [applied, setApplied] = useState({ from, to });
  if (applied.from !== from || applied.to !== to) {
    setApplied({ from, to });
    setDraft({ from, to });
  }
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const update = (key: "from" | "to", value: string) => {
    const next = { ...draft, [key]: value };
    setDraft(next);
    clearTimeout(timer.current);
    if (isIsoDate(next.from) && isIsoDate(next.to)) timer.current = setTimeout(() => onChange(next.from, next.to), 500);
  };

  return (
    <span className="flex items-center gap-1.5">
      <input
        type="date"
        aria-label="Dari tanggal"
        value={draft.from}
        onChange={(event) => update("from", event.target.value)}
        className={dateInput}
      />
      <span aria-hidden className="text-muted-foreground">
        –
      </span>
      <input
        type="date"
        aria-label="Sampai tanggal"
        value={draft.to}
        min={isIsoDate(draft.from) ? draft.from : undefined}
        max={isIsoDate(draft.from) ? addDays(draft.from, MAX_RANGE_DAYS - 1) : undefined}
        onChange={(event) => update("to", event.target.value)}
        className={dateInput}
      />
    </span>
  );
}
