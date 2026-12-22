// Workload dari Google Calendar (2026-12-17), sisi WORKER: menukar kode dari Google, menyalin agenda kalender yang dipilih
// Admin, dan mencabut akses. Hanya worker yang memegang GOOGLE_CLIENT_SECRET & GOOGLE_TOKEN_KEY serta akses internet.
//
// Sinkron (tiap menit + tombol Admin; penuh tiap malam): agenda di jangkauan diambil ulang dari Google lalu dibandingkan
// dengan salinan — baru → ditambah, etag berubah → ditulis ulang, tidak ada lagi → dihapus. Tidak memakai syncToken Google
// supaya tidak ada keadaan yang bisa "macet"; jangkauan rutin dari awal bulan lalu s.d. 1 tahun ke depan, jangkauan penuh
// dari 1 Januari tahun lalu (agenda yang lebih lama dihapus). Yang disimpan hanya isian untuk Workload: tanpa deskripsi &
// lokasi, judul hanya bila kalender diatur "Judul & jam" dan agenda tidak bertanda pribadi, tamu / pembuat hanya bila
// emailnya akun aplikasi.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { toJakartaIsoDate } from "@/lib/format";
import { cleanText, exchangeCode, fetchAccountEmail, type GoogleEvent, listCalendars, listEvents, refreshAccessToken, revokeToken } from "@/lib/google/calendar-api";
import { GoogleAccessRevokedError, GoogleError } from "@/lib/google/errors";
import { openToken, sealToken } from "@/lib/google/token-crypto";
import { addDays } from "@/lib/leave";
import { logAudit } from "./audit";
import { type CalendarConnectJob, CONNECTION_ID } from "./workload-calendar";

/** Kode dari Google berlaku ±10 menit: job yang lebih tua dari ini tidak dicoba. */
const CODE_MAX_AGE_MS = 9 * 60_000;
const MAX_TITLE_CHARS = 300;
const RESPONSES = new Set(["accepted", "declined", "tentative", "needsAction"]);
const CHUNK = 500;

const message = (error: unknown) => (error instanceof GoogleError ? error.message : "Gagal — lihat log worker");
const jakartaMidnight = (iso: string) => new Date(`${iso}T00:00:00+07:00`);

function previousMonthStart(todayIso: string): string {
  const year = Number(todayIso.slice(0, 4));
  const month = Number(todayIso.slice(5, 7));
  return month === 1 ? `${year - 1}-12-01` : `${year}-${String(month - 1).padStart(2, "0")}-01`;
}

/** Jangkauan sinkron. `full` = sejak 1 Januari tahun lalu; rutin = sejak awal bulan lalu. Keduanya s.d. 1 tahun ke depan. */
export function syncRange(now: Date, full: boolean) {
  const today = toJakartaIsoDate(now);
  const from = full ? `${Number(today.slice(0, 4)) - 1}-01-01` : previousMonthStart(today);
  return { timeMin: jakartaMidnight(from), timeMax: jakartaMidnight(addDays(today, 366)) };
}

/** Email akun aplikasi yang aktif (huruf kecil) — tamu & pembuat lain tidak disimpan. */
async function appEmails(db: PrismaClient): Promise<Set<string>> {
  const users = await db.user.findMany({ where: { isActive: true }, select: { email: true } });
  return new Set(users.map((user) => user.email.toLowerCase()));
}

type EventRow = Omit<Prisma.WorkloadEventCreateManyInput, "calendarId" | "id" | "syncedAt"> & { googleId: string; etag: string };

function parseTime(time: GoogleEvent["start"]): { at: Date; allDay: boolean } | null {
  if (time.date) return { at: jakartaMidnight(time.date), allDay: true };
  if (!time.dateTime) return null;
  const at = new Date(time.dateTime);
  return Number.isNaN(at.getTime()) ? null : { at, allDay: false };
}

/** Satu agenda Google → baris salinan; agenda yang dibatalkan / tanggalnya tidak wajar → null. */
export function toEventRow(event: GoogleEvent, options: { showTitle: boolean; emails: Set<string> }): EventRow | null {
  if (event.status === "cancelled") return null;
  const start = parseTime(event.start);
  const end = parseTime(event.end);
  if (!start || !end || end.at.getTime() < start.at.getTime()) return null;
  const isPrivate = event.visibility === "private" || event.visibility === "confidential";
  const title = options.showTitle && !isPrivate && event.summary ? cleanText(event.summary, MAX_TITLE_CHARS) || null : null;
  const creator = event.creator?.email?.toLowerCase();
  const attendees = new Map<string, string>();
  for (const attendee of event.attendees ?? []) {
    const email = attendee.email?.toLowerCase();
    if (!email || attendee.resource || !options.emails.has(email)) continue;
    attendees.set(email, attendee.responseStatus && RESPONSES.has(attendee.responseStatus) ? attendee.responseStatus : "needsAction");
  }
  return {
    googleId: event.id,
    etag: event.etag ?? "",
    title,
    startAt: start.at,
    endAt: end.at,
    allDay: start.allDay,
    busy: event.transparency !== "transparent",
    isPrivate,
    colorId: event.colorId && /^\d{1,2}$/.test(event.colorId) ? event.colorId : null,
    eventType: event.eventType && /^[A-Za-z]{1,40}$/.test(event.eventType) ? event.eventType : "default",
    creatorEmail: creator && options.emails.has(creator) ? creator : null,
    attendees: [...attendees].map(([email, response]) => ({ email, response })),
  };
}

const chunks = <T>(items: T[]) => Array.from({ length: Math.ceil(items.length / CHUNK) }, (_, index) => items.slice(index * CHUNK, (index + 1) * CHUNK));

/** Samakan salinan satu kalender dengan agenda dari Google di jangkauan itu. Hasil: jumlah agenda yang ditambah / diubah / dihapus. */
async function applyCalendarEvents(db: PrismaClient, calendarId: string, rows: EventRow[], range: { timeMin: Date; timeMax: Date }, full: boolean): Promise<number> {
  return db.$transaction(
    async (tx) => {
      // Dua sinkron bersamaan (tombol Admin + jadwal) menulis bergiliran.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`calendar.sync:${calendarId}`}))`;
      const stored = await tx.workloadEvent.findMany({ where: { calendarId }, select: { googleId: true, etag: true, startAt: true, endAt: true } });
      const etagOf = new Map(stored.map((row) => [row.googleId, row.etag]));
      // Sama dengan aturan Google: agenda yang bersinggungan dengan [timeMin, timeMax).
      const inRange = stored.filter((row) => row.endAt > range.timeMin && row.startAt < range.timeMax);
      const seen = new Set(rows.map((row) => row.googleId));
      const fresh = rows.filter((row) => !etagOf.has(row.googleId));
      // etag kosong = judul perlu ditulis ulang (kalender baru diubah ke "Judul & jam").
      const changed = rows.filter((row) => etagOf.has(row.googleId) && (etagOf.get(row.googleId) !== row.etag || row.etag === ""));
      const removed = inRange.filter((row) => !seen.has(row.googleId)).map((row) => row.googleId);

      for (const part of chunks(removed)) await tx.workloadEvent.deleteMany({ where: { calendarId, googleId: { in: part } } });
      for (const part of chunks(fresh)) await tx.workloadEvent.createMany({ data: part.map((row) => ({ ...row, calendarId })) });
      for (const row of changed) await tx.workloadEvent.update({ where: { calendarId_googleId: { calendarId, googleId: row.googleId } }, data: row });
      // Jangkauan penuh: agenda sebelum 1 Januari tahun lalu tidak dibutuhkan lagi.
      const purged = full ? (await tx.workloadEvent.deleteMany({ where: { calendarId, endAt: { lte: range.timeMin } } })).count : 0;
      await tx.workloadCalendar.update({ where: { id: calendarId }, data: { lastSyncAt: new Date(), lastError: null } });
      return fresh.length + changed.length + removed.length + purged;
    },
    { timeout: 120_000 },
  );
}

/** Daftar kalender yang terlihat oleh akun: nama & warna diperbarui, yang hilang ditandai tidak tersedia (aturannya tetap). */
async function refreshCalendarList(db: PrismaClient, accessToken: string) {
  const calendars = await listCalendars(accessToken);
  const ids = calendars.map((calendar) => calendar.id);
  for (const calendar of calendars) {
    await db.workloadCalendar.upsert({
      where: { googleId: calendar.id },
      create: { googleId: calendar.id, name: calendar.name, color: calendar.color },
      update: { name: calendar.name, color: calendar.color, available: true },
    });
  }
  await db.workloadCalendar.updateMany({ where: { googleId: { notIn: ids }, available: true }, data: { available: false } });
}

/**
 * Hasil sinkron di koneksi. Error yang sama berulang (mis. Google tidak bisa dihubungi, dicoba tiap menit) tidak memperbarui
 * `lastErrorAt`: waktunya = sejak kapan gagal, dan lonceng Admin (`calendarsync:<lastErrorAt>`) tidak muncul lagi tiap menit.
 */
async function recordConnectionError(db: PrismaClient, error: string | null) {
  if (!error) {
    await db.calendarConnection.updateMany({ where: { id: CONNECTION_ID }, data: { lastSyncAt: new Date(), lastError: null, lastErrorAt: null } });
    return;
  }
  await db.calendarConnection.updateMany({
    where: { id: CONNECTION_ID, OR: [{ lastError: null }, { lastError: { not: error } }] },
    data: { lastError: error, lastErrorAt: new Date() },
  });
}

/** Tukar kode dari Google lalu pasang akunnya. Gagal → pesannya tampil di Setting; akun lama (bila ada) tetap dipakai. */
export async function connectCalendarAccount(db: PrismaClient, job: CalendarConnectJob): Promise<{ email: string | null; error: string | null }> {
  const connection = await db.calendarConnection.findUnique({ where: { id: CONNECTION_ID } });
  // Diputuskan / dibatalkan sebelum job ini sempat jalan.
  if (!connection?.connectingAt) return { email: null, error: "dibatalkan" };
  try {
    const admin = await db.user.findFirst({ where: { id: job.requestedBy, role: "ADMIN", isActive: true }, select: { id: true } });
    if (!admin) throw new GoogleError("Admin yang menghubungkan sudah tidak aktif — hubungkan lagi");
    if (Date.now() - Date.parse(job.requestedAt) > CODE_MAX_AGE_MS) throw new GoogleError("Kode dari Google sudah kedaluwarsa (worker terlambat) — klik Hubungkan lagi");

    const tokens = await exchangeCode({ code: job.code, verifier: job.verifier });
    const email = await fetchAccountEmail(tokens.accessToken);
    const previous = { email: connection.email, sealedToken: connection.refreshToken };
    const now = new Date();
    await db.$transaction(async (tx) => {
      await tx.calendarConnection.update({
        where: { id: CONNECTION_ID },
        data: { email, refreshToken: sealToken(tokens.refreshToken), connectedById: admin.id, connectedAt: now, connectingAt: null, lastError: null, lastErrorAt: null },
      });
      await logAudit(tx, {
        actorId: admin.id,
        action: previous.sealedToken ? "UPDATE" : "CREATE",
        entity: "CalendarConnection",
        entityId: CONNECTION_ID,
        before: previous.sealedToken ? { email: previous.email } : null,
        after: { email },
      });
    });
    await refreshCalendarList(db, tokens.accessToken);
    // Ganti ke akun lain: akses akun lama dicabut. Akun yang sama tidak (mencabut token lama bisa ikut mencabut yang baru).
    if (previous.sealedToken && previous.email !== email) await revokeSealedToken(previous.sealedToken);
    return { email, error: null };
  } catch (error) {
    if (!(error instanceof GoogleError)) console.error("[calendar.connect]", error);
    const text = message(error);
    await db.calendarConnection.update({ where: { id: CONNECTION_ID }, data: { connectingAt: null, lastError: text, lastErrorAt: new Date() } });
    return { email: null, error: text };
  }
}

/** Sinkron semua kalender yang dibaca. Tidak melempar error: pesannya disimpan untuk Setting & lonceng Admin. */
export async function syncWorkloadCalendars(
  db: PrismaClient,
  options: { full?: boolean; now?: Date } = {},
): Promise<{ calendars: number; failed: number; changed: number; error: string | null }> {
  const connection = await db.calendarConnection.findUnique({ where: { id: CONNECTION_ID } });
  if (!connection?.refreshToken) return { calendars: 0, failed: 0, changed: 0, error: null };
  const full = Boolean(options.full);
  let accessToken: string;
  try {
    accessToken = await refreshAccessToken(openToken(connection.refreshToken));
    await refreshCalendarList(db, accessToken);
  } catch (error) {
    if (!(error instanceof GoogleError)) console.error("[calendar.sync]", error);
    const text = error instanceof GoogleAccessRevokedError ? error.message : message(error);
    await recordConnectionError(db, text);
    return { calendars: 0, failed: 0, changed: 0, error: text };
  }

  const calendars = await db.workloadCalendar.findMany({ where: { enabled: true, available: true } });
  const emails = await appEmails(db);
  const range = syncRange(options.now ?? new Date(), full);
  let failed = 0;
  let changed = 0;
  for (const calendar of calendars) {
    try {
      const events = await listEvents(accessToken, calendar.googleId, range);
      // Satu baris per id (jaga-jaga Google mengirim id yang sama dua kali).
      const rows = [...new Map(events.flatMap((event) => toEventRow(event, { showTitle: calendar.showTitle, emails }) ?? []).map((row) => [row.googleId, row])).values()];
      changed += await applyCalendarEvents(db, calendar.id, rows, range, full);
    } catch (error) {
      if (!(error instanceof GoogleError)) console.error(`[calendar.sync] ${calendar.id}`, error);
      failed++;
      await db.workloadCalendar.update({ where: { id: calendar.id }, data: { lastError: message(error) } });
    }
  }
  const error = failed ? `${failed} kalender gagal disinkronkan — lihat Setting → Engineer` : null;
  await recordConnectionError(db, error);
  return { calendars: calendars.length, failed, changed, error };
}

/** Cabut token di Google. Gagal hanya dicatat di log (Admin bisa mencabutnya sendiri di myaccount.google.com/permissions). */
export async function revokeSealedToken(sealedToken: string): Promise<boolean> {
  try {
    return await revokeToken(openToken(sealedToken));
  } catch (error) {
    console.error("[calendar.revoke]", error instanceof GoogleError ? error.message : error);
    return false;
  }
}
