"use client";

import { ChevronDown, Users } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { formatDate, formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Pilih beberapa sales sekaligus (2026-12-02): centang → URL `?sales=id1,id2` (kosong = semua). Panel `<details>` supaya
 * bisa dibuka dengan keyboard tanpa komponen popover tambahan.
 */
export function PeopleFilter({ people, selected }: { people: { id: string; name: string }[]; selected: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const apply = (ids: string[]) => {
    const next = new URLSearchParams(searchParams.toString());
    if (ids.length && ids.length < people.length) next.set("sales", ids.join(","));
    else next.delete("sales");
    router.push(`${pathname}?${next.toString()}`);
  };
  const label = selected.length === 0 || selected.length === people.length ? "Semua sales" : selected.length === 1 ? people.find((p) => p.id === selected[0])?.name : `${selected.length} sales dipilih`;

  return (
    <div className="flex flex-col gap-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
      Sales
      <details className="group relative">
        <summary className="flex h-10 min-w-48 cursor-pointer list-none items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 text-sm font-normal tracking-normal text-foreground normal-case">
          <span className="flex items-center gap-2">
            <Users className="size-4 text-ink-3" aria-hidden /> {label}
          </span>
          <ChevronDown className="size-4 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="absolute z-20 mt-1 flex w-64 flex-col gap-1 rounded-xl bg-card p-2 text-sm font-normal tracking-normal text-foreground normal-case shadow-lg">
          {people.map((person) => {
            const checked = selected.includes(person.id);
            return (
              <label key={person.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-panel">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={checked}
                  onChange={() => apply(checked ? selected.filter((id) => id !== person.id) : [...selected, person.id])}
                />
                {person.name}
              </label>
            );
          })}
          {selected.length > 0 && (
            <button type="button" onClick={() => apply([])} className="mt-1 rounded-lg px-2 py-1.5 text-left text-sm font-semibold text-brand hover:bg-panel">
              Tampilkan semua sales
            </button>
          )}
        </div>
      </details>
    </div>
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
                <th className={cn(TH, "text-right")}>Nilai</th>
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
                    <span className="block font-mono text-xs text-muted-foreground">{deal.number}</span>
                  </td>
                  <td className="px-3 py-3 whitespace-nowrap">{deal.ownerName}</td>
                  <td className="px-3 py-3">
                    <StatusBadge variant={deal.status === "WON" ? "success" : "danger"}>{deal.status === "WON" ? "Win" : "Lost"}</StatusBadge>
                  </td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(deal.amount)}</td>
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
