// Teks tampilan planning overtime (2026-11-30) — dipakai halaman, antrian approval & email (aman di client).
import { daysBetween } from "./demo-loan";
import { formatDate, toJakartaIsoDate } from "./format";

type PlanPeriod = { startDate: Date | string; endDate: Date | string; startTime: string; endTime: string };

const iso = (value: Date | string) => (typeof value === "string" ? value : toJakartaIsoDate(value));
const short = (value: string) => formatDate(`${value}T00:00:00Z`, "short");

/** "19:00–23:00" / "22:00–02:00 (+1 hari)" — jam selesai lebih kecil dari jam mulai = lewat tengah malam. */
export function planTimeLabel(startTime: string, endTime: string): string {
  return `${startTime}–${endTime}${endTime < startTime ? " (+1 hari)" : ""}`;
}

/** "6 Des 2026" / "6 Des 2026 – 7 Des 2026 (2 hari)". */
export function planDatesLabel(plan: Pick<PlanPeriod, "startDate" | "endDate">): string {
  const [start, end] = [iso(plan.startDate), iso(plan.endDate)];
  return start === end ? short(start) : `${short(start)} – ${short(end)} (${daysBetween(start, end) + 1} hari)`;
}

/** "6 Des 2026 – 7 Des 2026 (2 hari) · 08:00–17:00". */
export function planPeriodLabel(plan: PlanPeriod): string {
  return `${planDatesLabel(plan)} · ${planTimeLabel(plan.startTime, plan.endTime)}`;
}

/** Tanggal (YYYY-MM-DD) masuk rentang planning. */
export function planCovers(plan: Pick<PlanPeriod, "startDate" | "endDate">, date: string): boolean {
  return iso(plan.startDate) <= date && date <= iso(plan.endDate);
}
