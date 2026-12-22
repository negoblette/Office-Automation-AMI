// Halaman Workload Portal Engineer (Tahap 2, 2026-12-17): agenda Google Calendar yang disalin worker → kalender per minggu /
// bulan dan beban tiap engineer. Kepala Divisi Engineer & Admin melihat semua engineer & agenda; engineer lain hanya agenda
// miliknya. Pemilik & kategori dihitung saat dibaca (aturan di Setting → Engineer langsung berlaku). Aturan hitung beban:
// lib/workload.ts.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { isWorkday } from "@/lib/attendance";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { addDays } from "@/lib/leave";
import {
  categorize,
  categoryMatchers,
  computeLoad,
  dateRange,
  dayStartMs,
  type EngineerRef,
  type EventKind,
  eventKind,
  GOOGLE_EVENT_COLORS,
  isGoogleColorId,
  isIsoDate,
  isWorkloadView,
  jakartaIso,
  type LoadItem,
  ownerContext,
  parseAttendees,
  resolveOwners,
  UNCATEGORIZED,
  type WorkloadView,
  workloadPeriod,
} from "@/lib/workload";
import { getWorkHours } from "./attendance";
import { ENGINEER_DIVISION, leadsEngineers } from "./portal";
import { CONNECTION_ID } from "./workload-calendar";
import { listWorkloadCategories } from "./workload-category";

/** Batas agenda yang dibaca untuk satu tampilan (satu bulan tim engineer jauh di bawah ini). */
const MAX_EVENTS = 5000;
/** Daftar "Perlu dirapikan" yang ditampilkan. */
const MAX_ATTENTION = 50;

export type WorkloadQuery = { tampilan?: string; tanggal?: string; engineer?: string; kategori?: string };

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
export async function getWorkload(db: PrismaClient, user: { id: string; role: Role; employeeId: string | null }, query: WorkloadQuery, now = new Date()) {
  const today = toJakartaIsoDate(now);
  const view: WorkloadView = isWorkloadView(query.tampilan) ? query.tampilan : "minggu";
  const period = workloadPeriod(view, isIsoDate(query.tanggal) ? query.tanggal : today);
  const gridStart = new Date(dayStartMs(period.gridFrom));
  const gridEnd = new Date(dayStartMs(addDays(period.gridTo, 1)));
  const periodStartMs = dayStartMs(period.from);
  const periodEndMs = dayStartMs(addDays(period.to, 1));

  const [isLead, users, connection, calendars, categories, hours, holidayRows] = await Promise.all([
    leadsEngineers(db, user),
    db.user.findMany({
      where: { isActive: true, employee: { status: "ACTIVE", division: ENGINEER_DIVISION } },
      select: { id: true, email: true, employeeId: true, employee: { select: { fullName: true } } },
    }),
    db.calendarConnection.findUnique({ where: { id: CONNECTION_ID }, select: { email: true, lastSyncAt: true } }),
    db.workloadCalendar.findMany({ where: { enabled: true }, select: { id: true, name: true, color: true, ownerRule: true, ownerUserId: true } }),
    listWorkloadCategories(db),
    getWorkHours(db),
    db.holiday.findMany({ where: { deletedAt: null, date: { gte: fromIsoDate(period.gridFrom), lte: fromIsoDate(period.gridTo) } }, select: { date: true, name: true } }),
  ]);

  const engineers: (EngineerRef & { employeeId: string | null })[] = users
    .map((item) => ({ id: item.id, email: item.email.toLowerCase(), name: item.employee!.fullName, employeeId: item.employeeId }))
    .sort((a, b) => a.name.localeCompare(b.name, "id"));
  const visible = isLead ? engineers : engineers.filter((engineer) => engineer.id === user.id);
  const selectedEngineer = isLead && query.engineer && engineers.some((engineer) => engineer.id === query.engineer) ? query.engineer : null;
  const recapEngineers = selectedEngineer ? visible.filter((engineer) => engineer.id === selectedEngineer) : visible;
  const selectedCategory = query.kategori === UNCATEGORIZED || categories.some((category) => category.id === query.kategori) ? query.kategori! : null;

  const [events, leaveRows] = await Promise.all([
    calendars.length === 0
      ? []
      : db.workloadEvent.findMany({
          where: { calendarId: { in: calendars.map((calendar) => calendar.id) }, startAt: { lt: gridEnd }, endAt: { gt: gridStart } },
          select: { id: true, calendarId: true, title: true, startAt: true, endAt: true, allDay: true, busy: true, isPrivate: true, colorId: true, eventType: true, creatorEmail: true, attendees: true },
          orderBy: [{ startAt: "asc" }, { id: "asc" }],
          take: MAX_EVENTS + 1,
        }),
    db.leaveRequest.findMany({
      where: {
        status: "APPROVED",
        employeeId: { in: visible.flatMap((engineer) => (engineer.employeeId ? [engineer.employeeId] : [])) },
        startDate: { lte: fromIsoDate(period.gridTo) },
        endDate: { gte: fromIsoDate(period.gridFrom) },
      },
      select: { employeeId: true, startDate: true, endDate: true },
    }),
  ]);

  const holidays = new Map(holidayRows.map((row) => [row.date.toISOString().slice(0, 10), row.name]));
  const holidaySet = new Set(holidays.keys());

  // Hari cuti (hari kerja saja, sama dengan absensi) per engineer.
  const leaveDaysOf = new Map<string, Set<string>>();
  for (const row of leaveRows) {
    const engineer = visible.find((item) => item.employeeId === row.employeeId);
    if (!engineer) continue;
    const days = leaveDaysOf.get(engineer.id) ?? new Set<string>();
    for (const day of dateRange(row.startDate.toISOString().slice(0, 10), row.endDate.toISOString().slice(0, 10))) {
      if (day >= period.gridFrom && day <= period.gridTo && isWorkday(day, holidaySet)) days.add(day);
    }
    leaveDaysOf.set(engineer.id, days);
  }

  const context = ownerContext(engineers);
  const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
  const nameById = new Map(engineers.map((engineer) => [engineer.id, engineer.name]));
  const categoryName = new Map(categories.map((category) => [category.id, category.name]));
  const matchers = categoryMatchers(categories);
  const itemsOf = new Map<string, LoadItem[]>(recapEngineers.map((engineer) => [engineer.id, []]));
  const entries: WorkloadEntry[] = [];
  const attention: AttentionRow[] = [];

  for (const event of events.slice(0, MAX_EVENTS)) {
    const kind = eventKind(event);
    const calendar = calendarById.get(event.calendarId);
    if (!kind || !calendar) continue;
    const { owners, declined } = resolveOwners({ title: event.title, creatorEmail: event.creatorEmail, attendees: parseAttendees(event.attendees) }, calendar, context);
    const categoryId = kind === "away" ? null : categorize(event, matchers);
    const start = event.startAt.getTime();
    const end = event.endAt.getTime();
    const title = event.title ?? (event.isPrivate ? "Pribadi" : "Sibuk");
    const inPeriod = start < periodEndMs && end > periodStartMs;

    if (kind !== "free" && inPeriod) {
      for (const owner of owners) itemsOf.get(owner)?.push({ start, end, allDay: event.allDay, kind, categoryId });
      const noOwner = owners.length === 0 && declined.length === 0;
      const noCategory = kind === "work" && categories.length > 0 && categoryId === null;
      if (isLead && (noOwner || noCategory)) {
        attention.push({ id: event.id, title, start: event.startAt.toISOString(), end: event.endAt.toISOString(), allDay: event.allDay, calendarName: calendar.name, noOwner, noCategory });
      }
    }

    if (!isLead && !owners.includes(user.id)) continue;
    if (selectedEngineer && !owners.includes(selectedEngineer)) continue;
    if (selectedCategory && (kind === "away" || (selectedCategory === UNCATEGORIZED ? categoryId !== null : categoryId !== selectedCategory))) continue;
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

  const loads = recapEngineers.map((engineer) => {
    const load = computeLoad({ days: period.days, holidays: holidaySet, leaveDays: leaveDaysOf.get(engineer.id) ?? new Set(), hours, items: itemsOf.get(engineer.id) ?? [] });
    return { id: engineer.id, name: engineer.name, ...load, byCategory: Object.fromEntries([...load.byCategory].map(([id, minutes]) => [id ?? UNCATEGORIZED, minutes])) };
  });
  const categoryTotals = [...categories.map((category) => ({ key: category.id, name: category.name })), { key: UNCATEGORIZED, name: "Tanpa kategori" }].map((category) => ({
    ...category,
    minutes: loads.reduce((sum, load) => sum + (load.byCategory[category.key] ?? 0), 0),
  }));

  // Nama engineer cuti per tanggal (yang terlihat saja), untuk kalender.
  const leaves: Record<string, string[]> = {};
  for (const engineer of selectedEngineer ? recapEngineers : visible) {
    for (const day of leaveDaysOf.get(engineer.id) ?? []) (leaves[day] ??= []).push(engineer.name);
  }

  return {
    today,
    view,
    period,
    isLead,
    isAdmin: user.role === "ADMIN",
    connected: Boolean(connection?.email),
    calendarCount: calendars.length,
    lastSyncAt: connection?.lastSyncAt?.toISOString() ?? null,
    hours,
    engineers: isLead ? engineers.map(({ id, name }) => ({ id, name })) : [],
    selectedEngineer,
    categories: categories.map(({ id, name }) => ({ id, name })),
    selectedCategory,
    entries,
    holidays: Object.fromEntries(holidays),
    leaves,
    loads,
    categoryTotals,
    attention: { total: attention.length, rows: attention.slice(0, MAX_ATTENTION) },
    truncated: events.length > MAX_EVENTS,
  };
}

export type Workload = Awaited<ReturnType<typeof getWorkload>>;
export type WorkloadLoad = Workload["loads"][number];
