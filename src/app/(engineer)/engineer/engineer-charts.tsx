"use client";

import Link from "next/link";
import { useState } from "react";
import type { EngineerDashboard } from "@/lib/services/engineer-dashboard";
import { cn } from "@/lib/utils";

// Grafik Dashboard Engineer (2026-12-11), gaya sama dengan grafik Portal Sales: bar ≤ 24px, ujung data membulat 4px & rata di
// baseline, celah 2px antar bar, satu label angka di ujung, rincian saat hover/fokus, dan tabel lengkap di `<details>`.
// Biru = jumlah pekerjaan; merah hanya untuk yang lewat target / gagal.

export const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
export const TH = "py-2 pr-3 last:pr-0";
export const TD = "py-1.5 pr-3 last:pr-0";

export function Legend({ items }: { items: { label: string; className: string }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-2">
          <span className={cn("size-3 rounded-[3px]", item.className)} aria-hidden /> {item.label}
        </li>
      ))}
    </ul>
  );
}

const daysText = (days: number | null) => (days === null ? "—" : `${days} hari`);

export function TableView({ label = "Lihat tabel", children }: { label?: string; children: React.ReactNode }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer font-semibold text-ink-2">{label}</summary>
      <div className="mt-2 overflow-x-auto">{children}</div>
    </details>
  );
}

/** Satu baris bar horizontal: nama, bar, angka (atau `valueLabel`); rincian tampil di balon saat hover/fokus. */
export function BarRow({
  label,
  value,
  valueLabel,
  details,
  children,
}: {
  label: string;
  value: number;
  valueLabel?: string;
  details: string[];
  children: React.ReactNode;
}) {
  const [active, setActive] = useState(false);
  return (
    <li className="relative">
      <div
        tabIndex={0}
        onMouseEnter={() => setActive(true)}
        onMouseLeave={() => setActive(false)}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        aria-label={`${label}: ${details.join(", ")}`}
        className={cn("grid grid-cols-[9.5rem_minmax(0,1fr)] items-center gap-3 rounded-lg px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-brand", active && "bg-panel")}
      >
        <span className="text-sm break-words">{label}</span>
        <span className="flex min-w-0 items-center gap-2" aria-hidden>
          {children}
          <span className={cn("text-sm whitespace-nowrap tabular-nums", value > 0 ? "font-semibold" : "text-muted-foreground")}>{valueLabel ?? value}</span>
        </span>
      </div>
      {active && (
        <div role="status" className="pointer-events-none absolute top-full right-0 z-10 w-64 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg">
          <p className="font-semibold">{label}</p>
          {details.map((detail) => (
            <p key={detail}>{detail}</p>
          ))}
        </div>
      )}
    </li>
  );
}

/** Lebar bar: yang terpanjang mengisi 85% supaya angkanya tetap muat di sampingnya. */
export const widthOf = (value: number, max: number) => `${(value / Math.max(max, 1)) * 85}%`;

/** Beban kerja: pekerjaan berjalan per engineer, dibagi tepat waktu dan lewat target. */
export function WorkloadChart({ rows, year }: { rows: EngineerDashboard["workload"]; year: number }) {
  const max = Math.max(...rows.map((row) => row.running));
  return (
    <section className={CARD} aria-label="Beban kerja per engineer">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Beban kerja per engineer</h2>
        <Legend
          items={[
            { label: "Berjalan", className: "bg-brand" },
            { label: "Lewat target", className: "bg-red" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun Engineer aktif.</p>
      ) : (
        <>
          <ul>
            {rows.map((row) => {
              const onTime = row.running - row.late;
              return (
                <BarRow
                  key={row.id}
                  label={row.name}
                  value={row.running}
                  details={[`${row.running} berjalan`, `${row.late} lewat target`, `${row.stale} tanpa kabar`, `${row.finished} selesai di ${year}`]}
                >
                  {row.running > 0 && (
                    <span className="flex h-4 gap-0.5" style={{ width: widthOf(row.running, max) }}>
                      {onTime > 0 && <span className="bg-brand last:rounded-r-[4px]" style={{ flexGrow: onTime }} />}
                      {row.late > 0 && <span className="rounded-r-[4px] bg-red" style={{ flexGrow: row.late }} />}
                    </span>
                  )}
                </BarRow>
              );
            })}
          </ul>
          <TableView>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Engineer</th>
                  <th className={cn(TH, "text-right")}>Berjalan</th>
                  <th className={cn(TH, "text-right")}>Lewat target</th>
                  <th className={cn(TH, "text-right")}>Tanpa kabar</th>
                  <th className={cn(TH, "text-right")}>Selesai {year}</th>
                  <th className={cn(TH, "text-right")} title="Dari diminta sampai ditutup">
                    Rata-rata presales
                  </th>
                  <th className={cn(TH, "text-right")} title="Dari diminta sampai ditutup, termasuk menunggu barang">
                    Rata-rata Implementation
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className={TD}>{row.name}</td>
                    <td className={cn(TD, "text-right")}>{row.running}</td>
                    <td className={cn(TD, "text-right")}>{row.late}</td>
                    <td className={cn(TD, "text-right")}>{row.stale}</td>
                    <td className={cn(TD, "text-right")}>{row.finished}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{daysText(row.averageDays.presales)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{daysText(row.averageDays.implementation)}</td>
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

/**
 * Posisi pekerjaan berjalan: berapa pekerjaan sedang berada di tiap langkah, per jenis. Hanya langkah yang ada pekerjaannya
 * (2026-12-17, permintaan user: terlalu panjang); semua langkah termasuk yang kosong ada di tabel "Lihat semua langkah".
 */
export function PositionChart({ groups }: { groups: EngineerDashboard["positions"] }) {
  const max = Math.max(...groups.flatMap((group) => group.steps.map((step) => step.titles.length)), 1);
  return (
    <section className={CARD} aria-label="Posisi pekerjaan berjalan">
      <h2 className="mb-3 text-[19px] font-semibold">Posisi pekerjaan berjalan</h2>
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tidak ada pekerjaan yang berjalan.</p>
      ) : (
        <>
          <div className="flex flex-col gap-4">
            {groups.map((group) => (
              <div key={group.type}>
                <h3 className="mb-1 px-2 text-sm font-semibold">
                  {group.label} <span className="font-normal text-muted-foreground">({group.total})</span>
                </h3>
                <ul>
                  {group.steps
                    .filter((step) => step.titles.length > 0)
                    .map((step) => (
                      <BarRow key={step.code} label={step.label} value={step.titles.length} details={step.titles}>
                        <span className="h-4 rounded-r-[4px] bg-brand" style={{ width: widthOf(step.titles.length, max) }} />
                      </BarRow>
                    ))}
                </ul>
              </div>
            ))}
          </div>
          <TableView label="Lihat semua langkah">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Jenis</th>
                  <th className={TH}>Langkah</th>
                  <th className={cn(TH, "text-right")}>Pekerjaan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {groups.flatMap((group) =>
                  group.steps.map((step, index) => (
                    <tr key={`${group.type}-${step.code}`}>
                      <td className={cn(TD, "font-semibold")}>{index === 0 ? group.label : ""}</td>
                      <td className={TD}>{step.label}</td>
                      <td className={cn(TD, "text-right", step.titles.length === 0 && "text-muted-foreground")}>{step.titles.length}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </TableView>
        </>
      )}
    </section>
  );
}

/** Skala sumbu untuk jumlah: kelipatan bulat, paling banyak lima garis. */
function countTicks(max: number): number[] {
  const step = [1, 2, 5, 10, 20, 50, 100].find((size) => size * 4 >= max) ?? Math.ceil(max / 4);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, index) => index * step);
}

/** Pekerjaan masuk dan selesai per bulan. */
export function MonthlyChart({ months, year }: { months: EngineerDashboard["summary"]["months"]; year: number }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = countTicks(Math.max(...months.map((month) => Math.max(month.requested, month.finished))));
  const top = ticks[ticks.length - 1];
  const point = active === null ? null : months[active];
  const empty = months.every((month) => month.requested === 0 && month.finished === 0);

  return (
    <section className={CARD} aria-label={`Pekerjaan masuk dan selesai per bulan ${year}`}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Masuk dan selesai per bulan</h2>
        <Legend
          items={[
            { label: "Masuk", className: "bg-brand-mid" },
            { label: "Selesai", className: "bg-brand" },
          ]}
        />
      </div>
      {empty ? (
        <p className="flex h-56 items-center justify-center rounded-xl bg-panel text-sm text-muted-foreground">Belum ada pekerjaan di {year}.</p>
      ) : (
        <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2">
          <div className="relative h-56 w-6 text-right text-xs text-muted-foreground tabular-nums" aria-hidden>
            {ticks.map((tick) => (
              <span key={tick} className="absolute right-0" style={{ bottom: `${(tick / top) * 96}%`, transform: "translateY(50%)" }}>
                {tick}
              </span>
            ))}
          </div>
          <div className="relative h-56">
            {ticks.map((tick) => (
              <div key={tick} className="absolute inset-x-0 h-px bg-line" style={{ bottom: `${(tick / top) * 96}%` }} aria-hidden />
            ))}
            <div className="absolute inset-0 grid grid-cols-12">
              {months.map((month, index) => (
                <button
                  key={month.month}
                  type="button"
                  className={cn("relative h-full cursor-default rounded-md outline-none focus-visible:bg-panel/70", active === index && "bg-panel/70")}
                  onMouseEnter={() => setActive(index)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(index)}
                  onBlur={() => setActive(null)}
                  aria-label={`${MONTHS[index]} ${year}: ${month.requested} masuk, ${month.finished} selesai, ${month.cancelled} dibatalkan`}
                >
                  <span className="absolute inset-x-0 bottom-0 flex h-full items-end justify-center gap-0.5" aria-hidden>
                    <span className="w-[min(12px,36%)] rounded-t-[4px] bg-brand-mid" style={{ height: `${(month.requested / top) * 96}%` }} />
                    <span className="w-[min(12px,36%)] rounded-t-[4px] bg-brand" style={{ height: `${(month.finished / top) * 96}%` }} />
                  </span>
                </button>
              ))}
            </div>
            {point && (
              <div
                role="status"
                className="pointer-events-none absolute top-0 z-10 w-36 rounded-xl bg-ink px-3 py-2 text-xs text-white shadow-lg"
                style={{ left: `clamp(0px, calc(${((active! + 0.5) / 12) * 100}% - 4.5rem), calc(100% - 9rem))` }}
              >
                <p className="font-semibold">
                  {MONTHS[active!]} {year}
                </p>
                <p>{point.requested} masuk</p>
                <p>{point.finished} selesai</p>
                <p>{point.cancelled} dibatalkan</p>
              </div>
            )}
          </div>
          <div aria-hidden />
          <div className="mt-2 grid grid-cols-12 text-center text-xs text-muted-foreground" aria-hidden>
            {MONTHS.map((month) => (
              <span key={month}>{month}</span>
            ))}
          </div>
        </div>
      )}
      <TableView>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr>
              <th className={TH}>Bulan</th>
              <th className={cn(TH, "text-right")}>Masuk</th>
              <th className={cn(TH, "text-right")}>Selesai</th>
              <th className={cn(TH, "text-right")}>Dibatalkan</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums">
            {months.map((month) => (
              <tr key={month.month}>
                <td className={TD}>{MONTHS[month.month - 1]}</td>
                <td className={cn(TD, "text-right")}>{month.requested}</td>
                <td className={cn(TD, "text-right")}>{month.finished}</td>
                <td className={cn(TD, "text-right")}>{month.cancelled}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableView>
    </section>
  );
}

/** Di langkah mana tender & PoC gagal, beserta daftar pekerjaannya. */
export function FailureChart({ rows, year }: { rows: EngineerDashboard["summary"]["failures"]; year: number }) {
  const max = Math.max(...rows.map((row) => row.jobs.length), 1);
  return (
    <section className={CARD} aria-label="Gagal di langkah mana">
      <h2 className="mb-3 text-[19px] font-semibold">Gagal di langkah mana</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tidak ada tender atau PoC yang gagal di {year}.</p>
      ) : (
        <>
          <ul>
            {rows.map((row) => (
              <BarRow key={row.key} label={row.label} value={row.jobs.length} details={row.jobs.map((job) => job.title)}>
                <span className="h-4 rounded-r-[4px] bg-red" style={{ width: widthOf(row.jobs.length, max) }} />
              </BarRow>
            ))}
          </ul>
          <TableView label="Lihat alasan">
            <ul className="divide-y divide-border">
              {rows.flatMap((row) =>
                row.jobs.map((job) => (
                  <li key={job.id} className="py-2">
                    <Link href={`/engineer/pekerjaan/${job.id}`} className="font-semibold hover:underline">
                      {job.title}
                    </Link>
                    <span className="text-muted-foreground"> · {row.label}</span>
                    <p className="break-words whitespace-pre-line text-ink-2">{job.reason}</p>
                  </li>
                )),
              )}
            </ul>
          </TableView>
        </>
      )}
    </section>
  );
}
