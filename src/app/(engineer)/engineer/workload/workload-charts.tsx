"use client";

import type { Workload } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import { type Change, formatHours, formatLoad, hoursNumber, LOAD_LEVEL_LABEL, loadChange, loadLevel, UNCATEGORIZED } from "@/lib/workload";
import { BarRow, CARD, Legend, TableView, TD, TH, widthOf } from "../engineer-charts";

// Grafik Workload (Tahap 2, 2026-12-17), gaya sama dengan Dashboard Engineer: satu warna (biru) untuk besaran, merah hanya
// untuk bagian yang melebihi jam kerja, rincian saat hover/fokus, dan tabel lengkap di "Lihat tabel".

/** Selisih beban: "+12 poin" / "−5 poin" / "0"; "—" bila salah satu periode tanpa jam kerja. */
const signedChange = (change: Change | null) => {
  if (!change) return "—";
  if (change.delta === 0) return "0";
  return `${change.delta > 0 ? "+" : "−"}${Math.abs(change.delta)} poin`;
};

/** Beban tiap engineer: jam agenda di dalam jam kerja ÷ jam kerja tersedia, dibanding periode sebelumnya bila ada. */
export function LoadChart({ rows, previous }: { rows: Workload["loads"]; previous: Workload["previous"] }) {
  const max = Math.max(1, ...rows.map((row) => row.load ?? 0));
  const previousOf = (id: string) => (previous ? (previous.loads[id] ?? null) : null);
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
              const level = loadLevel(row.load);
              const before = previousOf(row.id);
              const change = loadChange(row.load, before);
              return (
                <BarRow
                  key={row.id}
                  label={row.name}
                  value={Math.round(load * 100)}
                  valueLabel={formatLoad(row.load)}
                  details={[
                    row.load === null ? "Tidak ada jam kerja tersedia" : `${LOAD_LEVEL_LABEL[level!]} · ${hoursNumber(row.insideMinutes)} dari ${formatHours(row.capacityMinutes)} kerja`,
                    `${formatHours(row.outsideMinutes)} di luar jam kerja`,
                    `${row.conflicts} agenda bentrok`,
                    `${row.leaveDays} hari cuti`,
                    ...(previous ? [`${previous.label[0].toUpperCase()}${previous.label.slice(1)}: ${formatLoad(before)}${change ? ` (${change.text.toLowerCase()})` : ""}`] : []),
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
                  <th className={TH} title="Ringan < 50%, Normal 50–100%, Berlebih > 100%">
                    Status
                  </th>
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
                  {previous && (
                    <>
                      <th className={cn(TH, "text-right")} title={`Beban ${previous.label}`}>
                        Sebelumnya
                      </th>
                      <th className={cn(TH, "text-right")} title="Poin persen">
                        Selisih
                      </th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className={TD}>{row.name}</td>
                    <td className={cn(TD, "text-right font-semibold", row.load !== null && row.load > 1 && "text-danger")}>{formatLoad(row.load)}</td>
                    <td className={TD}>{row.load === null ? "—" : LOAD_LEVEL_LABEL[loadLevel(row.load)!]}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.insideMinutes)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.capacityMinutes)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.outsideMinutes)}</td>
                    <td className={cn(TD, "text-right")}>{row.conflicts}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{row.leaveDays} hari</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.awayMinutes)}</td>
                    {previous && (
                      <>
                        <td className={cn(TD, "text-right")}>{formatLoad(previousOf(row.id))}</td>
                        <td className={cn(TD, "text-right whitespace-nowrap")}>{signedChange(loadChange(row.load, previousOf(row.id)))}</td>
                      </>
                    )}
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
 * Jam kosong = jam kerja tersedia yang belum terisi agenda, terbanyak di atas (siapa yang masih bisa diberi pekerjaan).
 * Periode yang memuat hari ini dihitung mulai hari ini; periode lain satu periode penuh.
 */
export function FreeChart({ rows, ahead }: { rows: Workload["loads"]; ahead: Workload["ahead"] }) {
  const fromToday = ahead === "partial";
  const freeOf = (row: Workload["loads"][number]) => (fromToday ? row.aheadFreeMinutes : row.freeMinutes);
  const capacityOf = (row: Workload["loads"][number]) => (fromToday ? row.aheadCapacityMinutes : row.capacityMinutes);
  const sorted = [...rows].sort((a, b) => freeOf(b) - freeOf(a) || a.name.localeCompare(b.name, "id"));
  const max = Math.max(1, ...sorted.map(freeOf));
  const title = fromToday ? "Jam kosong mulai hari ini" : "Jam kosong";
  return (
    <section className={CARD} aria-label={title}>
      <h2 className="mb-3 text-[19px] font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">Belum ada akun Engineer aktif.</p>
      ) : (
        <>
          <ul>
            {sorted.map((row) => (
              <BarRow
                key={row.id}
                label={row.name}
                value={freeOf(row)}
                valueLabel={formatHours(freeOf(row))}
                details={[
                  capacityOf(row) === 0 ? "Tidak ada jam kerja tersedia" : `${hoursNumber(freeOf(row))} dari ${formatHours(capacityOf(row))} kerja belum terisi`,
                  ...(fromToday ? [`Satu periode: ${formatHours(row.freeMinutes)} kosong`] : []),
                ]}
              >
                {freeOf(row) > 0 && <span className="h-4 rounded-r-[4px] bg-brand-mid" style={{ width: widthOf(freeOf(row), max) }} />}
              </BarRow>
            ))}
          </ul>
          <TableView>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Engineer</th>
                  {fromToday && <th className={cn(TH, "text-right")}>Kosong mulai hari ini</th>}
                  <th className={cn(TH, "text-right")}>Kosong satu periode</th>
                  <th className={cn(TH, "text-right")}>Jam kerja</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {sorted.map((row) => (
                  <tr key={row.id}>
                    <td className={TD}>{row.name}</td>
                    {fromToday && <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.aheadFreeMinutes)}</td>}
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.freeMinutes)}</td>
                    <td className={cn(TD, "text-right whitespace-nowrap")}>{formatHours(row.capacityMinutes)}</td>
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

/** Warna porsi kategori: makin gelap makin besar (satu warna, tanpa warna per kategori). */
function shareClass(share: number): string {
  if (share >= 0.5) return "bg-brand font-semibold text-white";
  if (share >= 0.25) return "bg-brand-mid text-ink";
  if (share >= 0.1) return "bg-brand-pale text-ink";
  return "bg-brand-tint text-ink";
}

/**
 * Komposisi kategori per engineer (Tahap C, 2026-12-22): porsi jam agenda tiap engineer per kategori (% dari jam agenda
 * engineer itu), jadi engineer dengan jam sedikit tetap bisa dibandingkan; jamnya saat hover & di tabel jam.
 */
export function CategoryMix({ totals, rows }: { totals: Workload["categoryTotals"]; rows: Workload["loads"] }) {
  const shown = totals.filter((category) => category.minutes > 0);
  const lines = [
    { id: "gabungan", name: "Gabungan", byCategory: Object.fromEntries(totals.map((category) => [category.key, category.minutes])) as Record<string, number>, team: true },
    ...rows.map((row) => ({ id: row.id, name: row.name, byCategory: row.byCategory, team: false })),
  ];
  const totalOf = (line: (typeof lines)[number]) => shown.reduce((sum, category) => sum + (line.byCategory[category.key] ?? 0), 0);
  return (
    <section className={CARD} aria-labelledby="komposisi-kategori">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 id="komposisi-kategori" className="text-[19px] font-semibold">
          Komposisi kategori per engineer
        </h2>
        <Legend
          items={[
            { label: "< 10%", className: "bg-brand-tint" },
            { label: "10–24%", className: "bg-brand-pale" },
            { label: "25–49%", className: "bg-brand-mid" },
            { label: "≥ 50%", className: "bg-brand" },
          ]}
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tidak ada agenda di periode ini.</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <caption className="sr-only">Porsi jam agenda tiap engineer per kategori</caption>
              <thead className="text-left text-xs text-muted-foreground uppercase">
                <tr>
                  <th className={TH}>Engineer</th>
                  {shown.map((category) => (
                    <th key={category.key} className={cn(TH, "text-center")}>
                      {category.name}
                    </th>
                  ))}
                  <th className={cn(TH, "text-right")} title="Semua jam agenda; yang bertumpuk dihitung sekali">
                    Jam agenda
                  </th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {lines.map((line) => {
                  const total = totalOf(line);
                  return (
                    <tr key={line.id} className={cn(line.team && "border-b border-border")}>
                      <td className={cn(TD, "whitespace-nowrap", line.team && "font-semibold")}>{line.name}</td>
                      {shown.map((category) => {
                        const minutes = line.byCategory[category.key] ?? 0;
                        const share = total > 0 ? minutes / total : 0;
                        return (
                          <td key={category.key} className="p-0.5">
                            {minutes > 0 ? (
                              <span className={cn("block rounded-[4px] px-2 py-1 text-center", shareClass(share))} title={`${category.name}: ${formatHours(minutes)}`}>
                                {Math.round(share * 100)}%
                              </span>
                            ) : (
                              <span className="block px-2 py-1 text-center text-muted-foreground">—</span>
                            )}
                          </td>
                        );
                      })}
                      <td className={cn(TD, "text-right whitespace-nowrap", line.team && "font-semibold")}>{formatHours(total)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TableView label="Lihat jam">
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
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td className={cn(TD, "whitespace-nowrap", line.team && "font-semibold")}>{line.name}</td>
                    {shown.map((category) => (
                      <td key={category.key} className={cn(TD, "text-right whitespace-nowrap", !line.byCategory[category.key] && "text-muted-foreground")}>
                        {formatHours(line.byCategory[category.key] ?? 0)}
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
