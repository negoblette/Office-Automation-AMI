"use client";

import { useState } from "react";
import { FilterPills } from "@/components/shared/filter-pills";
import type { SalesStage } from "@/generated/prisma/enums";
import { formatRupiah } from "@/lib/format";
import { formatCompactRupiah, niceAxisMax, quarterLabel, SALES_STAGE_LABEL, SALES_STAGE_PROBABILITY } from "@/lib/sales";
import { cn } from "@/lib/utils";

// Grafik Portal Sales (Tahap 5). Satu seri (Revenue) berwarna brand; target = penanda garis tinta (bentuk berbeda, bukan warna).
// Bar ≤ 24px, ujung data membulat 4px & rata di baseline, gridline hairline, label nilai selektif, tooltip saat hover/fokus.

type QuarterPoint = { quarter: number; revenue: number; wonAmount: number; wonCount: number; target: number | null };

/** Nilai maksimum sumbu digambar di 92% tinggi grafik, supaya garis target tertinggi tidak menempel di tepi atas. */
const PLOT_TOP = 92;

type SalesSeries = { id: string; name: string; points: QuarterPoint[] };

const sumOf = (points: QuarterPoint[], key: "revenue" | "target") => points.reduce((sum, p) => sum + (p[key] ?? 0), 0);

/**
 * Revenue vs target per kuartal untuk SATU sales yang dipilih lewat tombol nama (2026-12-11): target tiap sales tidak
 * digabung. Satu sales saja (staf / filter satu orang) → tanpa tombol. Tabel nilai lengkap ada di `<details>`.
 */
export function RevenueTargetBySales({ series, year, title }: { series: SalesSeries[]; year: number; title: string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [active, setActive] = useState<number | null>(null);
  // Pilihan lama hilang (filter sales berubah) → kembali ke sales pertama.
  const current = series.find((s) => s.id === picked) ?? series[0];
  if (!current) return null;
  const data = current.points;
  const max = niceAxisMax(Math.max(...data.map((d) => Math.max(d.revenue, d.target ?? 0))));
  const ticks = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f) => f * max);
  const hasTarget = data.some((d) => d.target !== null);
  const best = data.reduce((a, b) => (b.revenue > a.revenue ? b : a), data[0]);
  const point = active === null ? null : data[active];
  const revenue = sumOf(data, "revenue");
  const target = hasTarget ? sumOf(data, "target") : null;
  const empty = !hasTarget && revenue === 0;

  return (
    <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-label={title}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[19px] font-semibold">{title}</h2>
          <p className="text-sm text-muted-foreground tabular-nums">
            {current.name} · {formatCompactRupiah(revenue)}
            {target === null ? " · tanpa target" : ` dari ${formatCompactRupiah(target)} · ${Math.round((revenue / target) * 100)}%`}
          </p>
        </div>
        {/* Legenda: dua jenis tanda (kolom & garis), selalu tampil. */}
        <ul className="flex flex-wrap gap-4 text-sm text-ink-2">
          <li className="flex items-center gap-2">
            <span className="size-3 rounded-[3px] bg-brand" aria-hidden /> Revenue
          </li>
          <li className="flex items-center gap-2">
            <span className="h-0.5 w-4 bg-ink" aria-hidden /> Target
          </li>
        </ul>
      </div>

      {series.length > 1 && (
        <FilterPills
          label="Sales"
          className="mb-4"
          value={current.id}
          onChange={(id) => {
            setPicked(id);
            setActive(null);
          }}
          options={series.map((s) => ({ value: s.id, label: s.name }))}
        />
      )}

      {empty ? (
        <p className="flex h-56 items-center justify-center rounded-xl bg-panel text-sm text-muted-foreground">Belum ada target dan revenue di {year}.</p>
      ) : (
        <div className="relative">
          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
            {/* Sumbu Y (skala mengikuti sales yang dipilih) */}
            <div className="relative h-56 w-16 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
              {ticks.map((tick) => (
                <span key={tick} className="absolute right-0" style={{ bottom: `${(tick / max) * PLOT_TOP}%`, transform: "translateY(50%)" }}>
                  {tick === 0 ? "0" : formatCompactRupiah(tick)}
                </span>
              ))}
            </div>
            <div className="relative h-56">
              {ticks.map((tick) => (
                <div key={tick} className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${(tick / max) * PLOT_TOP}%` }} aria-hidden />
              ))}
              <div className="absolute inset-0 grid grid-cols-4">
                {data.map((d, index) => {
                  const height = (d.revenue / max) * PLOT_TOP;
                  return (
                    <button
                      key={d.quarter}
                      type="button"
                      className="group relative h-full cursor-default outline-none focus-visible:bg-panel/70"
                      onMouseEnter={() => setActive(index)}
                      onMouseLeave={() => setActive(null)}
                      onFocus={() => setActive(index)}
                      onBlur={() => setActive(null)}
                      aria-label={`${current.name}, ${quarterLabel(d.quarter)}: revenue ${formatRupiah(d.revenue)}${d.target !== null ? `, target ${formatRupiah(d.target)}` : ""}`}
                    >
                      <span className={cn("absolute inset-x-0 top-0 bottom-0 rounded-md transition-colors", active === index && "bg-panel/70")} aria-hidden />
                      {d.revenue > 0 && (
                        <span className="absolute bottom-0 left-1/2 w-[min(24px,60%)] -translate-x-1/2 rounded-t-[4px] bg-brand" style={{ height: `${height}%` }} aria-hidden />
                      )}
                      {d.target !== null && (
                        <span className="absolute left-1/2 h-0.5 w-[min(36px,80%)] -translate-x-1/2 rounded-full bg-ink" style={{ bottom: `${(d.target / max) * PLOT_TOP}%` }} aria-hidden />
                      )}
                      {/* Label selektif: hanya kuartal dengan revenue tertinggi. */}
                      {d === best && d.revenue > 0 && (
                        <span className="absolute left-1/2 -translate-x-1/2 -translate-y-1 text-[11px] font-semibold whitespace-nowrap text-ink tabular-nums" style={{ bottom: `${height}%` }} aria-hidden>
                          {formatCompactRupiah(d.revenue)}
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
                    {current.name} · {quarterLabel(point.quarter)} {year}
                  </p>
                  <p className="tabular-nums">Revenue {formatRupiah(point.revenue)}</p>
                  <p className="tabular-nums">Target {point.target === null ? "—" : formatRupiah(point.target)}</p>
                  {point.target ? <p className="tabular-nums">Pencapaian {Math.round((point.revenue / point.target) * 100)}%</p> : null}
                  <p className="tabular-nums">
                    Nilai PO Win {formatRupiah(point.wonAmount)} ({point.wonCount})
                  </p>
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
        </div>

      )}
      <details className="mt-4 text-sm">
        <summary className="cursor-pointer font-semibold text-ink-2">Lihat tabel</summary>
        <table className="mt-2 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr>
              <th className="py-2">Kuartal</th>
              <th className="py-2 text-right">Target</th>
              <th className="py-2 text-right">Revenue</th>
              <th className="py-2 text-right">Pencapaian</th>
              <th className="py-2 text-right">Nilai PO Win</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {data.map((d) => (
              <tr key={d.quarter}>
                <td className="py-1.5">{quarterLabel(d.quarter)}</td>
                <td className="py-1.5 text-right tabular-nums">{d.target === null ? "—" : formatRupiah(d.target)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatRupiah(d.revenue)}</td>
                <td className="py-1.5 text-right tabular-nums">{d.target ? `${Math.round((d.revenue / d.target) * 100)}%` : "—"}</td>
                <td className="py-1.5 text-right tabular-nums">
                  {formatRupiah(d.wonAmount)} ({d.wonCount})
                </td>
              </tr>
            ))}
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
                {formatRupiah(d.amount)} · forecast {formatRupiah(d.weighted)}
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
