// Portal login (2026-12-01): Umum (default: absensi, reimburse, cuti, dst.), Sales (dashboard khusus sales), Engineer
// (pekerjaan engineer, 2026-12-11). Portal Sales / Engineer hanya untuk karyawan aktif divisinya dan Admin; dicek saat
// login & di setiap halaman.
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";
import { ServiceError } from "./errors";

export const PORTALS = ["sales", "engineer"] as const;
export type Portal = (typeof PORTALS)[number];

/** Divisi yang boleh membuka Portal Sales (selain Admin). */
export const SALES_DIVISION = "SALES";
/** Divisi yang boleh membuka Portal Engineer (selain Admin). */
export const ENGINEER_DIVISION = "ENGINEER";

/** Halaman awal tiap portal. */
export const PORTAL_HOME: Record<Portal, string> = { sales: "/sales", engineer: "/engineer" };

export function isPortal(value: unknown): value is Portal {
  return typeof value === "string" && (PORTALS as readonly string[]).includes(value);
}

async function isActiveInDivision(db: Prisma.TransactionClient | PrismaClient, employeeId: string | null, division: string): Promise<boolean> {
  if (!employeeId) return false;
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { status: true, division: true } });
  return employee?.status === "ACTIVE" && employee.division === division;
}

/** Karyawan aktif divisi Sales. Menu "Portal Sales" di Dashboard Umum hanya untuk mereka (Admin masuk lewat Login Sales). */
export async function isSalesEmployee(db: Prisma.TransactionClient | PrismaClient, employeeId: string | null): Promise<boolean> {
  return isActiveInDivision(db, employeeId, SALES_DIVISION);
}

/** Karyawan aktif divisi Engineer. Menu "Portal Engineer" di Dashboard Umum hanya untuk mereka. */
export async function isEngineerEmployee(db: Prisma.TransactionClient | PrismaClient, employeeId: string | null): Promise<boolean> {
  return isActiveInDivision(db, employeeId, ENGINEER_DIVISION);
}

/** Admin, atau karyawan aktif divisi Sales. */
export async function canUseSalesPortal(db: Prisma.TransactionClient | PrismaClient, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  return user.role === "ADMIN" || isSalesEmployee(db, user.employeeId);
}

/** Admin, atau karyawan aktif divisi Engineer. */
export async function canUseEngineerPortal(db: Prisma.TransactionClient | PrismaClient, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  return user.role === "ADMIN" || isEngineerEmployee(db, user.employeeId);
}

export async function canUsePortal(db: Prisma.TransactionClient | PrismaClient, portal: Portal, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  return portal === "sales" ? canUseSalesPortal(db, user) : canUseEngineerPortal(db, user);
}

/**
 * Melihat semua pekerjaan engineer & menunjuk engineer (2026-12-11): Admin dan Kepala Divisi Engineer (Approver divisi
 * Engineer, mis. Ko Yosep). Engineer lain hanya melihat pekerjaan yang ditugaskan kepadanya.
 */
export async function leadsEngineers(db: Prisma.TransactionClient | PrismaClient, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  return user.role === "APPROVER" && isEngineerEmployee(db, user.employeeId);
}

/**
 * Melihat data sales SEMUA orang (keputusan user 2026-12-01): Admin dan Kepala Divisi Sales (Approver divisi Sales,
 * mis. Ko Darwin). Staf Sales hanya melihat data miliknya sendiri.
 */
export async function seesAllSales(db: Prisma.TransactionClient | PrismaClient, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  if (user.role === "ADMIN") return true;
  return user.role === "APPROVER" && isSalesEmployee(db, user.employeeId);
}

/** Akun yang bisa menjadi pemilik data sales: user aktif milik karyawan aktif divisi Sales, urut nama. */
export async function listSalesOwners(db: Prisma.TransactionClient | PrismaClient): Promise<{ id: string; name: string }[]> {
  return activeUsersOf(db, SALES_DIVISION);
}

/** Akun yang bisa ditunjuk mengerjakan pekerjaan engineer: user aktif milik karyawan aktif divisi Engineer, urut nama. */
export async function listEngineers(db: Prisma.TransactionClient | PrismaClient): Promise<{ id: string; name: string }[]> {
  return activeUsersOf(db, ENGINEER_DIVISION);
}

async function activeUsersOf(db: Prisma.TransactionClient | PrismaClient, division: string): Promise<{ id: string; name: string }[]> {
  const users = await db.user.findMany({
    where: { isActive: true, employee: { status: "ACTIVE", division } },
    select: { id: true, employee: { select: { fullName: true } } },
  });
  return users.map((u) => ({ id: u.id, name: u.employee!.fullName })).sort((a, b) => a.name.localeCompare(b.name, "id"));
}

/**
 * Pemilik data sales (contact, opportunity): staf selalu dirinya sendiri (data lama tetap pemilik lamanya); Kepala Divisi
 * Sales & Admin memilih dari akun Sales aktif. Pemilik lama yang tidak diganti tetap boleh walau sudah bukan Sales.
 */
export async function resolveSalesOwner(
  tx: Prisma.TransactionClient,
  actor: { id: string; role: Role; employeeId: string | null },
  requested: string | null,
  current: string | null,
): Promise<string> {
  if (!(await seesAllSales(tx, actor))) return current ?? actor.id;
  const ownerId = requested ?? current ?? actor.id;
  if (ownerId === current) return ownerId;
  const owners = await listSalesOwners(tx);
  if (!owners.some((owner) => owner.id === ownerId)) throw new ServiceError("Pemilik harus akun Sales yang aktif", "ownerId");
  return ownerId;
}
