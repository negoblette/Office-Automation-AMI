// Halaman Workload Portal Engineer (Tahap 2, 2026-12-17; alat analisis 2026-12-22): agenda Google Calendar yang disalin worker
// → kalender dan beban tiap engineer per minggu / bulan / kuartal / rentang bebas, disaring engineer, kategori, & kalender
// (masing-masing boleh beberapa), dibanding periode tepat sebelumnya. Kepala Divisi Engineer & Admin melihat semua engineer &
// agenda; engineer lain hanya agenda miliknya. Pemilik & kategori dihitung saat dibaca (aturan di Setting → Engineer langsung
// berlaku, juga untuk periode pembanding). Aturan hitung beban: lib/workload.ts. Ekspor Excel memakai bagian yang sama
// (`services/workload-export.ts`).
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { isWorkday } from "@/lib/attendance";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { addDays } from "@/lib/leave";
import {
  autoTimelineUnit,
  buildTimeline,
  categorize,
  categoryMatchers,
  computeLoad,
  dateRange,
  dayStartMs,
  type EngineerRef,
  type EventKind,
  eventKind,
  freeTime,
  GOOGLE_EVENT_COLORS,
  isGoogleColorId,
  isIsoDate,
  isWorkloadView,
  jakartaIso,
  type LoadItem,
  ownerContext,
  parseAttendees,
  periodAhead,
  PREVIOUS_LABEL,
  resolveOwners,
  summarizeLoads,
  UNCATEGORIZED,
  type WorkloadPeriod,
  type WorkloadView,
  workloadPeriod,
  workloadRange,
} from "@/lib/workload";
import { getWorkHours } from "./attendance";
import { ENGINEER_DIVISION, leadsEngineers } from "./portal";
import { CONNECTION_ID } from "./workload-calendar";
import { listWorkloadCategories } from "./workload-category";

/** Batas agenda yang dibaca per periode (rentang 6 bulan tim engineer masih di bawah ini). */
export const MAX_EVENTS = 20_000;
/** Daftar "Perlu dirapikan" yang ditampilkan. */
const MAX_ATTENTION = 50;

/** Filter (lihat `workloadHref`): engineer / kategori / kalender boleh beberapa, dipisah koma. */
export type WorkloadFilterQuery = { engineer?: string; kategori?: string; kalender?: string };
/** Query halaman. */
export type WorkloadQuery = WorkloadFilterQuery & { tampilan?: string; tanggal?: string; dari?: string; sampai?: string };

type Viewer = { id: string; role: Role; employeeId: string | null };

/** "a,b,c" → id yang dikenal saja, tanpa ganda. */
function pickList(value: string | undefined, allowed: ReadonlySet<string>): string[] {
  if (!value) return [];
  return [...new Set(value.split(",").map((item) => item.trim()))].filter((item) => allowed.has(item));
}

/** Engineer, kalender, kategori, dan filter yang berlaku untuk user ini. */
export async function workloadScope(db: PrismaClient, user: Viewer, query: WorkloadFilterQuery) {
  const [isLead, users, connection, calendars, categories, hours] = await Promise.all([
    leadsEngineers(db, user),
    db.user.findMany({
      where: { isActive: true, employee: { status: "ACTIVE", division: ENGINEER_DIVISION } },
      select: { id: true, email: true, employeeId: true, employee: { select: { fullName: true } } },
    }),
    db.calendarConnection.findUnique({ where: { id: CONNECTION_ID }, select: { email: true, lastSyncAt: true } }),
    db.workloadCalendar.findMany({ where: { enabled: true }, select: { id: true, name: true, color: true, ownerRule: true, ownerUserId: true }, orderBy: { name: "asc" } }),
    listWorkloadCategories(db),
    getWorkHours(db),
  ]);
  const engineers: (EngineerRef & { employeeId: string | null })[] = users
    .map((item) => ({ id: item.id, email: item.email.toLowerCase(), name: item.employee!.fullName, employeeId: item.employeeId }))
    .sort((a, b) => a.name.localeCompare(b.name, "id"));
  const visible = isLead ? engineers : engineers.filter((engineer) => engineer.id === user.id);
  // Filter (2026-12-22): engineer (Kepala Divisi & Admin), kategori, dan kalender — masing-masing boleh beberapa; kosong = semua.
  const selectedEngineers = isLead ? pickList(query.engineer, new Set(engineers.map((engineer) => engineer.id))) : [];
  return {
    userId: user.id,
    isLead,
    connection,
    calendars,
    calendarById: new Map(calendars.map((calendar) => [calendar.id, calendar])),
    categories,
    hours,
    engineers,
    visible,
    recapEngineers: selectedEngineers.length ? visible.filter((engineer) => selectedEngineers.includes(engineer.id)) : visible,
    selectedEngineers,
    selectedCategories: pickList(query.kategori, new Set([...categories.map((category) => category.id), UNCATEGORIZED])),
    selectedCalendars: pickList(query.kalender, new Set(calendars.map((calendar) => calendar.id))),
    context: ownerContext(engineers),
    matchers: categoryMatchers(categories),
  };
}
export type WorkloadScope = Awaited<ReturnType<typeof workloadScope>>;

const EVENT_SELECT = {
  id: true,
  calendarId: true,
  title: true,
  startAt: true,
  endAt: true,
  allDay: true,
  busy: true,
  isPrivate: true,
  colorId: true,
  eventType: true,
  creatorEmail: true,
  attendees: true,
} as const;

/** Agenda kalender yang dibaca yang bersinggungan dengan tanggal `from`–`to` (WIB, inklusif). */
export async function readEvents(db: PrismaClient, scope: WorkloadScope, from: string, to: string, limit: number) {
  if (scope.calendars.length === 0) return { events: [], truncated: false };
  const rows = await db.workloadEvent.findMany({
    where: { calendarId: { in: scope.calendars.map((calendar) => calendar.id) }, startAt: { lt: new Date(dayStartMs(addDays(to, 1))) }, endAt: { gt: new Date(dayStartMs(from)) } },
    select: EVENT_SELECT,
    orderBy: [{ startAt: "asc" }, { id: "asc" }],
    take: limit + 1,
  });
  return { events: rows.slice(0, limit), truncated: rows.length > limit };
}
type EventRow = Awaited<ReturnType<typeof readEvents>>["events"][number];

/** Libur & hari cuti disetujui (hari kerja saja, sama dengan absensi) per engineer di `from`–`to`. */
export async function readDaysOff(db: PrismaClient, scope: WorkloadScope, from: string, to: string) {
  const [holidayRows, leaveRows] = await Promise.all([
    db.holiday.findMany({ where: { deletedAt: null, date: { gte: fromIsoDate(from), lte: fromIsoDate(to) } }, select: { date: true, name: true } }),
    db.leaveRequest.findMany({
      where: {
        status: "APPROVED",
        employeeId: { in: scope.visible.flatMap((engineer) => (engineer.employeeId ? [engineer.employeeId] : [])) },
        startDate: { lte: fromIsoDate(to) },
        endDate: { gte: fromIsoDate(from) },
      },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
  ]);
  const holidays = new Map(holidayRows.map((row) => [row.date.toISOString().slice(0, 10), row.name]));
  const holidaySet = new Set(holidays.keys());
  const leaveDaysOf = new Map<string, Set<string>>();
  for (const row of leaveRows) {
    const engineer = scope.visible.find((item) => item.employeeId === row.employeeId);
    if (!engineer) continue;
    const days = leaveDaysOf.get(engineer.id) ?? new Set<string>();
    for (const day of dateRange(row.startDate.toISOString().slice(0, 10), row.endDate.toISOString().slice(0, 10))) {
      if (day >= from && day <= to && isWorkday(day, holidaySet)) days.add(day);
    }
    leaveDaysOf.set(engineer.id, days);
  }
  return { holidays, holidaySet, leaveDaysOf };
}
export type DaysOff = Awaited<ReturnType<typeof readDaysOff>>;

type Classified = {
  event: EventRow;
  kind: EventKind;
  calendar: WorkloadScope["calendars"][number];
  owners: string[];
  declined: string[];
  categoryId: string | null;
  /** Lolos filter kalender & kategori. */
  matches: boolean;
};

/** Jenis, pemilik, & kategori setiap agenda; agenda yang sama dari beberapa bacaan dihitung sekali. */
export function classifyEvents(scope: WorkloadScope, ...lists: EventRow[][]): Classified[] {
  const categoryFilter = new Set(scope.selectedCategories);
  const calendarFilter = new Set(scope.selectedCalendars);
  const seen = new Set<string>();
  const out: Classified[] = [];
  for (const event of lists.flat()) {
    if (seen.has(event.id)) continue;
    seen.add(event.id);
    const kind = eventKind(event);
    const calendar = scope.calendarById.get(event.calendarId);
    if (!kind || !calendar) continue;
    const { owners, declined } = resolveOwners({ title: event.title, creatorEmail: event.creatorEmail, attendees: parseAttendees(event.attendees) }, calendar, scope.context);
    const categoryId = kind === "away" ? null : categorize(event, scope.matchers);
    const matches =
      (calendarFilter.size === 0 || calendarFilter.has(event.calendarId)) &&
      (categoryFilter.size === 0 || (kind !== "away" && categoryFilter.has(categoryId ?? UNCATEGORIZED)));
    out.push({ event, kind, calendar, owners, declined, categoryId, matches });
  }
  return out;
}

/**
 * Agenda yang dihitung per engineer. Filter kalender & kategori menyaring agenda yang dihitung (beban = porsi jam kerja untuk
 * pilihan itu); "Di luar kantor" dari kalender mana pun tetap mengurangi jam tersedia: jam tersedia milik orangnya, bukan
 * filternya. `computeLoad` sendiri membuang bagian di luar periode yang dihitung.
 */
export function loadItemsOf(scope: WorkloadScope, classified: Classified[]): Map<string, LoadItem[]> {
  const itemsOf = new Map<string, LoadItem[]>(scope.recapEngineers.map((engineer) => [engineer.id, []]));
  for (const item of classified) {
    if (item.kind === "free" || (item.kind !== "away" && !item.matches)) continue;
    const loadItem: LoadItem = { start: item.event.startAt.getTime(), end: item.event.endAt.getTime(), allDay: item.event.allDay, kind: item.kind, categoryId: item.categoryId };
    for (const owner of item.owners) itemsOf.get(owner)?.push(loadItem);
  }
  return itemsOf;
}

/** Beban, jam kosong, & rekap per engineer dalam `days`; `people` = rincian per tanggal untuk peta beban (tidak ke browser). */
export function summarizePeriod(scope: WorkloadScope, itemsOf: Map<string, LoadItem[]>, daysOff: DaysOff, days: string[], today: string) {
  const computed = scope.recapEngineers.map((engineer) => ({
    engineer,
    load: computeLoad({ days, holidays: daysOff.holidaySet, leaveDays: daysOff.leaveDaysOf.get(engineer.id) ?? new Set(), hours: scope.hours, items: itemsOf.get(engineer.id) ?? [] }),
  }));
  const loads = computed.map(({ engineer, load: { daily, byCategory, ...load } }) => ({
    id: engineer.id,
    name: engineer.name,
    ...load,
    ...freeTime({ ...load, daily }, today),
    byCategory: Object.fromEntries([...byCategory].map(([id, minutes]) => [id ?? UNCATEGORIZED, minutes])),
  }));
  const people = computed.map(({ engineer, load }) => ({ id: engineer.id, name: engineer.name, daily: load.daily }));
  return { loads, people, summary: summarizeLoads(loads) };
}

/** Kategori yang dihitung, + "Tanpa kategori" di akhir. */
export const categoryColumns = (scope: WorkloadScope) => [
  ...scope.categories.map((category) => ({ key: category.id, name: category.name })),
  { key: UNCATEGORIZED, name: "Tanpa kategori" },
];

/** Periode tepat sebelumnya, sama jenis & panjangnya. */
export const previousPeriodOf = (period: WorkloadPeriod, maxDays?: number): WorkloadPeriod =>
  period.view === "rentang" ? workloadRange(period.prev.from, period.prev.to, maxDays) : workloadPeriod(period.view, period.prev.from);

export type WorkloadEntry = {
  id: string;
  /** Judul, atau "Sibuk" / "Pribadi" bila judulnya tidak disimpan. */
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  kind: EventKind;
  /** Warna agenda di Google, atau warna kalendernya. */
  color: string | null;
  calendarName: string;
  owners: string[];
  declined: string[];
  category: string | null;
  /** Tanggal (WIB) yang dilewati agenda ini, untuk ditaruh di kalender. */
  dates: string[];
};

export type AttentionRow = { id: string; title: string; start: string; end: string; allDay: boolean; calendarName: string; noOwner: boolean; noCategory: boolean };

/** Isi halaman Workload. */
export async function getWorkload(db: PrismaClient, user: Viewer, query: WorkloadQuery, now = new Date()) {
  const today = toJakartaIsoDate(now);
  const view: WorkloadView = isWorkloadView(query.tampilan) ? query.tampilan : "minggu";
  // Rentang tanpa tanggal yang sah → bulan berjalan.
  const thisMonth = workloadPeriod("bulan", today);
  const period =
    view === "rentang"
      ? workloadRange(isIsoDate(query.dari) ? query.dari : thisMonth.from, isIsoDate(query.sampai) ? query.sampai : thisMonth.to)
      : workloadPeriod(view, isIsoDate(query.tanggal) ? query.tanggal : today);
  const previousPeriod = previousPeriodOf(period);
  const scope = await workloadScope(db, user, query);

  const [current, earlier, daysOff] = await Promise.all([
    readEvents(db, scope, period.gridFrom, period.gridTo, MAX_EVENTS),
    readEvents(db, scope, previousPeriod.from, previousPeriod.to, MAX_EVENTS),
    readDaysOff(db, scope, previousPeriod.from < period.gridFrom ? previousPeriod.from : period.gridFrom, period.gridTo),
  ]);
  const classified = classifyEvents(scope, current.events, earlier.events);
  const itemsOf = loadItemsOf(scope, classified);
  const result = summarizePeriod(scope, itemsOf, daysOff, period.days, today);
  // Pembanding dilewati bila agenda periode sebelumnya terpotong (angkanya tidak bisa dipercaya).
  const previous = earlier.truncated ? null : summarizePeriod(scope, itemsOf, daysOff, previousPeriod.days, today);

  const gridStartMs = dayStartMs(period.gridFrom);
  const gridEndMs = dayStartMs(addDays(period.gridTo, 1));
  const periodStartMs = dayStartMs(period.from);
  const periodEndMs = dayStartMs(addDays(period.to, 1));
  const nameById = new Map(scope.engineers.map((engineer) => [engineer.id, engineer.name]));
  const categoryName = new Map(scope.categories.map((category) => [category.id, category.name]));
  const entries: WorkloadEntry[] = [];
  const attention: AttentionRow[] = [];

  for (const { event, kind, calendar, owners, declined, categoryId, matches } of classified) {
    const start = event.startAt.getTime();
    const end = event.endAt.getTime();
    const title = event.title ?? (event.isPrivate ? "Pribadi" : "Sibuk");
    if (kind !== "free" && start < periodEndMs && end > periodStartMs && scope.isLead) {
      const noOwner = owners.length === 0 && declined.length === 0;
      const noCategory = kind === "work" && scope.categories.length > 0 && categoryId === null;
      if (noOwner || noCategory) {
        attention.push({ id: event.id, title, start: event.startAt.toISOString(), end: event.endAt.toISOString(), allDay: event.allDay, calendarName: calendar.name, noOwner, noCategory });
      }
    }

    if (!matches || start >= gridEndMs || end <= gridStartMs) continue;
    if (!scope.isLead && !owners.includes(user.id)) continue;
    if (scope.selectedEngineers.length && !owners.some((owner) => scope.selectedEngineers.includes(owner))) continue;
    const lastDay = jakartaIso(Math.max(start, end - 1));
    entries.push({
      id: event.id,
      title,
      start: event.startAt.toISOString(),
      end: event.endAt.toISOString(),
      allDay: event.allDay,
      kind,
      color: event.colorId && isGoogleColorId(event.colorId) ? GOOGLE_EVENT_COLORS[event.colorId].hex : calendar.color,
      calendarName: calendar.name,
      owners: owners.map((id) => nameById.get(id) ?? "—"),
      declined: declined.map((id) => nameById.get(id) ?? "—"),
      category: categoryId ? (categoryName.get(categoryId) ?? null) : null,
      dates: dateRange(jakartaIso(start) < period.gridFrom ? period.gridFrom : jakartaIso(start), lastDay > period.gridTo ? period.gridTo : lastDay),
    });
  }

  const categoryTotals = categoryColumns(scope).map((category) => ({
    ...category,
    minutes: result.loads.reduce((sum, load) => sum + (load.byCategory[category.key] ?? 0), 0),
  }));

  // Libur & nama engineer cuti per tanggal (yang dipilih / terlihat saja) di kalender.
  const inGrid = (day: string) => day >= period.gridFrom && day <= period.gridTo;
  const leaves: Record<string, string[]> = {};
  for (const engineer of scope.recapEngineers) {
    for (const day of daysOff.leaveDaysOf.get(engineer.id) ?? []) if (inGrid(day)) (leaves[day] ??= []).push(engineer.name);
  }

  return {
    today,
    view,
    period,
    isLead: scope.isLead,
    isAdmin: user.role === "ADMIN",
    connected: Boolean(scope.connection?.email),
    calendarCount: scope.calendars.length,
    lastSyncAt: scope.connection?.lastSyncAt?.toISOString() ?? null,
    hours: scope.hours,
    engineers: scope.isLead ? scope.engineers.map(({ id, name }) => ({ id, name })) : [],
    categories: scope.categories.map(({ id, name }) => ({ id, name })),
    calendars: scope.calendars.map(({ id, name }) => ({ id, name })),
    selectedEngineers: scope.selectedEngineers,
    selectedCategories: scope.selectedCategories,
    selectedCalendars: scope.selectedCalendars,
    entries,
    holidays: Object.fromEntries([...daysOff.holidays].filter(([day]) => inGrid(day))),
    leaves,
    loads: result.loads,
    summary: result.summary,
    ahead: periodAhead(period, today),
    timeline: buildTimeline(period.days, daysOff.holidaySet, result.people, autoTimelineUnit(period.days.length)),
    previous: previous && {
      label: PREVIOUS_LABEL[view],
      from: previousPeriod.from,
      to: previousPeriod.to,
      summary: previous.summary,
      /** Beban tiap engineer di periode sebelumnya (id → beban). */
      loads: Object.fromEntries(previous.loads.map((load) => [load.id, load.load])) as Record<string, number | null>,
    },
    categoryTotals,
    attention: { total: attention.length, rows: attention.slice(0, MAX_ATTENTION) },
    truncated: current.truncated,
  };
}

export type Workload = Awaited<ReturnType<typeof getWorkload>>;
export type WorkloadLoad = Workload["loads"][number];
