// Perhitungan Workload Engineer murni (tanpa database), Tahap 2 (2026-12-17). Agenda Google Calendar yang disalin worker
// (`WorkloadEvent`) → pemilik, kategori, dan beban tiap engineer dalam satu periode (minggu / bulan / kuartal / rentang bebas).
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

/** Tampilan periode. Kuartal & rentang bebas (2026-12-22, alat analisis). */
export const WORKLOAD_VIEWS = ["minggu", "bulan", "kuartal", "rentang"] as const;
export type WorkloadView = (typeof WORKLOAD_VIEWS)[number];
export const WORKLOAD_VIEW_LABEL: Record<WorkloadView, string> = { minggu: "Minggu", bulan: "Bulan", kuartal: "Kuartal", rentang: "Rentang" };
/** Rentang bebas paling panjang (± 6 bulan, keputusan user 2026-12-22). */
export const MAX_RANGE_DAYS = 183;

/** Periode ekspor Excel (Tahap C, 2026-12-22): tampilan halaman + Tahun; rentang bebas paling panjang 1 tahun. */
export const EXPORT_PERIODS = ["minggu", "bulan", "kuartal", "tahun", "rentang"] as const;
export type ExportPeriod = (typeof EXPORT_PERIODS)[number];
export const EXPORT_PERIOD_LABEL: Record<ExportPeriod, string> = { minggu: "Minggu", bulan: "Bulan", kuartal: "Kuartal", tahun: "Tahun", rentang: "Rentang" };
export const isExportPeriod = (value: unknown): value is ExportPeriod => typeof value === "string" && (EXPORT_PERIODS as readonly string[]).includes(value);
export const MAX_EXPORT_DAYS = 366;
/** Periode tetap (bukan rentang bebas). */
export type FixedPeriod = Exclude<ExportPeriod, "rentang">;
/** Pembanding = periode tepat sebelumnya (Tahap C, keputusan user 2026-12-22). */
export const PREVIOUS_LABEL: Record<ExportPeriod, string> = {
  minggu: "minggu sebelumnya",
  bulan: "bulan sebelumnya",
  kuartal: "kuartal sebelumnya",
  tahun: "tahun sebelumnya",
  rentang: "rentang sebelumnya",
};

/**
 * Tingkat beban (keputusan user 2026-12-22): ringan < 50%, normal 50–100%, berlebih > 100%. `null` = tidak ada jam kerja
 * tersedia di periode itu (mis. cuti penuh).
 */
export const LOAD_LIGHT = 0.5;
export type LoadLevel = "ringan" | "normal" | "berlebih";
export const LOAD_LEVEL_LABEL: Record<LoadLevel, string> = { ringan: "Ringan", normal: "Normal", berlebih: "Berlebih" };
export function loadLevel(load: number | null): LoadLevel | null {
  if (load === null) return null;
  if (load > 1) return "berlebih";
  return load < LOAD_LIGHT ? "ringan" : "normal";
}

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
  view: ExportPeriod;
  /** Hari pertama & terakhir yang dihitung (inklusif). */
  from: string;
  to: string;
  days: string[];
  /** Kalender: dari Senin minggu pertama s.d. Minggu minggu terakhir. Minggu: sama dengan from–to. */
  gridFrom: string;
  gridTo: string;
  /** Periode sebelum / sesudahnya: tanggal acuan (minggu / bulan / kuartal) atau awal–akhir rentang yang digeser sepanjang rentang. */
  prev: { from: string; to: string };
  next: { from: string; to: string };
  /** Rentang bebas dipotong ke `MAX_RANGE_DAYS`. */
  clamped: boolean;
};

const weekGrid = (from: string, to: string) => ({ gridFrom: weekStart(from), gridTo: addDays(weekStart(to), 6) });
const span = (from: string, to: string) => ({ from, to });

/** Periode yang memuat tanggal `anchor`: minggu Senin–Minggu, bulan, kuartal (Jan–Mar, Apr–Jun, …), atau tahun kalender. */
export function workloadPeriod(view: FixedPeriod, anchor: string): WorkloadPeriod {
  if (view === "minggu") {
    const from = weekStart(anchor);
    const to = addDays(from, 6);
    return { view, from, to, days: dateRange(from, to), gridFrom: from, gridTo: to, prev: span(addDays(from, -7), addDays(from, -1)), next: span(addDays(from, 7), addDays(from, 13)), clamped: false };
  }
  const months = view === "tahun" ? 12 : view === "kuartal" ? 3 : 1;
  const month = Number(anchor.slice(5, 7));
  const firstMonth = view === "tahun" ? 1 : view === "kuartal" ? month - ((month - 1) % 3) : month;
  const from = `${anchor.slice(0, 4)}-${String(firstMonth).padStart(2, "0")}-01`;
  const to = addDays(shiftMonth(from, months), -1);
  const prevFrom = shiftMonth(from, -months);
  const nextFrom = shiftMonth(from, months);
  return {
    view,
    from,
    to,
    days: dateRange(from, to),
    ...weekGrid(from, to),
    prev: span(prevFrom, addDays(from, -1)),
    next: span(nextFrom, addDays(shiftMonth(nextFrom, months), -1)),
    clamped: false,
  };
}

/** Rentang bebas `from`–`to` (tertukar → dibalik), paling panjang `maxDays` hari (halaman 6 bulan, ekspor 1 tahun). */
export function workloadRange(fromInput: string, toInput: string, maxDays = MAX_RANGE_DAYS): WorkloadPeriod {
  const [from, wantedTo] = fromInput <= toInput ? [fromInput, toInput] : [toInput, fromInput];
  const limit = addDays(from, maxDays - 1);
  const to = wantedTo > limit ? limit : wantedTo;
  const length = dateRange(from, to).length;
  return {
    view: "rentang",
    from,
    to,
    days: dateRange(from, to),
    ...weekGrid(from, to),
    prev: span(addDays(from, -length), addDays(from, -1)),
    next: span(addDays(to, 1), addDays(to, length)),
    clamped: wantedTo > limit,
  };
}

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const dayMonth = (iso: string) => `${Number(iso.slice(8))} ${MONTH_SHORT[Number(iso.slice(5, 7)) - 1]}`;

/** "21 – 27 Des 2026", "28 Nov – 3 Des 2026", "Desember 2026", "Kuartal 4 2026 (Okt – Des)". */
export function periodLabel(period: Pick<WorkloadPeriod, "view" | "from" | "to">): string {
  const { view, from, to } = period;
  const year = from.slice(0, 4);
  if (view === "tahun") return `Tahun ${year}`;
  if (view === "bulan") return `${MONTH_LONG[Number(from.slice(5, 7)) - 1]} ${year}`;
  if (view === "kuartal") {
    return `Kuartal ${Math.ceil(Number(from.slice(5, 7)) / 3)} ${year} (${MONTH_SHORT[Number(from.slice(5, 7)) - 1]} – ${MONTH_SHORT[Number(to.slice(5, 7)) - 1]})`;
  }
  if (from.slice(0, 4) !== to.slice(0, 4)) return `${dayMonth(from)} ${year} – ${dayMonth(to)} ${to.slice(0, 4)}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))} – ${dayMonth(to)} ${year}`;
  return `${dayMonth(from)} – ${dayMonth(to)} ${year}`;
}

/** Tanggal pendek untuk sel kalender: "1 Jan" di tanggal 1, selain itu angkanya saja. */
export const gridDayLabel = (iso: string, withMonth: boolean) => (withMonth ? dayMonth(iso) : String(Number(iso.slice(8))));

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

/** Panjang bagian `spans` (sudah digabung & urut) yang jatuh di [start, end). */
function clipMs(spans: Span[], start: number, end: number): number {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (spans[mid][1] <= start) low = mid + 1;
    else high = mid;
  }
  let total = 0;
  for (let index = low; index < spans.length && spans[index][0] < end; index++) total += Math.min(spans[index][1], end) - Math.max(spans[index][0], start);
  return total;
}

/** Beban satu engineer di satu tanggal (bagian dari `computeLoad`, untuk peta beban, tren, & jam kosong). */
export type DayLoad = {
  day: string;
  /** Senin–Jumat, bukan libur. */
  workday: boolean;
  /** Hari kerja yang cuti (disetujui). */
  leave: boolean;
  capacityMinutes: number;
  insideMinutes: number;
  outsideMinutes: number;
  awayMinutes: number;
};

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
  /** Rincian per tanggal `days` (jumlahnya sama dengan angka periode di atas). */
  daily: DayLoad[];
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
  const free = subtract(windows, away);
  const insideSpans = intersect(scheduled, free);
  const scheduledInWindows = intersect(scheduled, windows);
  const capacity = totalMs(free);
  const inside = totalMs(insideSpans);
  const outside = totalMs(scheduled) - totalMs(scheduledInWindows);

  const daily = days.map((day): DayLoad => {
    const start = dayStartMs(day);
    const end = start + DAY_MS;
    const workday = isWorkday(day, holidays);
    return {
      day,
      workday,
      leave: workday && leaveDays.has(day),
      capacityMinutes: toMinutes(clipMs(free, start, end)),
      insideMinutes: toMinutes(clipMs(insideSpans, start, end)),
      outsideMinutes: toMinutes(clipMs(scheduled, start, end) - clipMs(scheduledInWindows, start, end)),
      awayMinutes: toMinutes(clipMs(awayInWindows, start, end)),
    };
  });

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
    daily,
  };
}

const hoursFormat = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

/** Menit → "12,5" (angka jam saja, mis. "30 dari 45 jam kerja"). */
export function hoursNumber(minutes: number): string {
  return hoursFormat.format(minutes / 60);
}

/** Menit → "12,5 jam". */
export function formatHours(minutes: number): string {
  return `${hoursNumber(minutes)} jam`;
}

/** Beban → "85%" (dibulatkan); null → "—". */
export function formatLoad(load: number | null): string {
  return load === null ? "—" : `${Math.round(load * 100)}%`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Ringkasan beberapa engineer (alat analisis, 2026-12-22)

/**
 * Jam kosong (Tahap B, 2026-12-22) = jam kerja tersedia yang belum terisi agenda (tersedia − terjadwal). "Mulai hari ini" =
 * hanya tanggal ≥ hari ini (hari ini dihitung penuh), untuk merencanakan pekerjaan baru.
 */
export type FreeTime = { freeMinutes: number; aheadCapacityMinutes: number; aheadFreeMinutes: number };

export function freeTime(load: Pick<PersonLoad, "capacityMinutes" | "insideMinutes" | "daily">, today: string): FreeTime {
  let aheadCapacityMinutes = 0;
  let aheadFreeMinutes = 0;
  for (const day of load.daily) {
    if (day.day < today) continue;
    aheadCapacityMinutes += day.capacityMinutes;
    aheadFreeMinutes += day.capacityMinutes - day.insideMinutes;
  }
  return { freeMinutes: load.capacityMinutes - load.insideMinutes, aheadCapacityMinutes, aheadFreeMinutes };
}

/** Bagian periode yang belum lewat: none = sudah lewat semua, partial = memuat hari ini, all = belum mulai. */
export type PeriodAhead = "none" | "partial" | "all";
export const periodAhead = (period: Pick<WorkloadPeriod, "from" | "to">, today: string): PeriodAhead =>
  period.to < today ? "none" : period.from >= today ? "all" : "partial";

export type LoadSummary = {
  engineers: number;
  capacityMinutes: number;
  insideMinutes: number;
  outsideMinutes: number;
  awayMinutes: number;
  conflicts: number;
  leaveDays: number;
  freeMinutes: number;
  aheadFreeMinutes: number;
  /** Beban gabungan = Σ jam terjadwal ÷ Σ jam tersedia (bukan rata-rata persen), null bila tidak ada jam tersedia. */
  load: number | null;
  /** Jumlah engineer per tingkat beban; yang tanpa jam tersedia tidak dihitung di mana pun. */
  levels: Record<LoadLevel, number>;
};

type SummableLoad = Pick<PersonLoad, "capacityMinutes" | "insideMinutes" | "outsideMinutes" | "awayMinutes" | "conflicts" | "leaveDays" | "load"> & FreeTime;

export function summarizeLoads(loads: readonly SummableLoad[]): LoadSummary {
  const sum = (pick: (load: SummableLoad) => number) => loads.reduce((total, load) => total + pick(load), 0);
  const capacityMinutes = sum((load) => load.capacityMinutes);
  const insideMinutes = sum((load) => load.insideMinutes);
  const levels: Record<LoadLevel, number> = { ringan: 0, normal: 0, berlebih: 0 };
  for (const load of loads) {
    const level = loadLevel(load.load);
    if (level) levels[level]++;
  }
  return {
    engineers: loads.length,
    capacityMinutes,
    insideMinutes,
    outsideMinutes: sum((load) => load.outsideMinutes),
    awayMinutes: sum((load) => load.awayMinutes),
    conflicts: sum((load) => load.conflicts),
    leaveDays: sum((load) => load.leaveDays),
    freeMinutes: sum((load) => load.freeMinutes),
    aheadFreeMinutes: sum((load) => load.aheadFreeMinutes),
    load: capacityMinutes > 0 ? insideMinutes / capacityMinutes : null,
    levels,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Peta beban & tren (Tahap B, 2026-12-22): periode dibagi per hari (≤ 31 hari) atau per minggu (lebih panjang).

/** Per bulan hanya untuk ekspor (Tahap C); halaman memakai per hari / per minggu (`autoTimelineUnit`). */
export const TIMELINE_UNITS = ["hari", "minggu", "bulan"] as const;
export type TimelineUnit = (typeof TIMELINE_UNITS)[number];
export const isTimelineUnit = (value: unknown): value is TimelineUnit => typeof value === "string" && (TIMELINE_UNITS as readonly string[]).includes(value);
/** Satu kolom: satu tanggal, satu minggu Senin–Minggu, atau satu bulan, dipotong batas periode. */
export type TimelineBucket = { from: string; to: string; workdays: number };
export type TimelineCell = { capacityMinutes: number; insideMinutes: number; outsideMinutes: number; awayMinutes: number; leaveDays: number; load: number | null };
export type Timeline = {
  unit: TimelineUnit;
  buckets: TimelineBucket[];
  /** Per engineer, urutan sama dengan daftar beban. */
  rows: { id: string; name: string; cells: TimelineCell[] }[];
  /** Gabungan semua baris (Σ terjadwal ÷ Σ tersedia per kolom). */
  team: TimelineCell[];
};

export const MAX_DAILY_DAYS = 31;
export const autoTimelineUnit = (days: number): TimelineUnit => (days <= MAX_DAILY_DAYS ? "hari" : "minggu");

/** Rincian bawaan ekspor: minggu & bulan per hari, kuartal per minggu, tahun per bulan, rentang menurut panjangnya. */
export function defaultExportUnit(kind: ExportPeriod, days: number): TimelineUnit {
  if (kind === "tahun") return "bulan";
  if (kind === "kuartal") return "minggu";
  if (kind === "rentang") return days > MAX_RANGE_DAYS ? "bulan" : autoTimelineUnit(days);
  return "hari";
}

const bucketKey: Record<TimelineUnit, (day: string) => string> = { hari: (day) => day, minggu: weekStart, bulan: (day) => day.slice(0, 7) };

const emptyCell = (): TimelineCell => ({ capacityMinutes: 0, insideMinutes: 0, outsideMinutes: 0, awayMinutes: 0, leaveDays: 0, load: null });
const withLoad = (cell: TimelineCell): TimelineCell => ({ ...cell, load: cell.capacityMinutes > 0 ? cell.insideMinutes / cell.capacityMinutes : null });

export function buildTimeline(
  days: readonly string[],
  holidays: ReadonlySet<string>,
  people: readonly { id: string; name: string; daily: readonly DayLoad[] }[],
  unit: TimelineUnit = autoTimelineUnit(days.length),
): Timeline {
  const keyOf = bucketKey[unit];
  const buckets: TimelineBucket[] = [];
  const bucketOf = new Map<string, number>();
  for (const day of days) {
    const last = buckets[buckets.length - 1];
    if (!last || keyOf(day) !== keyOf(last.from)) buckets.push({ from: day, to: day, workdays: 0 });
    const bucket = buckets[buckets.length - 1];
    bucket.to = day;
    if (isWorkday(day, holidays)) bucket.workdays++;
    bucketOf.set(day, buckets.length - 1);
  }

  const rows = people.map((person) => {
    const cells = buckets.map(emptyCell);
    for (const day of person.daily) {
      const index = bucketOf.get(day.day);
      if (index === undefined) continue;
      const cell = cells[index];
      cell.capacityMinutes += day.capacityMinutes;
      cell.insideMinutes += day.insideMinutes;
      cell.outsideMinutes += day.outsideMinutes;
      cell.awayMinutes += day.awayMinutes;
      if (day.leave) cell.leaveDays++;
    }
    return { id: person.id, name: person.name, cells: cells.map(withLoad) };
  });

  const team = buckets.map((_, index) =>
    withLoad(
      rows.reduce((sum, row) => {
        const cell = row.cells[index];
        return {
          capacityMinutes: sum.capacityMinutes + cell.capacityMinutes,
          insideMinutes: sum.insideMinutes + cell.insideMinutes,
          outsideMinutes: sum.outsideMinutes + cell.outsideMinutes,
          awayMinutes: sum.awayMinutes + cell.awayMinutes,
          leaveDays: sum.leaveDays + cell.leaveDays,
          load: null,
        };
      }, emptyCell()),
    ),
  );
  return { unit, buckets, rows, team };
}

const WEEKDAY_SHORT = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
export const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
/** "21 Des". */
export const formatDayMonth = dayMonth;

/** Judul satu kolom: "Sen, 21 Des 2026", "21 – 27 Des 2026", atau "Desember 2026" (satu bulan penuh). */
export function bucketLabel(bucket: Pick<TimelineBucket, "from" | "to">): string {
  if (bucket.from === bucket.to) return `${WEEKDAY_SHORT[weekdayOf(bucket.from)]}, ${dayMonth(bucket.from)} ${bucket.from.slice(0, 4)}`;
  const month = workloadPeriod("bulan", bucket.from);
  if (month.from === bucket.from && month.to === bucket.to) return periodLabel(month);
  return periodLabel({ view: "rentang", from: bucket.from, to: bucket.to });
}

// ---------------------------------------------------------------------------------------------------------------------
// Pembanding periode sebelumnya (Tahap C, 2026-12-22)

/** Selisih terhadap periode sebelumnya; `delta` > 0 = naik. */
export type Change = { delta: number; text: string };

const changeText = (delta: number, amount: string) => (delta === 0 ? "Sama" : `${delta > 0 ? "Naik" : "Turun"} ${amount}`);

/** Beban dalam poin persen (85% → 73% = turun 12 poin); null bila salah satunya tanpa jam kerja tersedia. */
export function loadChange(current: number | null, previous: number | null): Change | null {
  if (current === null || previous === null) return null;
  const delta = Math.round(current * 100) - Math.round(previous * 100);
  return { delta, text: changeText(delta, `${Math.abs(delta)} poin`) };
}

export function minutesChange(current: number, previous: number): Change {
  const delta = current - previous;
  return { delta, text: changeText(delta, formatHours(Math.abs(delta))) };
}

export function countChange(current: number, previous: number): Change {
  const delta = current - previous;
  return { delta, text: changeText(delta, String(Math.abs(delta))) };
}

// ---------------------------------------------------------------------------------------------------------------------
// Filter halaman Workload di alamat (bisa di-bookmark & dibagikan)

/** Isian filter halaman. Minggu / bulan / kuartal: `from`–`to` = batas periode; rentang: dari–sampai. */
export type WorkloadFilterState = { view: WorkloadView; from: string; to: string; engineer: string[]; kategori: string[]; kalender: string[] };

export const WORKLOAD_PATH = "/engineer/workload";

/** Periode dari isian filter (rentang dipotong ke `MAX_RANGE_DAYS`). */
export const periodOf = (state: Pick<WorkloadFilterState, "view" | "from" | "to">): WorkloadPeriod =>
  state.view === "rentang" ? workloadRange(state.from, state.to) : workloadPeriod(state.view, state.from);

/**
 * Alamat halaman untuk isian filter. `?tampilan=` (tanpa = minggu), `?tanggal=` (tanpa = periode yang memuat hari ini),
 * `?dari=&sampai=` (rentang), `?engineer=&kategori=&kalender=` (beberapa, dipisah koma).
 */
export function workloadHref(state: WorkloadFilterState, today: string): string {
  const params = new URLSearchParams();
  if (state.view !== "minggu") params.set("tampilan", state.view);
  if (state.view === "rentang") {
    params.set("dari", state.from);
    params.set("sampai", state.to);
  } else if (today < state.from || today > state.to) {
    params.set("tanggal", state.from);
  }
  for (const key of ["engineer", "kategori", "kalender"] as const) if (state[key].length) params.set(key, state[key].join(","));
  const search = params.toString();
  return search ? `${WORKLOAD_PATH}?${search}` : WORKLOAD_PATH;
}
