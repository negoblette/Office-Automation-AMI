// Workload dari Google Calendar (2026-12-17), sisi APLIKASI WEB (database saja). Admin menghubungkan satu akun Google (hanya
// baca) di Setting → Engineer, lalu memilih kalender yang dibaca & aturannya. Semua panggilan ke Google — menukar kode,
// membaca kalender, mencabut akses — dikerjakan worker (`workload-sync.ts`) lewat antrian di bawah: hanya worker yang
// punya akses internet & rahasia Google. Token tersimpan terkunci dan tidak bisa dibuka di sini.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { googleClientId } from "@/lib/google/oauth";
import type { CalendarRuleInput } from "@/lib/validators/workload";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { listEngineers } from "./portal";

type Db = PrismaClient | Prisma.TransactionClient;

export const CALENDAR_CONNECT_QUEUE = "calendar.connect";
export const CALENDAR_SYNC_QUEUE = "calendar.sync";
export const CALENDAR_REVOKE_QUEUE = "calendar.revoke";
export const CONNECTION_ID = "google";
/** Kode dari Google berlaku ±10 menit; tanpa hasil setelah ini → dianggap gagal (worker tidak berjalan?). */
export const CONNECT_TIMEOUT_MS = 5 * 60_000;

export type CalendarConnectJob = { code: string; verifier: string; requestedBy: string; requestedAt: string };
export type CalendarSyncJob = { full?: boolean };
export type CalendarRevokeJob = { sealedToken: string };

const userName = async (db: Db, userId: string) =>
  (await db.user.findUnique({ where: { id: userId }, select: { email: true, employee: { select: { fullName: true } } } }).then((user) => user?.employee?.fullName ?? user?.email)) ?? null;

/** Isi bagian Google Calendar di Setting → Engineer. */
export async function getCalendarSettings(db: PrismaClient, now = new Date()) {
  const [connection, calendars, engineers] = await Promise.all([
    db.calendarConnection.findUnique({ where: { id: CONNECTION_ID } }),
    db.workloadCalendar.findMany({ orderBy: [{ enabled: "desc" }, { available: "desc" }, { name: "asc" }], include: { _count: { select: { events: true } } } }),
    listEngineers(db),
  ]);
  const connecting = Boolean(connection?.connectingAt && now.getTime() - connection.connectingAt.getTime() < CONNECT_TIMEOUT_MS);
  const engineerName = new Map(engineers.map((engineer) => [engineer.id, engineer.name]));
  return {
    /** GOOGLE_CLIENT_ID terisi di aplikasi web (rahasianya dicek worker saat menghubungkan). */
    configured: googleClientId() !== null,
    connection: connection
      ? {
          email: connection.email,
          connected: Boolean(connection.refreshToken),
          connectedByName: await userName(db, connection.connectedById),
          connectedAt: connection.connectedAt.toISOString(),
          connecting,
          /** Admin kembali dari Google tapi worker tidak menyelesaikannya dalam batas waktu. */
          stalled: Boolean(connection.connectingAt) && !connecting,
          lastSyncAt: connection.lastSyncAt?.toISOString() ?? null,
          lastError: connection.lastError,
          lastErrorAt: connection.lastErrorAt?.toISOString() ?? null,
        }
      : null,
    calendars: calendars.map((calendar) => ({
      id: calendar.id,
      name: calendar.name,
      color: calendar.color,
      available: calendar.available,
      enabled: calendar.enabled,
      ownerRule: calendar.ownerRule,
      ownerUserId: calendar.ownerUserId,
      ownerName: calendar.ownerUserId ? (engineerName.get(calendar.ownerUserId) ?? "Engineer tidak aktif") : null,
      showTitle: calendar.showTitle,
      events: calendar._count.events,
      lastSyncAt: calendar.lastSyncAt?.toISOString() ?? null,
      lastError: calendar.lastError,
    })),
    engineers,
  };
}

export type CalendarSettings = Awaited<ReturnType<typeof getCalendarSettings>>;

/**
 * Admin kembali dari Google membawa kode: tandai "sedang menghubungkan" (worker menukar kodenya). Akun yang sudah terhubung
 * tetap dipakai sampai worker berhasil memasang akun baru.
 */
export async function markConnecting(db: PrismaClient, actorId: string): Promise<void> {
  const now = new Date();
  await db.calendarConnection.upsert({
    where: { id: CONNECTION_ID },
    create: { id: CONNECTION_ID, connectedById: actorId, connectingAt: now },
    update: { connectingAt: now },
  });
}

/** Admin batal / gagal di halaman Google: catat pesannya supaya terlihat di Setting. Akun lama (bila ada) tidak berubah. */
export async function recordConnectFailure(db: PrismaClient, actorId: string, message: string): Promise<void> {
  const now = new Date();
  await db.calendarConnection.upsert({
    where: { id: CONNECTION_ID },
    create: { id: CONNECTION_ID, connectedById: actorId, lastError: message, lastErrorAt: now },
    update: { connectingAt: null, lastError: message, lastErrorAt: now },
  });
}

/**
 * Simpan aturan satu kalender. Dimatikan → salinan agendanya dihapus; diubah ke "hanya jam sibuk" → judul yang tersimpan
 * dihapus saat itu juga. `resync` = perlu sinkron penuh (baru dinyalakan / judul perlu diisi lagi).
 */
export async function saveCalendarRule(db: PrismaClient, actorId: string, calendarId: string, input: CalendarRuleInput): Promise<{ resync: boolean }> {
  return db.$transaction(async (tx) => {
    const before = await tx.workloadCalendar.findUnique({ where: { id: calendarId } });
    if (!before) throw new ServiceError("Kalender tidak ditemukan");
    if (input.enabled && !before.available) throw new ServiceError("Kalender ini tidak terlihat lagi oleh akun Google yang dihubungkan", "enabled");
    const ownerUserId = input.ownerRule === "FIXED" ? input.ownerUserId : null;
    if (ownerUserId && !(await listEngineers(tx)).some((engineer) => engineer.id === ownerUserId)) {
      throw new ServiceError("Pilih akun engineer yang aktif", "ownerUserId");
    }
    const showTitle = input.detail === "title";
    const after = await tx.workloadCalendar.update({ where: { id: calendarId }, data: { enabled: input.enabled, ownerRule: input.ownerRule, ownerUserId, showTitle } });

    if (!input.enabled) await tx.workloadEvent.deleteMany({ where: { calendarId } });
    else if (!showTitle) await tx.workloadEvent.updateMany({ where: { calendarId }, data: { title: null } });
    // Judul perlu diisi lagi: kosongkan etag supaya sinkron berikutnya menulis ulang setiap agenda.
    else if (!before.showTitle) await tx.workloadEvent.updateMany({ where: { calendarId }, data: { etag: "" } });

    const rule = (value: typeof before) => ({ enabled: value.enabled, ownerRule: value.ownerRule, ownerUserId: value.ownerUserId, showTitle: value.showTitle });
    await logAudit(tx, { actorId, action: "UPDATE", entity: "WorkloadCalendar", entityId: calendarId, before: { name: before.name, ...rule(before) }, after: { name: after.name, ...rule(after) } });
    return { resync: input.enabled && (!before.enabled || (showTitle && !before.showTitle)) };
  });
}

/**
 * Putuskan akun Google: koneksi, daftar kalender, dan semua salinan agenda dihapus. Token yang terkunci dikembalikan supaya
 * worker mencabutnya di Google (kirim ke antrian SETELAH commit).
 */
export async function disconnectCalendar(db: PrismaClient, actorId: string): Promise<{ sealedToken: string | null }> {
  return db.$transaction(async (tx) => {
    const connection = await tx.calendarConnection.findUnique({ where: { id: CONNECTION_ID } });
    if (!connection) throw new ServiceError("Belum ada akun Google yang dihubungkan");
    const calendars = await tx.workloadCalendar.deleteMany({});
    await tx.calendarConnection.delete({ where: { id: CONNECTION_ID } });
    await logAudit(tx, {
      actorId,
      action: "DELETE",
      entity: "CalendarConnection",
      entityId: CONNECTION_ID,
      before: { email: connection.email, connectedById: connection.connectedById, connectedAt: connection.connectedAt, calendars: calendars.count },
    });
    return { sealedToken: connection.refreshToken };
  });
}
