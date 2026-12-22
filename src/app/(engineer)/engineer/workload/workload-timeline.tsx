"use client";

import { Fragment, useRef, useState } from "react";
import type { Workload } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import {
  bucketLabel,
  formatDayMonth,
  formatHours,
  formatLoad,
  hoursNumber,
  LOAD_LEVEL_LABEL,
  loadLevel,
  type TimelineBucket,
  type TimelineCell,
} from "@/lib/workload";
import { CARD, Legend, TableView, TD, TH } from "../engineer-charts";

// Peta beban & tren Workload (Tahap B, 2026-12-22). Periode ≤ 31 hari per hari, lebih panjang per minggu (`buildTimeline`).
// Gaya sama dengan grafik Workload lain: satu warna biru untuk besaran (makin gelap makin penuh), merah hanya untuk yang lebih
// dari 100%, rincian saat hover, dan tabel lengkap di "Lihat tabel".

type Timeline = Workload["timeline"];
type Line = { id: string; name: string; cells: TimelineCell[]; team?: boolean };

const MONTH_YEAR = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });
const EMPTY_CELL = "bg-card shadow-[inset_0_0_0_1px_var(--line)]";
const NO_CAPACITY = "bg-ink/[0.06]";

/** Warna sel peta beban; batasnya mengikuti tingkat beban (Ringan < 50%, Normal 50–100%, Berlebih > 100%). */
function cellClass(cell: TimelineCell): string {
  if (cell.load === null) return NO_CAPACITY;
  if (cell.load > 1) return "bg-red";
  if (cell.load >= 0.75) return "bg-brand";
  if (cell.load >= 0.5) return "bg-brand-mid";
  if (cell.load >= 0.25) return "bg-brand-pale";
  return cell.load > 0 ? "bg-brand-tint" : EMPTY_CELL;
}

const HEAT_LEGEND = [
  { label: "0%", className: EMPTY_CELL },
  { label: "< 25%", className: "bg-brand-tint" },
  { label: "25–49%", className: "bg-brand-pale" },
  { label: "50–74%", className: "bg-brand-mid" },
  { label: "75–100%", className: "bg-brand" },
  { label: "> 100%", className: "bg-red" },
  { label: "Tidak ada jam kerja", className: NO_CAPACITY },
];

/** Isi balon satu sel. */
function cellDetails(cell: TimelineCell, bucket: TimelineBucket, team: boolean): string[] {
  const details: string[] = [];
  const leave = team ? `${cell.leaveDays} hari cuti engineer` : bucket.workdays > 1 ? `Cuti ${cell.leaveDays} hari` : "Cuti";
  if (cell.load === null) {
    details.push(bucket.workdays === 0 ? "Bukan hari kerja" : cell.leaveDays > 0 ? leave : cell.awayMinutes > 0 ? "Di luar kantor" : "Tidak ada jam kerja tersedia");
  } else {
    details.push(`Beban ${formatLoad(cell.load)} · ${LOAD_LEVEL_LABEL[loadLevel(cell.load)!]}`);
    details.push(`${hoursNumber(cell.insideMinutes)} dari ${formatHours(cell.capacityMinutes)} kerja`);
    details.push(`Kosong ${formatHours(cell.capacityMinutes - cell.insideMinutes)}`);
    if (cell.leaveDays > 0) details.push(leave);
    if (cell.awayMinutes > 0) details.push(`Di luar kantor ${formatHours(cell.awayMinutes)}`);
  }
  if (cell.outsideMinutes > 0) details.push(`Di luar jam kerja ${formatHours(cell.outsideMinutes)}`);
  return details;
}

/** Bulan di atas kolom (kolom minggu ikut bulan hari pertamanya). */
function monthGroups(buckets: TimelineBucket[]) {
  const months: { key: string; label: string; span: number }[] = [];
  for (const bucket of buckets) {
    const key = bucket.from.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.key === key) last.span++;
    else months.push({ key, label: MONTH_YEAR.format(new Date(`${bucket.from}T00:00:00Z`)), span: 1 });
  }
  return months;
}

/** Beban per engineer per hari / minggu; baris "Gabungan" bila lebih dari satu engineer. */
export function LoadHeatmap({ timeline }: { timeline: Timeline }) {
  const { unit, buckets, rows, team } = timeline;
  const lines: Line[] = rows.length > 1 ? [{ id: "gabungan", name: "Gabungan", cells: team, team: true }, ...rows] : rows;
  const frame = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<{ line: number; bucket: number; x: number; y: number } | null>(null);
  const show = (line: number, bucket: number, target: HTMLElement) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const rect = target.getBoundingClientRect();
    setActive({ line, bucket, x: rect.left - box.left + rect.width / 2, y: rect.bottom - box.top });
  };
  const columns = `minmax(7rem, 10rem) repeat(${buckets.length}, minmax(${unit === "hari" ? "1.5rem" : "2.25rem"}, 1fr))`;
  const activeLine = active ? lines[active.line] : null;

  return (
    <section className={CARD} aria-label={`Peta beban per ${unit}`}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Peta beban per {unit}</h2>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-2">
          <Legend items={HEAT_LEGEND} />
          <span className="flex items-center gap-2">
            <span className="size-1.5 rounded-full bg-ink" aria-hidden /> Ada agenda di luar jam kerja
          </span>
        </div>
      </div>
      {lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun Engineer aktif.</p>
      ) : (
        <>
          <div ref={frame} className="relative">
            {/* Grid hanya untuk mata & mouse; isinya ada di tabel "Lihat tabel". */}
            <div className="overflow-x-auto pb-1" onScroll={() => setActive(null)}>
              <div className="grid gap-0.5 text-xs" style={{ gridTemplateColumns: columns }} aria-hidden>
                <span className="sticky left-0 z-[1] bg-card" />
                {monthGroups(buckets).map((month) => (
                  <span key={month.key} className="truncate border-l border-line pl-1 font-semibold text-muted-foreground" style={{ gridColumn: `span ${month.span}` }}>
                    {month.label}
                  </span>
                ))}
                <span className="sticky left-0 z-[1] bg-card" />
                {buckets.map((bucket) => (
                  <span key={bucket.from} className={cn("text-center text-muted-foreground tabular-nums", bucket.workdays === 0 && "opacity-50")}>
                    {Number(bucket.from.slice(8))}
                  </span>
                ))}
                {lines.map((line, lineIndex) => (
                  <Fragment key={line.id}>
                    <span className={cn("sticky left-0 z-[1] truncate bg-card pr-2 text-sm leading-7", line.team && "font-semibold")}>{line.name}</span>
                    {line.cells.map((cell, bucketIndex) => (
                      <span
                        key={buckets[bucketIndex].from}
                        onMouseEnter={(event) => show(lineIndex, bucketIndex, event.currentTarget)}
                        onMouseLeave={() => setActive(null)}
                        className={cn(
                          "relative h-7 rounded-[4px]",
                          cellClass(cell),
                          active?.line === lineIndex && active.bucket === bucketIndex && "outline-2 outline-offset-1 outline-ink",
                        )}
                      >
                        {cell.load === null && cell.leaveDays > 0 && (
                          <span className="absolute inset-0 flex items-center justify-center text-[10px] font-semibold text-ink-3">C</span>
                        )}
                        {cell.outsideMinutes > 0 && <span className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-ink ring-1 ring-card" />}
                      </span>
                    ))}
                    {line.team && <span className="col-span-full h-1" />}
                  </Fragment>
                ))}
              </div>
            </div>
            {active && activeLine && (
              <div
                role="status"
                className="pointer-events-none absolute z-10 w-56 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
                style={{ top: active.y + 6, left: `clamp(0px, calc(${active.x}px - 7rem), calc(100% - 14rem))` }}
              >
                <p className="font-semibold">{activeLine.name}</p>
                <p className="text-white/70">{bucketLabel(buckets[active.bucket])}</p>
                {cellDetails(activeLine.cells[active.bucket], buckets[active.bucket], Boolean(activeLine.team)).map((detail) => (
                  <p key={detail}>{detail}</p>
                ))}
              </div>
            )}
          </div>
          <TableView>
            <table className="w-full text-sm">
              <caption className="sr-only">Beban per {unit}</caption>
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Engineer</th>
                  {buckets.map((bucket) => (
                    <th key={bucket.from} className={cn(TH, "text-right whitespace-nowrap")} title={bucketLabel(bucket)}>
                      {formatDayMonth(bucket.from)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td className={cn(TD, "whitespace-nowrap", line.team && "font-semibold")}>{line.name}</td>
                    {line.cells.map((cell, index) => (
                      <td
                        key={buckets[index].from}
                        className={cn(TD, "text-right", cell.load === null && "text-muted-foreground", cell.load !== null && cell.load > 1 && "font-semibold text-danger")}
                      >
                        {cell.load === null && cell.leaveDays > 0 ? "Cuti" : formatLoad(cell.load)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableView>
        </>
      )}
    </section>
  );
}

/** Nilai tertinggi sumbu digambar di 92% tinggi grafik, supaya titik tertinggi tidak menempel di tepi atas. */
const PLOT_TOP = 92;

/** Beban gabungan engineer yang ditampilkan per hari kerja / minggu; garis 100% = jam kerja penuh. */
export function LoadTrend({ timeline }: { timeline: Timeline }) {
  const { unit, buckets, rows, team } = timeline;
  const many = rows.length > 1;
  const [active, setActive] = useState<number | null>(null);
  // Hanya kolom yang punya jam kerja tersedia (akhir pekan, libur, cuti semua orang dilewati).
  const points = buckets.flatMap((bucket, index) => {
    const load = team[index].load;
    return load === null ? [] : [{ bucket, index, cell: team[index], load }];
  });
  const maxLoad = Math.max(1, ...points.map((point) => point.load));
  const step = maxLoad > 2 ? 0.5 : 0.25;
  const top = Math.ceil(maxLoad / step - 1e-9) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, index) => index * step);
  const y = (load: number) => (load / top) * PLOT_TOP;
  const x = (index: number) => ((index + 0.5) / points.length) * 100;
  const labelEvery = Math.max(1, Math.ceil(points.length / 10));
  const xLabel = (index: number) => {
    const day = points[index].bucket.from;
    if (unit === "minggu" || index === 0 || day.slice(0, 7) !== points[index - 1].bucket.from.slice(0, 7)) return formatDayMonth(day);
    return String(Number(day.slice(8)));
  };
  const point = active === null ? null : points[active];
  const ranked = point
    ? rows
        .map((row) => ({ name: row.name, load: row.cells[point.index].load }))
        .filter((row): row is { name: string; load: number } => row.load !== null)
        .sort((a, b) => b.load - a.load)
    : [];
  const title = many ? "Tren beban gabungan" : "Tren beban";

  return (
    <section className={cn(CARD, "min-w-0")} aria-label={title}>
      <h2 className="mb-4 text-[19px] font-semibold">
        {title} <span className="text-sm font-normal text-muted-foreground">per {unit === "hari" ? "hari kerja" : "minggu"}</span>
      </h2>
      {points.length < 2 ? (
        <p className="flex h-56 items-center justify-center rounded-xl bg-panel px-4 text-center text-sm text-muted-foreground">Belum cukup hari kerja untuk tren.</p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <div className="relative h-56 w-10 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-0" style={{ bottom: `${y(tick)}%`, transform: "translateY(50%)" }}>
                {Math.round(tick * 100)}%
              </span>
            ))}
          </div>
          <div className="relative h-56">
            {ticks.map((tick) => (
              <div key={tick} className={cn("absolute inset-x-0 h-px", tick === 1 ? "bg-ink-3" : "bg-line")} style={{ bottom: `${y(tick)}%` }} aria-hidden />
            ))}
            {active !== null && <span className="absolute inset-y-0 w-px bg-ink-3" style={{ left: `${x(active)}%` }} aria-hidden />}
            <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
              <polyline
                fill="none"
                stroke="var(--brand)"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                points={points.map((item, index) => `${x(index)},${100 - y(item.load)}`).join(" ")}
              />
            </svg>
            {points.map((item, index) => (
              <span
                key={item.bucket.from}
                className={cn("absolute size-2 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-card", item.load > 1 ? "bg-red" : "bg-brand", active === index && "size-3")}
                style={{ left: `${x(index)}%`, bottom: `${y(item.load)}%` }}
                aria-hidden
              />
            ))}
            <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
              {points.map((item, index) => (
                <button
                  key={item.bucket.from}
                  type="button"
                  className="h-full cursor-default outline-none focus-visible:bg-panel/60"
                  onMouseEnter={() => setActive(index)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  aria-label={`${bucketLabel(item.bucket)}: beban ${formatLoad(item.load)}, ${hoursNumber(item.cell.insideMinutes)} dari ${formatHours(item.cell.capacityMinutes)} kerja`}
                />
              ))}
            </div>
            {point && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 w-56 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
                style={{ left: `clamp(0px, calc(${x(active!)}% - 7rem), calc(100% - 14rem))` }}
              >
                <p className="font-semibold">{bucketLabel(point.bucket)}</p>
                <p>
                  Beban {formatLoad(point.load)} · {LOAD_LEVEL_LABEL[loadLevel(point.load)!]}
                </p>
                <p>
                  {hoursNumber(point.cell.insideMinutes)} dari {formatHours(point.cell.capacityMinutes)} kerja
                </p>
                {many && (
                  <>
                    <p>{ranked.filter((row) => row.load > 1).length} engineer berlebih</p>
                    <p className="mt-1 text-white/70">Tertinggi</p>
                    {ranked.slice(0, 3).map((row) => (
                      <p key={row.name}>
                        {row.name} {formatLoad(row.load)}
                      </p>
                    ))}
                  </>
                )}
              </div>
            )}
          </div>
          <div aria-hidden />
          <div className="mt-2 grid text-center text-xs text-muted-foreground" style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }} aria-hidden>
            {points.map((item, index) => (
              <span key={item.bucket.from} className="whitespace-nowrap">
                {index % labelEvery === 0 ? xLabel(index) : ""}
              </span>
            ))}
          </div>
        </div>
      )}
      <TableView>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr>
              <th className={TH}>{unit === "hari" ? "Tanggal" : "Minggu"}</th>
              <th className={cn(TH, "text-right")}>Beban</th>
              <th className={cn(TH, "text-right")}>Terjadwal</th>
              <th className={cn(TH, "text-right")}>Jam kerja</th>
              {many && <th className={cn(TH, "text-right")}>Berlebih</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {points.map((item) => (
              <tr key={item.bucket.from}>
                <td className={cn(TD, "whitespace-nowrap")}>{bucketLabel(item.bucket)}</td>
                <td className={cn(TD, "text-right font-semibold", item.load > 1 && "text-danger")}>{formatLoad(item.load)}</td>
                <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(item.cell.insideMinutes)}</td>
                <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(item.cell.capacityMinutes)}</td>
                {many && <td className={cn(TD, "text-right")}>{rows.filter((row) => (row.cells[item.index].load ?? 0) > 1).length}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </TableView>
    </section>
  );
}
