// Kunci jam malam divisi Engineer (2026-12-07, permintaan user): pukul 20.00–06.00 WIB pada malam hari kerja, akun divisi
// Engineer (kecuali Admin) hanya bisa membuka Overtime, Reimburse Overtime, dan Approval pengajuan overtime. Semua halaman &
// aksi lain terkunci (`requireUser` → /terkunci), jadi menu baru otomatis ikut terkunci kecuali sengaja dibuka
// (`nightLock: "allow"`).
// "Malam hari kerja" = malam milik hari kerja tempat kunci dimulai: Jumat 20.00 → Sabtu 06.00 terkunci, Minggu 20.00 → Senin
// 06.00 tidak (Minggu bukan hari kerja); malam hari libur tidak terkunci.
import type { ApprovalModule, Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { isWorkday } from "@/lib/attendance";
import { fromIsoDate } from "@/lib/format";

type Db = Prisma.TransactionClient | PrismaClient;

export const NIGHT_LOCK_DIVISION = "ENGINEER";
/** 20.00 WIB (menit sejak tengah malam). */
export const NIGHT_LOCK_START = 20 * 60;
/** 06.00 WIB. */
export const NIGHT_LOCK_END = 6 * 60;
export const NIGHT_LOCK_LABEL = "20.00–06.00 WIB";

/**
 * Tanggal (Jakarta) hari pemilik malam ini bila `now` berada di jam kunci: ≥ 20.00 → hari ini, < 06.00 → kemarin;
 * di luar jam kunci → null. Jakarta tidak memakai DST (selalu UTC+7).
 */
export function nightLockDate(now: Date): string | null {
  const jakarta = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const minutes = jakarta.getUTCHours() * 60 + jakarta.getUTCMinutes();
  if (minutes >= NIGHT_LOCK_START) return jakarta.toISOString().slice(0, 10);
  if (minutes < NIGHT_LOCK_END) {
    jakarta.setUTCDate(jakarta.getUTCDate() - 1);
    return jakarta.toISOString().slice(0, 10);
  }
  return null;
}

/** Apakah user sedang terkena kunci jam malam: bukan Admin, karyawan divisi Engineer, malam hari kerja (bukan libur). */
export async function isNightLocked(db: Db, user: { role: Role; employeeId: string | null }, now: Date = new Date()): Promise<boolean> {
  if (user.role === "ADMIN" || !user.employeeId) return false;
  const date = nightLockDate(now);
  if (!date) return false;
  const employee = await db.employee.findUnique({ where: { id: user.employeeId }, select: { division: true } });
  if (employee?.division !== NIGHT_LOCK_DIVISION) return false;
  const holiday = await db.holiday.findFirst({ where: { date: fromIsoDate(date), deletedAt: null }, select: { id: true } });
  return isWorkday(date, new Set(holiday ? [date] : []));
}

/** Modul approval yang tetap bisa diproses saat kunci jam malam (selain reimburse overtime, lihat di bawah). */
const OVERTIME_MODULES: readonly ApprovalModule[] = ["OVERTIME", "OVERTIME_PLAN"];

/** Reimburse overtime = reimbursement yang barisnya berasal dari sesi overtime (2026-10-30). */
export async function overtimeReimbursementIds(db: Db, reimbursementIds: readonly string[]): Promise<Set<string>> {
  if (!reimbursementIds.length) return new Set();
  const rows = await db.reimbursementItem.findMany({
    where: { reimbursementId: { in: [...reimbursementIds] }, overtimeId: { not: null } },
    select: { reimbursementId: true },
    distinct: ["reimbursementId"],
  });
  return new Set(rows.map((row) => row.reimbursementId));
}

export async function isOvertimeReimbursement(db: Db, reimbursementId: string): Promise<boolean> {
  return (await overtimeReimbursementIds(db, [reimbursementId])).has(reimbursementId);
}

/** Pengajuan approval yang berkaitan dengan overtime: sesi overtime, planning overtime, dan reimburse overtime. */
export async function filterOvertimeApprovals<T extends { module: ApprovalModule; entityId: string }>(db: Db, rows: readonly T[]): Promise<T[]> {
  const reimbursements = await overtimeReimbursementIds(
    db,
    rows.filter((row) => row.module === "REIMBURSE").map((row) => row.entityId),
  );
  return rows.filter((row) => OVERTIME_MODULES.includes(row.module) || (row.module === "REIMBURSE" && reimbursements.has(row.entityId)));
}

export async function isOvertimeApprovalRequest(db: Db, requestId: string): Promise<boolean> {
  const request = await db.approvalRequest.findUnique({ where: { id: requestId }, select: { module: true, entityId: true } });
  return request ? (await filterOvertimeApprovals(db, [request])).length > 0 : false;
}
