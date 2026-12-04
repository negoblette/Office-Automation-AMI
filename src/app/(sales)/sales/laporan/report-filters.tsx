"use client";

import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate, formatRupiah } from "@/lib/format";
import type { SalesProcess } from "@/generated/prisma/enums";
import { formatCompactRupiah, MONTH_SHORT, SALES_PROCESS_LABEL } from "@/lib/sales";
import { cn } from "@/lib/utils";

type PeriodKind = "tahun" | "kuartal" | "bulan";

const PERIOD_KINDS: { value: PeriodKind; label: string }[] = [
  { value: "tahun", label: "Per tahun" },
  { value: "kuartal", label: "Per kuartal" },
  { value: "bulan", label: "Per bulan" },
];

/** Tombol pilihan kecil (chip) untuk isi panel filter. */
function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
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

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

/**
 * Satu filter laporan (2026-12-02, permintaan user "dijadikan satu"): tahun, periode (tahun / kuartal / bulan), dan sales
 * (bisa beberapa) di satu panel; berlaku saat "Terapkan". URL: `?tahun=&periode=&q=&bulan=&sales=a,b`.
 */
export function ReportFilter({
  years,
  year,
  kind,
  quarter,
  month,
  people,
  selected,
  summary,
}: {
  years: number[];
  year: number;
  kind: PeriodKind;
  quarter: number;
  month: number;
  /** Kosong = staf (tidak bisa memilih sales lain). */
  people: { id: string; name: string }[];
  selected: string[];
  /** Ringkasan filter aktif untuk tombol, mis. "Q4 2026 · Semua sales". */
  summary: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [draft, setDraft] = useState({ year, kind, quarter, month, selected });
  const reset = () => setDraft({ year, kind, quarter, month, selected });

  const apply = () => {
    const next = new URLSearchParams();
    next.set("tahun", String(draft.year));
    next.set("periode", draft.kind);
    if (draft.kind === "kuartal") next.set("q", String(draft.quarter));
    if (draft.kind === "bulan") next.set("bulan", String(draft.month));
    if (draft.selected.length && draft.selected.length < people.length) next.set("sales", draft.selected.join(","));
    detailsRef.current?.removeAttribute("open");
    router.push(`${pathname}?${next.toString()}`);
  };
  const toggle = (id: string) =>
    setDraft((d) => ({ ...d, selected: d.selected.includes(id) ? d.selected.filter((x) => x !== id) : [...d.selected, id] }));

  return (
    <details ref={detailsRef} className="group relative w-full sm:w-auto" onToggle={(event) => event.currentTarget.open && reset()}>
      <summary className="flex h-11 w-full cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-input bg-background px-4 text-sm sm:min-w-80">
        <span className="flex min-w-0 items-center gap-2">
          <SlidersHorizontal className="size-4 shrink-0 text-ink-3" aria-hidden />
          <span className="font-semibold">Filter</span>
          <span className="truncate text-muted-foreground">{summary}</span>
        </span>
        <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="absolute z-20 mt-2 flex w-[min(92vw,30rem)] flex-col gap-5 rounded-2xl bg-card p-5 shadow-lg">
        <FilterGroup label="Tahun">
          {years.map((y) => (
            <Chip key={y} active={draft.year === y} onClick={() => setDraft((d) => ({ ...d, year: y }))}>
              {y}
            </Chip>
          ))}
        </FilterGroup>
        <FilterGroup label="Periode">
          {PERIOD_KINDS.map((item) => (
            <Chip key={item.value} active={draft.kind === item.value} onClick={() => setDraft((d) => ({ ...d, kind: item.value }))}>
              {item.label}
            </Chip>
          ))}
        </FilterGroup>
        {draft.kind === "kuartal" && (
          <FilterGroup label="Kuartal">
            {[1, 2, 3, 4].map((q) => (
              <Chip key={q} active={draft.quarter === q} onClick={() => setDraft((d) => ({ ...d, quarter: q }))}>
                Q{q} ({MONTH_SHORT[q * 3 - 3]}–{MONTH_SHORT[q * 3 - 1]})
              </Chip>
            ))}
          </FilterGroup>
        )}
        {draft.kind === "bulan" && (
          <FilterGroup label="Bulan">
            {MONTH_SHORT.map((label, index) => (
              <Chip key={label} active={draft.month === index + 1} onClick={() => setDraft((d) => ({ ...d, month: index + 1 }))}>
                {label}
              </Chip>
            ))}
          </FilterGroup>
        )}
        {people.length > 1 && (
          <FilterGroup label="Sales (boleh lebih dari satu)">
            <Chip active={draft.selected.length === 0 || draft.selected.length === people.length} onClick={() => setDraft((d) => ({ ...d, selected: [] }))}>
              Semua sales
            </Chip>
            {people.map((person) => (
              <Chip key={person.id} active={draft.selected.includes(person.id)} onClick={() => toggle(person.id)}>
                {person.name}
              </Chip>
            ))}
          </FilterGroup>
        )}
        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <button
            type="button"
            onClick={() => detailsRef.current?.removeAttribute("open")}
            className="rounded-full border border-border px-4 py-2 text-sm font-semibold hover:bg-panel"
          >
            Batal
          </button>
          <button type="button" onClick={apply} className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-deep">
            Terapkan
          </button>
        </div>
      </div>
    </details>
  );
}

type ClosedDeal = {
  id: string;
  number: string;
  title: string;
  ownerName: string;
  status: "WON" | "LOST";
  closedDate: string;
  amount: number;
  cogs: number | null;
  grossProfit: number | null;
  salesProcess: SalesProcess | null;
  /** Nilai kontrak Win dibagi menurut tahun jatuh tempo termin (null = tanpa tanggal). */
  byDueYear: { year: number | null; amount: number }[];
  /** Tagihan yang sudah di-invoice / semua tagihan (Win saja). */
  invoiceProgress: { done: number; total: number } | null;
  lostReason: string | null;
};

const TABS = [
  { value: "ALL", label: "Semua" },
  { value: "WON", label: "Win" },
  { value: "LOST", label: "Lost" },
] as const;

const TH = "px-3 py-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase";

/** Daftar opportunity Win / Lost di periode (2026-12-02), dengan tab Semua / Win / Lost. */
export function ClosedDealsTable({ deals, periodLabel }: { deals: ClosedDeal[]; periodLabel: string }) {
  const [tab, setTab] = useState<(typeof TABS)[number]["value"]>("ALL");
  const visible = deals.filter((deal) => tab === "ALL" || deal.status === tab);
  const count = (status: "WON" | "LOST") => deals.filter((deal) => deal.status === status).length;

  return (
    <section className="rounded-2xl bg-card shadow-card" aria-label={`Opportunity Win dan Lost ${periodLabel}`}>
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-2">
        <h2 className="text-[19px] font-semibold">Win / Lost · {periodLabel}</h2>
        <div role="tablist" aria-label="Filter status" className="inline-flex rounded-lg bg-muted p-1">
          {TABS.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => setTab(item.value)}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", tab === item.value ? "bg-background shadow-sm" : "text-muted-foreground")}
            >
              {item.label}
              <span className="ml-1 tabular-nums">({item.value === "ALL" ? deals.length : count(item.value)})</span>
            </button>
          ))}
        </div>
      </div>
      {visible.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-muted-foreground">Tidak ada opportunity {tab === "WON" ? "Win" : tab === "LOST" ? "Lost" : "Win / Lost"} di periode ini.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-sm">
            <thead className="bg-muted/60 text-left">
              <tr>
                <th className={cn(TH, "px-4")}>Tanggal closing</th>
                <th className={TH}>Opportunity</th>
                <th className={TH}>Sales</th>
                <th className={TH}>Status</th>
                <th className={cn(TH, "text-right")}>Nilai kontrak</th>
                <th className={cn(TH, "text-right")}>COGS</th>
                <th className={cn(TH, "text-right")}>Gross profit</th>
                <th className={TH}>Alasan Lost</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((deal) => (
                <tr key={deal.id}>
                  <td className="px-4 py-3 whitespace-nowrap">{formatDate(`${deal.closedDate}T00:00:00Z`, "short")}</td>
                  <td className="px-3 py-3">
                    <a href={`/sales/opportunity/${deal.id}`} className="font-semibold hover:underline">
                      {deal.title}
                    </a>
                    <span className="block font-mono text-xs text-muted-foreground">
                      {deal.number}
                      {deal.salesProcess && <span className="font-sans"> · {SALES_PROCESS_LABEL[deal.salesProcess]}</span>}
                    </span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{deal.ownerName}</td>
                  <td className="px-3 py-3">
                    <StatusBadge variant={deal.status === "WON" ? "success" : "danger"}>{deal.status === "WON" ? "Win" : "Lost"}</StatusBadge>
                    {deal.invoiceProgress && deal.invoiceProgress.total > 0 && (
                      <span className="mt-1 block text-xs whitespace-nowrap text-muted-foreground">
                        Invoice {deal.invoiceProgress.done}/{deal.invoiceProgress.total} tagihan
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                    {formatRupiah(deal.amount)}
                    {/* Kontrak multi year: tampilkan pembagian per tahun jatuh tempo (mis. 2026 / 2027). */}
                    {(deal.byDueYear.length > 1 || (deal.byDueYear[0] && deal.byDueYear[0].year !== Number(deal.closedDate.slice(0, 4)))) &&
                      deal.byDueYear.map((entry) => (
                        <span key={entry.year ?? "none"} className="block text-xs text-muted-foreground">
                          {entry.year ?? "Tanpa tanggal"}: {formatCompactRupiah(entry.amount)}
                        </span>
                      ))}
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{deal.cogs === null ? "—" : formatRupiah(deal.cogs)}</td>
                  <td className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", (deal.grossProfit ?? 0) < 0 && "text-danger")}>
                    {deal.grossProfit === null ? "—" : formatRupiah(deal.grossProfit)}
                  </td>
                  <td className="px-3 py-3 text-muted-foreground">{deal.lostReason ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
