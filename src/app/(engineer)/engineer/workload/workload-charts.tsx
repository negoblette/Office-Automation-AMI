"use client";

import type { Workload } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import { formatHours, formatLoad, UNCATEGORIZED } from "@/lib/workload";
import { BarRow, CARD, Legend, TableView, TD, TH, widthOf } from "../engineer-charts";

// Grafik Workload (Tahap 2, 2026-12-17), gaya sama dengan Dashboard Engineer: satu warna (biru) untuk besaran, merah hanya
// untuk bagian yang melebihi jam kerja, rincian saat hover/fokus, dan tabel lengkap di "Lihat tabel".

/** Beban tiap engineer: jam agenda di dalam jam kerja ÷ jam kerja tersedia. */
export function LoadChart({ rows }: { rows: Workload["loads"] }) {
  const max = Math.max(1, ...rows.map((row) => row.load ?? 0));
  return (
    <section className={CARD} aria-label="Beban per engineer">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Beban per engineer</h2>
        <Legend
          items={[
            { label: "Dalam jam kerja", className: "bg-brand" },
            { label: "Melebihi jam kerja", className: "bg-red" },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun Engineer aktif.</p>
      ) : (
        <>
          <ul>
            {rows.map((row) => {
              const load = row.load ?? 0;
              return (
                <BarRow
                  key={row.id}
                  label={row.name}
                  value={Math.round(load * 100)}
                  valueLabel={formatLoad(row.load)}
                  details={[
                    row.load === null ? "Tidak ada jam kerja tersedia" : `${formatHours(row.insideMinutes)} dari ${formatHours(row.capacityMinutes)} jam kerja`,
                    `${formatHours(row.outsideMinutes)} di luar jam kerja`,
                    `${row.conflicts} agenda bentrok`,
                    `${row.leaveDays} hari cuti`,
                  ]}
                >
                  {load > 0 && (
                    // Biru = sampai 100%, merah = lebihnya. Biru selalu `grow` 1: flex-grow < 1 hanya mengisi sebagian kotak
                    // (beban 8% dulu tergambar 8% × 8%).
                    <span className="flex h-4 gap-0.5" style={{ width: widthOf(load, max) }}>
                      <span className="grow bg-brand last:rounded-r-[4px]" />
                      {load > 1 && <span className="rounded-r-[4px] bg-red" style={{ flexGrow: load - 1 }} />}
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
                  <th className={cn(TH, "text-right")}>Beban</th>
                  <th className={cn(TH, "text-right")} title="Agenda di dalam jam kerja tersedia; yang bertumpuk dihitung sekali">
                    Terjadwal
                  </th>
                  <th className={cn(TH, "text-right")} title="Jam kerja di hari kerja, dikurangi cuti & Di luar kantor">
                    Jam kerja
                  </th>
                  <th className={cn(TH, "text-right")} title="Malam, akhir pekan, libur, atau saat cuti">
                    Di luar jam kerja
                  </th>
                  <th className={cn(TH, "text-right")} title="Agenda berjam yang bertumpuk dengan agenda lain">
                    Bentrok
                  </th>
                  <th className={cn(TH, "text-right")}>Cuti</th>
                  <th className={cn(TH, "text-right")}>Di luar kantor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className={TD}>{row.name}</td>
                    <td className={cn(TD, "text-right font-semibold", row.load !== null && row.load > 1 && "text-danger")}>{formatLoad(row.load)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.insideMinutes)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.capacityMinutes)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.outsideMinutes)}</td>
                    <td className={cn(TD, "text-right")}>{row.conflicts}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{row.leaveDays} hari</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.awayMinutes)}</td>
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

/** Jam agenda per kategori (semua engineer yang ditampilkan), dengan rincian per engineer di tabel. */
export function CategoryChart({ totals, rows }: { totals: Workload["categoryTotals"]; rows: Workload["loads"] }) {
  const sum = totals.reduce((total, category) => total + category.minutes, 0);
  const shown = totals.filter((category) => category.minutes > 0);
  const max = Math.max(1, ...shown.map((category) => category.minutes));
  const percent = (minutes: number) => `${Math.round((minutes / Math.max(sum, 1)) * 100)}%`;
  return (
    <section className={CARD} aria-label="Jam per kategori">
      <h2 className="mb-3 text-[19px] font-semibold">Jam per kategori</h2>
      {sum === 0 ? (
        <p className="text-sm text-muted-foreground">Tidak ada agenda di periode ini.</p>
      ) : (
        <>
          <ul>
            {shown.map((category) => (
              <BarRow
                key={category.key}
                label={category.name}
                value={category.minutes}
                valueLabel={formatHours(category.minutes)}
                details={[
                  `${percent(category.minutes)} dari semua jam agenda`,
                  ...rows.flatMap((row) => (row.byCategory[category.key] ? [`${row.name}: ${formatHours(row.byCategory[category.key])}`] : [])),
                ]}
              >
                <span className={cn("h-4 rounded-r-[4px]", category.key === UNCATEGORIZED ? "bg-ink-3" : "bg-brand")} style={{ width: widthOf(category.minutes, max) }} />
              </BarRow>
            ))}
          </ul>
          <TableView label="Lihat per engineer">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Engineer</th>
                  {shown.map((category) => (
                    <th key={category.key} className={cn(TH, "text-right")}>
                      {category.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className={TD}>{row.name}</td>
                    {shown.map((category) => (
                      <td key={category.key} className={cn(TD, "text-right whitespace-nowrap", !row.byCategory[category.key] && "text-muted-foreground")}>
                        {formatHours(row.byCategory[category.key] ?? 0)}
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
