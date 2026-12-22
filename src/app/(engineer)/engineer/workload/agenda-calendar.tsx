// Kalender agenda Workload (Tahap 2, 2026-12-17). Server component. Minggu: tujuh kolom berisi semua agenda (bertumpuk di
// HP). Bulan / kuartal / rentang: grid tanggal (≥ 640 px, hiasan visual) + daftar agenda per tanggal (HP & pembaca layar),
// sama seperti kalender cuti.
import Link from "next/link";
import { formatTime } from "@/lib/format";
import type { Workload, WorkloadEntry } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import { dateRange, gridDayLabel, jakartaIso } from "@/lib/workload";

// Bukan impor dari engineer-charts.tsx: konstanta dari modul "use client" tidak bisa dipakai di server component.
const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const WEEKDAYS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
const shortDate = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const longDate = new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
const isWeekend = (day: string) => weekdayOf(day) === 0 || weekdayOf(day) === 6;

/** Jam agenda di tanggal ini; agenda berjam yang melewati tengah malam dipotong per hari. */
function timeOn(entry: WorkloadEntry, day: string): string {
  if (entry.allDay) return "Seharian";
  const startsToday = jakartaIso(Date.parse(entry.start)) === day;
  const endsToday = jakartaIso(Math.max(Date.parse(entry.start), Date.parse(entry.end) - 1)) === day;
  return `${startsToday ? formatTime(entry.start) : "00:00"}–${endsToday ? formatTime(entry.end) : "24:00"}`;
}

const notes = (entry: WorkloadEntry) =>
  [entry.category, entry.kind === "away" && "Di luar kantor", entry.kind === "free" && "Bebas, tidak dihitung", entry.declined.length > 0 && `Menolak: ${entry.declined.join(", ")}`].filter(
    (note): note is string => Boolean(note),
  );

const tooltip = (entry: WorkloadEntry, day: string) =>
  [`${timeOn(entry, day)} ${entry.title}`, entry.owners.length ? entry.owners.join(", ") : "Tanpa pemilik", entry.calendarName, ...notes(entry)].join("\n");

function byDay(entries: WorkloadEntry[], days: string[]): Map<string, WorkloadEntry[]> {
  const map = new Map<string, WorkloadEntry[]>(days.map((day) => [day, []]));
  for (const entry of entries) for (const day of entry.dates) map.get(day)?.push(entry);
  // Seharian dulu, lalu menurut jam mulai.
  for (const list of map.values()) list.sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.localeCompare(b.start));
  return map;
}

/** Satu agenda lengkap: jam, judul, pemilik, kategori. */
function EntryCard({ entry, day }: { entry: WorkloadEntry; day: string }) {
  return (
    <li
      className={cn("min-w-0 rounded-lg border-l-4 bg-panel px-2.5 py-1.5 text-xs", entry.kind === "free" && "bg-transparent shadow-[inset_0_0_0_1px_var(--line)]")}
      style={{ borderLeftColor: entry.color ?? "var(--ink-3)" }}
    >
      <p className="font-semibold tabular-nums">{timeOn(entry, day)}</p>
      <p className={cn("break-words", entry.kind === "free" ? "text-ink-2" : "text-ink")}>{entry.title}</p>
      <p className={cn("break-words", entry.owners.length ? "text-ink-2" : "font-semibold text-warning")}>{entry.owners.length ? entry.owners.join(", ") : "Tanpa pemilik"}</p>
      {notes(entry).length > 0 && <p className="break-words text-muted-foreground">{notes(entry).join(" · ")}</p>}
    </li>
  );
}

function DayNotes({ holiday, leaves }: { holiday?: string; leaves?: string[] }) {
  return (
    <>
      {holiday && <p className="text-xs font-semibold text-danger">{holiday}</p>}
      {leaves && leaves.length > 0 && <p className="text-xs text-brand-deep">Cuti: {leaves.join(", ")}</p>}
    </>
  );
}

export function AgendaCalendar({ data, weekHref }: { data: Workload; weekHref: (day: string) => string }) {
  const { period, today, holidays, leaves } = data;
  const gridDays = dateRange(period.gridFrom, period.gridTo);
  const entries = byDay(data.entries, gridDays);

  if (period.view === "minggu") {
    return (
      <section className={CARD} aria-label="Agenda minggu ini">
        <ol className="grid gap-3 lg:grid-cols-7">
          {gridDays.map((day) => {
            const list = entries.get(day) ?? [];
            return (
              <li
                key={day}
                aria-current={day === today ? "date" : undefined}
                className={cn(
                  "flex min-w-0 flex-col gap-2 rounded-xl border border-border p-2.5",
                  isWeekend(day) && "bg-muted/50",
                  holidays[day] && "border-danger/40 bg-danger-soft",
                  day === today && "ring-2 ring-primary",
                )}
              >
                <h3 className="text-sm font-semibold">
                  {WEEKDAYS[weekdayOf(day)]} {shortDate.format(new Date(`${day}T00:00:00Z`))}
                </h3>
                <DayNotes holiday={holidays[day]} leaves={leaves[day]} />
                {list.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Tidak ada agenda</p>
                ) : (
                  <ul className="flex flex-col gap-1.5">
                    {list.map((entry) => (
                      <EntryCard key={entry.id} entry={entry} day={day} />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    );
  }

  const agendaDays = period.days.filter((day) => (entries.get(day)?.length ?? 0) > 0 || holidays[day] || leaves[day]);
  // Lebih dari satu bulan (kuartal / rentang): tanggal 1 dan sel pertama memuat nama bulan.
  const manyMonths = period.gridFrom.slice(0, 7) !== period.gridTo.slice(0, 7) && period.view !== "bulan";
  return (
    <section className={cn(CARD, "flex flex-col gap-4")} aria-label={period.view === "bulan" ? "Agenda bulan ini" : "Agenda periode ini"}>
      {/* Daftar agenda: terlihat di HP, dibacakan pembaca layar di semua ukuran. */}
      <div className="flex flex-col gap-2 sm:sr-only">
        {agendaDays.length === 0 ? (
          <p className="text-sm text-muted-foreground">Tidak ada agenda di periode ini.</p>
        ) : (
          <ol className="flex flex-col gap-3">
            {agendaDays.map((day) => (
              <li key={day} aria-current={day === today ? "date" : undefined} className="flex flex-col gap-1.5">
                <Link href={weekHref(day)} scroll={false} className="text-sm font-bold text-ink first-letter:uppercase hover:underline">
                  {longDate.format(new Date(`${day}T00:00:00Z`))}
                </Link>
                <DayNotes holiday={holidays[day]} leaves={leaves[day]} />
                <ul className="flex flex-col gap-1.5">
                  {(entries.get(day) ?? []).map((entry) => (
                    <EntryCard key={entry.id} entry={entry} day={day} />
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </div>

      {/* Grid bulan (≥ 640 px). Isinya sama dengan daftar di atas, jadi disembunyikan dari pembaca layar. */}
      <div className="hidden grid-cols-7 gap-1 text-xs sm:grid" aria-hidden>
        {[1, 2, 3, 4, 5, 6, 0].map((weekday) => (
          <div key={weekday} className="px-1 pb-1 text-center font-semibold text-muted-foreground">
            {WEEKDAYS[weekday]}
          </div>
        ))}
        {gridDays.map((day) => {
          const list = entries.get(day) ?? [];
          const inPeriod = day >= period.from && day <= period.to;
          return (
            <div
              key={day}
              className={cn(
                "flex min-h-24 min-w-0 flex-col gap-0.5 rounded-lg border border-border p-1.5",
                !inPeriod && "border-dashed text-mute",
                isWeekend(day) && "bg-muted/50",
                holidays[day] && "border-danger/40 bg-danger-soft",
                day === today && "ring-2 ring-primary",
              )}
            >
              <Link href={weekHref(day)} scroll={false} tabIndex={-1} className={cn("w-fit font-semibold tabular-nums hover:underline", holidays[day] && "text-danger")}>
                {gridDayLabel(day, manyMonths && (day.endsWith("-01") || day === period.gridFrom))}
              </Link>
              {holidays[day] && <span className="line-clamp-1 leading-tight text-danger">{holidays[day]}</span>}
              {leaves[day] && <span className="truncate leading-tight text-brand-deep">Cuti: {leaves[day].join(", ")}</span>}
              {list.slice(0, 3).map((entry) => (
                <span
                  key={entry.id}
                  title={tooltip(entry, day)}
                  className={cn("truncate rounded border-l-[3px] bg-panel px-1 py-0.5 leading-tight", entry.kind === "free" && "bg-transparent text-ink-2")}
                  style={{ borderLeftColor: entry.color ?? "var(--ink-3)" }}
                >
                  {entry.allDay ? "" : `${timeOn(entry, day).slice(0, 5)} `}
                  {entry.title}
                </span>
              ))}
              {/* Hover = agenda yang tersembunyi (Sabtu & Minggu rata kanan supaya tidak terpotong); klik = tampilan Minggu. */}
              {list.length > 3 && (
                <span className="group relative w-fit">
                  <Link href={weekHref(day)} scroll={false} tabIndex={-1} className="text-muted-foreground hover:underline">
                    +{list.length - 3} lainnya
                  </Link>
                  <span
                    className={cn(
                      "pointer-events-none absolute top-full z-10 mt-1 hidden w-60 flex-col gap-1.5 rounded-xl bg-ink px-3 py-2 text-white shadow-lg group-hover:flex",
                      isWeekend(day) ? "right-0" : "left-0",
                    )}
                  >
                    {list.slice(3).map((entry) => (
                      <span key={entry.id} className="flex flex-col">
                        <span className="font-semibold tabular-nums">{timeOn(entry, day)}</span>
                        <span className="break-words">{entry.title}</span>
                        <span className="break-words text-white/70">{entry.owners.length ? entry.owners.join(", ") : "Tanpa pemilik"}</span>
                      </span>
                    ))}
                  </span>
                </span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
