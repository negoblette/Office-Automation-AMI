"use client";

import { useState } from "react";
import { FilterPills } from "@/components/shared/filter-pills";
import type { SalesStage } from "@/generated/prisma/enums";
import { formatRupiah } from "@/lib/format";
import { formatCompactRupiah, niceAxisMax, quarterLabel, SALES_STAGE_LABEL, SALES_STAGE_PROBABILITY } from "@/lib/sales";
import { cn } from "@/lib/utils";

// Grafik Portal Sales (Tahap 5). Satu seri (Revenue / GP) berwarna brand; target = penanda garis tinta (bentuk berbeda, bukan warna).
// Bar ≤ 24px, ujung data membulat 4px & rata di baseline, gridline hairline, label nilai selektif, tooltip saat hover/fokus.

type QuarterPoint = {
  quarter: number;
  revenue: number;
  grossProfit: number;
  wonAmount: number;
  wonCount: number;
  target: number | null;
  gpTarget: number | null;
};
type SalesSeries = { id: string; name: string; yearTarget: number | null; yearGpTarget: number | null; points: QuarterPoint[] };

/** Ukuran yang dibandingkan dengan targetnya: revenue atau gross profit (target masing-masing, 2026-12-21). */
const METRICS = {
  revenue: { label: "Revenue", value: (p: QuarterPoint) => p.revenue, target: (p: QuarterPoint) => p.target },
  grossProfit: { label: "GP", value: (p: QuarterPoint) => p.grossProfit, target: (p: QuarterPoint) => p.gpTarget },
};
type Metric = keyof typeof METRICS;

/** Nilai maksimum sumbu digambar di 92% tinggi grafik, supaya garis target tertinggi tidak menempel di tepi atas. */
const PLOT_TOP = 92;
const achievement = (value: number, target: number) => `${Math.round((value / target) * 100)}%`;

/**
 * Revenue vs Target dan GP vs Target per kuartal, bersebelahan, untuk SATU sales yang dipilih lewat tombol nama (2026-12-11):
 * target tiap sales tidak digabung. Satu sales saja (staf / filter satu orang) → tanpa tombol.
 */
export function TargetCharts({ series, year }: { series: SalesSeries[]; year: number }) {
  const [picked, setPicked] = useState<string | null>(null);
  // Pilihan lama hilang (filter sales berubah) → kembali ke sales pertama.
  const current = series.find((s) => s.id === picked) ?? series[0];
  if (!current) return null;
  return (
    <div className="flex flex-col gap-4">
      {series.length > 1 && <FilterPills label="Sales" value={current.id} onChange={setPicked} options={series.map((s) => ({ value: s.id, label: s.name }))} />}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TargetChart key={`revenue-${current.id}`} metric="revenue" name={current.name} yearTarget={current.yearTarget} data={current.points} year={year} />
        <TargetChart key={`gp-${current.id}`} metric="grossProfit" name={current.name} yearTarget={current.yearGpTarget} data={current.points} year={year} />
      </div>
    </div>
  );
}

function TargetChart({ metric, name, yearTarget, data, year }: { metric: Metric; name: string; yearTarget: number | null; data: QuarterPoint[]; year: number }) {
  const { label, value: valueOf, target: targetOf } = METRICS[metric];
  const [active, setActive] = useState<number | null>(null);
  const title = `${label} vs Target ${year}`;
  const values = data.map(valueOf);
  // Lima langkah sampai nilai tertinggi. GP bisa minus: sumbu ditambah langkah yang sama di bawah nol.
  const step = niceAxisMax(Math.max(...data.map((d) => Math.max(Math.abs(valueOf(d)), targetOf(d) ?? 0)))) / 5;
  const below = Math.ceil(Math.max(0, -Math.min(...values)) / step);
  const above = below ? Math.max(1, Math.ceil(Math.max(0, ...values, ...data.map((d) => targetOf(d) ?? 0)) / step)) : 5;
  const ticks = Array.from({ length: below + above + 1 }, (_, i) => (i - below) * step);
  const y = (amount: number) => ((amount / step + below) / (below + above)) * PLOT_TOP;
  const total = values.reduce((sum, amount) => sum + amount, 0);
  const hasTarget = data.some((d) => targetOf(d) !== null);
  const best = Math.max(...values);
  const point = active === null ? null : data[active];
  const pointTarget = point ? targetOf(point) : null;
  const empty = !hasTarget && values.every((amount) => amount === 0);

  return (
    <section className="min-w-0 rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {name} · {formatCompactRupiah(total)}
            {yearTarget ? ` dari ${formatCompactRupiah(yearTarget)} · ${achievement(total, yearTarget)}` : " · tanpa target"}
          </p>
        </div>
        {/* Legenda: dua jenis tanda (kolom & garis), selalu tampil. */}
        <ul className="flex flex-wrap gap-4 text-sm text-ink-2">
          <li className="flex items-center gap-2">
            <span className="size-3 rounded-[3px] bg-brand" aria-hidden /> {label}
          </li>
          <li className="flex items-center gap-2">
            <span className="h-0.5 w-4 bg-ink" aria-hidden /> Target
          </li>
        </ul>
      </div>

      {empty ? (
        <p className="flex h-56 items-center justify-center rounded-xl bg-panel px-4 text-center text-sm text-muted-foreground">
          Belum ada target dan {label} di {year}.
        </p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          {/* Sumbu Y (skala mengikuti sales yang dipilih) */}
          <div className="relative h-56 w-16 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-0" style={{ bottom: `${y(tick)}%`, transform: "translateY(50%)" }}>
                {tick === 0 ? "0" : formatCompactRupiah(tick)}
              </span>
            ))}
          </div>
          <div className="relative h-56">
            {ticks.map((tick) => (
              <div key={tick} className={cn("absolute inset-x-0 h-px", tick === 0 && below > 0 ? "bg-ink-3" : "bg-line")} style={{ bottom: `${y(tick)}%` }} aria-hidden />
            ))}
            <div className="absolute inset-0 grid grid-cols-4">
              {data.map((d, index) => {
                const amount = valueOf(d);
                const target = targetOf(d);
                return (
                  <button
                    key={d.quarter}
                    type="button"
                    className="group relative h-full cursor-default outline-none focus-visible:bg-panel/70"
                    onMouseEnter={() => setActive(index)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={() => setActive(index)}
                    onBlur={() => setActive(null)}
                    aria-label={`${name}, ${quarterLabel(d.quarter)}: ${label} ${formatRupiah(amount)}${target !== null ? `, target ${formatRupiah(target)}` : ""}`}
                  >
                    <span className={cn("absolute inset-0 rounded-md transition-colors", active === index && "bg-panel/70")} aria-hidden />
                    {amount !== 0 && (
                      <span
                        className={cn("absolute left-1/2 w-[min(24px,60%)] -translate-x-1/2 bg-brand", amount > 0 ? "rounded-t-[4px]" : "rounded-b-[4px]")}
                        style={{ bottom: `${y(Math.min(amount, 0))}%`, height: `${Math.abs(y(amount) - y(0))}%` }}
                        aria-hidden
                      />
                    )}
                    {target !== null && (
                      <span className="absolute left-1/2 h-0.5 w-[min(36px,80%)] -translate-x-1/2 rounded-full bg-ink" style={{ bottom: `${y(target)}%` }} aria-hidden />
                    )}
                    {/* Label selektif: hanya kuartal tertinggi. */}
                    {amount === best && amount > 0 && index === values.indexOf(best) && (
                      <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1 text-[11px] font-semibold whitespace-nowrap text-ink tabular-nums" style={{ bottom: `${y(amount)}%` }} aria-hidden>
                        {formatCompactRupiah(amount)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {point && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 w-56 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
                style={{ left: `clamp(0px, calc(${((active! + 0.5) / 4) * 100}% - 7rem), calc(100% - 14rem))` }}
              >
                <p className="font-semibold">
                  {name} · {quarterLabel(point.quarter)} {year}
                </p>
                <p className="tabular-nums">
                  {label} {formatRupiah(valueOf(point))}
                </p>
                <p className="tabular-nums">Target {pointTarget === null ? "—" : formatRupiah(pointTarget)}</p>
                {pointTarget ? <p className="tabular-nums">Pencapaian {achievement(valueOf(point), pointTarget)}</p> : null}
                {metric === "revenue" && (
                  <p className="tabular-nums">
                    Nilai PO Win {formatRupiah(point.wonAmount)} ({point.wonCount})
                  </p>
                )}
              </div>
            )}
          </div>
          <div aria-hidden />
          <div className="mt-2 grid grid-cols-4 text-center text-xs text-muted-foreground" aria-hidden>
            {data.map((d) => (
              <span key={d.quarter}>{quarterLabel(d.quarter)}</span>
            ))}
          </div>
        </div>
      )}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-ink-2">Lihat tabel</summary>
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr>
              <th className="py-2">Kuartal</th>
              <th className="py-2 text-right">Target</th>
              <th className="py-2 text-right">{label}</th>
              <th className="py-2 text-right">Pencapaian</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.map((d) => {
              const target = targetOf(d);
              return (
                <tr key={d.quarter}>
                  <td className="py-1.5">{quarterLabel(d.quarter)}</td>
                  <td className="py-1.5 text-right tabular-nums">{target === null ? "—" : formatRupiah(target)}</td>
                  <td className={cn("py-1.5 text-right tabular-nums", valueOf(d) < 0 && "text-danger")}>{formatRupiah(valueOf(d))}</td>
                  <td className="py-1.5 text-right tabular-nums">{target ? achievement(valueOf(d), target) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </details>
    </section>
  );
}

type StagePoint = { stage: SalesStage; count: number; amount: number; weighted: number };

/** Pipeline per stage (bar horizontal, satu seri): nilai Pending di tiap stage; jumlah & forecast di label/tooltip. */
export function PipelineStageChart({ data }: { data: StagePoint[] }) {
  const [active, setActive] = useState<SalesStage | null>(null);
  const max = Math.max(...data.map((d) => d.amount), 1);
  const total = data.reduce((sum, d) => sum + d.amount, 0);

  return (
    <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-label="Pipeline per stage">
      <div className="mb-4">
        <h2 className="text-[19px] font-semibold">Pipeline per stage</h2>
        <p className="text-sm text-muted-foreground">Total {formatRupiah(total)}</p>
      </div>
      <ul className="flex flex-col gap-1">
        {data.map((d) => (
          <li key={d.stage}>
            <div
              tabIndex={0}
              onMouseEnter={() => setActive(d.stage)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(d.stage)}
              onBlur={() => setActive(null)}
              className={cn("grid grid-cols-[8.5rem_minmax(0,1fr)] items-center gap-3 rounded-lg px-2 py-2 outline-none focus-visible:ring-2 focus-visible:ring-brand", active === d.stage && "bg-panel")}
              aria-label={`${SALES_STAGE_LABEL[d.stage]}: ${d.count} opportunity, ${formatRupiah(d.amount)}, forecast ${formatRupiah(d.weighted)}`}
            >
              <span className="text-sm">
                <span className="block font-medium">{SALES_STAGE_LABEL[d.stage]}</span>
                <span className="text-xs text-muted-foreground">
                  {d.count} opp · {SALES_STAGE_PROBABILITY[d.stage]}%
                </span>
              </span>
              <span className="flex min-w-0 items-center gap-2" aria-hidden>
                <span className="h-5 rounded-r-[4px] bg-brand" style={{ width: `${(d.amount / max) * 85}%`, minWidth: d.amount > 0 ? 4 : 0 }} />
                <span className="text-sm font-semibold whitespace-nowrap tabular-nums">{d.amount > 0 ? formatCompactRupiah(d.amount) : "—"}</span>
              </span>
            </div>
            {active === d.stage && d.count > 0 && (
              <p className="px-2 pb-1 pl-[9.25rem] text-xs text-muted-foreground tabular-nums" role="status">
                {formatRupiah(d.amount)} · Forecast {formatRupiah(d.weighted)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
