// Perhitungan Workload Engineer murni (tanpa database), Tahap 2 (2026-12-17). Agenda Google Calendar yang disalin worker
// (`WorkloadEvent`) → pemilik, kategori, dan beban tiap engineer dalam satu periode (minggu / bulan).
//
// Aturan hitung:
// - Jam kerja tersedia = jam masuk s.d. jam pulang (Setting Absensi) di hari kerja (Senin–Jumat, bukan libur), dikurangi
//   hari cuti yang disetujui dan agenda "Di luar kantor".
// - Beban = jam agenda di dalam jam kerja tersedia ÷ jam kerja tersedia. Agenda yang bertumpuk dihitung sekali.
// - Agenda seharian dihitung sepanjang jam kerja, hanya di hari kerja yang bukan cuti. Penanda "Bebas" tidak berlaku untuknya
//   (di Google agenda seharian otomatis bertanda Bebas).
// - Tidak dihitung: agenda berjam bertanda "Bebas", penanda lokasi kerja & ulang tahun (tidak ditampilkan), dan tamu yang
//   menolak undangan.
import type { CalendarOwnerRule } from "@/generated/prisma/enums";
import { isWorkday, type WorkHours } from "@/lib/attendance";
import { addDays } from "@/lib/leave";

export const WORKLOAD_VIEWS = ["minggu", "bulan"] as const;
export type WorkloadView = (typeof WORKLOAD_VIEWS)[number];

export const isWorkloadView = (value: unknown): value is WorkloadView => typeof value === "string" && (WORKLOAD_VIEWS as readonly string[]).includes(value);

/** Tanggal `YYYY-MM-DD` yang benar-benar ada (mis. bukan 2026-02-30), tahun 2000–2100. */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const date = new Date(`${value}T00:00:00Z`);
  return year >= 2000 && year <= 2100 && !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const DAY_MS = 86_400_000;

/** 00:00 WIB tanggal ini, dalam milidetik (Jakarta tanpa DST, selalu +07:00). */
export const dayStartMs = (iso: string) => Date.parse(`${iso}T00:00:00+07:00`);
const timeMs = (iso: string, time: string) => Date.parse(`${iso}T${time}:00+07:00`);
/** Tanggal WIB dari milidetik. */
export const jakartaIso = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 10);

export function dateRange(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** Senin di minggu tanggal ini. */
export function weekStart(iso: string): string {
  return addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
}

function shiftMonth(firstOfMonth: string, delta: number): string {
  const [year, month] = firstOfMonth.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + delta, 1)).toISOString().slice(0, 10);
}

export type WorkloadPeriod = {
  view: WorkloadView;
  /** Hari pertama & terakhir yang dihitung (inklusif). */
  from: string;
  to: string;
  days: string[];
  /** Kalender bulan: dari Senin minggu pertama s.d. Minggu minggu terakhir. Minggu: sama dengan from–to. */
  gridFrom: string;
  gridTo: string;
  prev: string;
  next: string;
};

/** Periode yang memuat tanggal `anchor`: minggu Senin–Minggu, atau bulan kalender. */
export function workloadPeriod(view: WorkloadView, anchor: string): WorkloadPeriod {
  if (view === "minggu") {
    const from = weekStart(anchor);
    const to = addDays(from, 6);
    return { view, from, to, days: dateRange(from, to), gridFrom: from, gridTo: to, prev: addDays(from, -7), next: addDays(from, 7) };
  }
  const from = `${anchor.slice(0, 7)}-01`;
  const to = addDays(shiftMonth(from, 1), -1);
  return { view, from, to, days: dateRange(from, to), gridFrom: weekStart(from), gridTo: addDays(weekStart(to), 6), prev: shiftMonth(from, -1), next: shiftMonth(from, 1) };
}

/** Warna agenda Google Calendar (colorId), urut seperti pilihan warna di Google; nama mengikuti Google Calendar berbahasa Indonesia. */
export const GOOGLE_COLOR_IDS = ["11", "4", "6", "5", "2", "10", "7", "9", "1", "3", "8"] as const;
export type GoogleColorId = (typeof GOOGLE_COLOR_IDS)[number];
export const GOOGLE_EVENT_COLORS: Record<GoogleColorId, { label: string; hex: string }> = {
  "11": { label: "Tomat", hex: "#d50000" },
  "4": { label: "Flamingo", hex: "#e67c73" },
  "6": { label: "Jeruk keprok", hex: "#f4511e" },
  "5": { label: "Pisang", hex: "#f6bf26" },
  "2": { label: "Sage", hex: "#33b679" },
  "10": { label: "Kemangi", hex: "#0b8043" },
  "7": { label: "Merak", hex: "#039be5" },
  "9": { label: "Blueberry", hex: "#3f51b5" },
  "1": { label: "Lavender", hex: "#7986cb" },
  "3": { label: "Anggur", hex: "#8e24aa" },
  "8": { label: "Grafit", hex: "#616161" },
};
export const isGoogleColorId = (value: unknown): value is GoogleColorId => typeof value === "string" && (GOOGLE_COLOR_IDS as readonly string[]).includes(value);

/** work = dihitung beban; away = "Di luar kantor" (mengurangi jam kerja tersedia); free = bertanda Bebas (ditampilkan saja). */
export type EventKind = "work" | "away" | "free";

/** Penanda lokasi kerja & ulang tahun tidak ditampilkan sama sekali. */
const HIDDEN_EVENT_TYPES = new Set(["workingLocation", "birthday"]);

export function eventKind(event: { eventType: string; busy: boolean; allDay: boolean }): EventKind | null {
  if (HIDDEN_EVENT_TYPES.has(event.eventType)) return null;
  if (event.eventType === "outOfOffice") return "away";
  return event.allDay || event.busy ? "work" : "free";
}

export type Attendee = { email: string; response: string };

/** Kolom `WorkloadEvent.attendees` (Json) → daftar tamu; isi yang tidak sesuai bentuknya diabaikan. */
export function parseAttendees(value: unknown): Attendee[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) =>
    item && typeof item === "object" && typeof (item as Attendee).email === "string" && typeof (item as Attendee).response === "string"
      ? [{ email: (item as Attendee).email.toLowerCase(), response: (item as Attendee).response }]
      : [],
  );
}

export type EngineerRef = { id: string; email: string; name: string };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (phrase: string) => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(phrase).replace(/ /g, "\\s+")}($|[^\\p{L}\\p{N}])`, "iu");

export type OwnerContext = {
  idByEmail: Map<string, string>;
  engineerIds: Set<string>;
  /** Nama lengkap, dan nama depan bila tidak dipakai engineer lain (≥ 3 huruf), sebagai kata utuh. */
  titlePatterns: { id: string; patterns: RegExp[] }[];
};

export function ownerContext(engineers: EngineerRef[]): OwnerContext {
  const normalize = (name: string) => name.trim().toLowerCase().replace(/\s+/g, " ");
  const firstName = (name: string) => normalize(name).split(" ")[0] ?? "";
  const firstNameCount = new Map<string, number>();
  for (const engineer of engineers) firstNameCount.set(firstName(engineer.name), (firstNameCount.get(firstName(engineer.name)) ?? 0) + 1);
  return {
    idByEmail: new Map(engineers.map((engineer) => [engineer.email.toLowerCase(), engineer.id])),
    engineerIds: new Set(engineers.map((engineer) => engineer.id)),
    titlePatterns: engineers.map((engineer) => {
      const full = normalize(engineer.name);
      const first = firstName(engineer.name);
      const phrases = first.length >= 3 && first !== full && firstNameCount.get(first) === 1 ? [full, first] : [full];
      return { id: engineer.id, patterns: phrases.filter(Boolean).map(wordPattern) };
    }),
  };
}

/**
 * Pemilik agenda menurut aturan kalendernya. Hanya engineer aktif. `declined` = engineer yang menolak undangan (tidak
 * dihitung). Aturan "Tamu": agenda tanpa tamu engineer sama sekali menjadi milik pembuatnya.
 */
export function resolveOwners(
  event: { title: string | null; creatorEmail: string | null; attendees: Attendee[] },
  calendar: { ownerRule: CalendarOwnerRule; ownerUserId: string | null },
  context: OwnerContext,
): { owners: string[]; declined: string[] } {
  const creator = event.creatorEmail ? context.idByEmail.get(event.creatorEmail.toLowerCase()) : undefined;
  switch (calendar.ownerRule) {
    case "FIXED":
      return { owners: calendar.ownerUserId && context.engineerIds.has(calendar.ownerUserId) ? [calendar.ownerUserId] : [], declined: [] };
    case "CREATOR":
      return { owners: creator ? [creator] : [], declined: [] };
    case "TITLE": {
      const title = event.title ?? "";
      return { owners: title ? context.titlePatterns.filter((item) => item.patterns.some((pattern) => pattern.test(title))).map((item) => item.id) : [], declined: [] };
    }
    case "ATTENDEES": {
      const owners = new Set<string>();
      const declined = new Set<string>();
      for (const attendee of event.attendees) {
        const id = context.idByEmail.get(attendee.email);
        if (id) (attendee.response === "declined" ? declined : owners).add(id);
      }
      if (owners.size === 0 && declined.size === 0 && creator) owners.add(creator);
      return { owners: [...owners], declined: [...declined].filter((id) => !owners.has(id)) };
    }
  }
}

export type CategoryRule = { id: string; keywords: string[]; colorIds: string[] };
export type CategoryMatcher = { id: string; colorIds: string[]; patterns: RegExp[] };

/** Kunci "Tanpa kategori" (filter `?kategori=` & rekap per kategori). */
export const UNCATEGORIZED = "tanpa";

/** Kata kategori → pola kata utuh (2026-12-21, keputusan user; sama dengan nama engineer di judul). Disusun sekali per halaman. */
export function categoryMatchers(categories: CategoryRule[]): CategoryMatcher[] {
  return categories.map((category) => ({
    id: category.id,
    colorIds: category.colorIds,
    patterns: category.keywords.map((keyword) => keyword.trim().replace(/\s+/g, " ")).filter(Boolean).map(wordPattern),
  }));
}

/**
 * Kategori pertama yang cocok (daftar sudah urut): warna agenda, atau kata di judul sebagai kata utuh tanpa beda huruf
 * besar/kecil ("poc" cocok dengan "PoC - Bank X", tidak dengan "Pocari").
 */
export function categorize(event: { title: string | null; colorId: string | null }, matchers: CategoryMatcher[]): string | null {
  const title = event.title ?? "";
  for (const matcher of matchers) {
    if (event.colorId && matcher.colorIds.includes(event.colorId)) return matcher.id;
    if (title && matcher.patterns.some((pattern) => pattern.test(title))) return matcher.id;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------------
// Beban per engineer

type Span = [number, number];

/** Gabungkan rentang yang bertumpuk / bersambung; hasil urut. */
function merge(spans: Span[]): Span[] {
  const sorted = spans.filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0]);
  const out: Span[] = [];
  for (const [start, end] of sorted) {
    const last = out[out.length - 1];
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** Irisan dua daftar rentang yang sudah digabung. */
function intersect(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const start = Math.max(a[i][0], b[j][0]);
    const end = Math.min(a[i][1], b[j][1]);
    if (start < end) out.push([start, end]);
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return out;
}

/** `a` dikurangi `b` (keduanya sudah digabung). */
function subtract(a: Span[], b: Span[]): Span[] {
  const out: Span[] = [];
  let j = 0;
  for (const [spanStart, end] of a) {
    let start = spanStart;
    while (j < b.length && b[j][1] <= start) j++;
    for (let k = j; k < b.length && b[k][0] < end && start < end; k++) {
      if (b[k][0] > start) out.push([start, b[k][0]]);
      start = Math.max(start, b[k][1]);
    }
    if (start < end) out.push([start, end]);
  }
  return out;
}

const totalMs = (spans: Span[]) => spans.reduce((sum, [start, end]) => sum + (end - start), 0);
const toMinutes = (ms: number) => Math.round(ms / 60_000);

export type LoadItem = { start: number; end: number; allDay: boolean; kind: "work" | "away"; categoryId: string | null };

export type PersonLoad = {
  /** Hari kerja di periode (Senin–Jumat, bukan libur). */
  workdays: number;
  /** Hari kerja yang cuti (disetujui). */
  leaveDays: number;
  /** Jam kerja tersedia, menit: hari kerja bukan cuti, dikurangi "Di luar kantor". */
  capacityMinutes: number;
  /** Jam kerja yang tertutup agenda "Di luar kantor". */
  awayMinutes: number;
  /** Agenda di dalam jam kerja tersedia (bertumpuk dihitung sekali). */
  insideMinutes: number;
  /** Agenda di luar jam kerja: malam, akhir pekan, libur, atau saat cuti. */
  outsideMinutes: number;
  /** Agenda berjam yang bertumpuk dengan agenda berjam lain. */
  conflicts: number;
  /** Agenda yang dihitung. */
  events: number;
  /** Menit agenda per kategori (null = tanpa kategori); jumlahnya = semua jam agenda, tumpukan dihitung sekali. */
  byCategory: Map<string | null, number>;
  /** insideMinutes ÷ capacityMinutes; null bila tidak ada jam kerja tersedia. */
  load: number | null;
};

/** Beban satu engineer dalam periode `days`. */
export function computeLoad(input: { days: string[]; holidays: ReadonlySet<string>; leaveDays: ReadonlySet<string>; hours: WorkHours; items: LoadItem[] }): PersonLoad {
  const { days, holidays, leaveDays, hours, items } = input;
  const periodStart = dayStartMs(days[0]);
  const periodEnd = dayStartMs(days[days.length - 1]) + DAY_MS;
  const workdays = days.filter((day) => isWorkday(day, holidays));
  const available = new Set(workdays.filter((day) => !leaveDays.has(day)));
  const window = (day: string): Span => [timeMs(day, hours.workStart), timeMs(day, hours.workEnd)];
  const windows = merge([...available].map(window));

  /** Rentang yang dipakai satu agenda di periode ini. */
  const spansOf = (item: LoadItem): Span[] => {
    if (!item.allDay) return [[Math.max(item.start, periodStart), Math.min(item.end, periodEnd)]];
    const first = jakartaIso(Math.max(item.start, periodStart));
    const last = jakartaIso(Math.min(item.end, periodEnd) - 1);
    return first > last ? [] : dateRange(first, last).filter((day) => available.has(day)).map(window);
  };

  const pieces = items.flatMap((item, order) => spansOf(item).map(([start, end]) => ({ start, end, order, item })).filter((piece) => piece.end > piece.start));
  const work = pieces.filter((piece) => piece.item.kind === "work");
  const away = merge(pieces.filter((piece) => piece.item.kind === "away").map((piece): Span => [piece.start, piece.end]));
  const scheduled = merge(work.map((piece): Span => [piece.start, piece.end]));
  const awayInWindows = intersect(windows, away);
  const capacity = totalMs(windows) - totalMs(awayInWindows);
  const inside = totalMs(intersect(scheduled, subtract(windows, away)));
  const outside = totalMs(scheduled) - totalMs(intersect(scheduled, windows));

  // Bentrok: agenda berjam (bukan seharian) yang bertumpuk dengan agenda berjam lain.
  const timed = work.filter((piece) => !piece.item.allDay).sort((a, b) => a.start - b.start);
  const clashing = new Set<number>();
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length && timed[j].start < timed[i].end; j++) {
      clashing.add(timed[i].order);
      clashing.add(timed[j].order);
    }
  }

  // Per kategori: setiap potongan waktu milik agenda yang mulai paling awal di potongan itu, jadi tumpukan dihitung sekali.
  const byCategory = new Map<string | null, number>();
  const bounds = [...new Set(work.flatMap((piece) => [piece.start, piece.end]))].sort((a, b) => a - b);
  for (let index = 0; index < bounds.length - 1; index++) {
    const [start, end] = [bounds[index], bounds[index + 1]];
    let owner: (typeof work)[number] | undefined;
    for (const piece of work) {
      if (piece.start <= start && piece.end >= end && (!owner || piece.start < owner.start)) owner = piece;
    }
    if (owner) byCategory.set(owner.item.categoryId, (byCategory.get(owner.item.categoryId) ?? 0) + toMinutes(end - start));
  }

  return {
    workdays: workdays.length,
    leaveDays: workdays.length - available.size,
    capacityMinutes: toMinutes(capacity),
    awayMinutes: toMinutes(totalMs(awayInWindows)),
    insideMinutes: toMinutes(inside),
    outsideMinutes: toMinutes(outside),
    conflicts: clashing.size,
    events: new Set(work.map((piece) => piece.order)).size,
    byCategory,
    load: capacity > 0 ? inside / capacity : null,
  };
}

const hoursFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

/** Menit → "12,5 jam". */
export function formatHours(minutes: number): string {
  return `${hoursFormat.format(minutes / 60)} jam`;
}

/** Beban → "85%" (dibulatkan); null → "—". */
export function formatLoad(load: number | null): string {
  return load === null ? "—" : `${Math.round(load * 100)}%`;
}
