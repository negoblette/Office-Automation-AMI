// Portal login (2026-12-01): Umum (default: absensi, reimburse, cuti, dst.), Sales (dashboard khusus sales), Engineer
// (belum dibuat). Portal Sales hanya untuk karyawan aktif divisi Sales dan Admin; dicek saat login & di setiap halaman.
import type { Prisma, PrismaClient, Role } from "@/generated/prisma/client";

export const PORTALS = ["sales"] as const;
export type Portal = (typeof PORTALS)[number];

/** Divisi yang boleh membuka Portal Sales (selain Admin). */
export const SALES_DIVISION = "SALES";

export function isPortal(value: unknown): value is Portal {
  return typeof value === "string" && (PORTALS as readonly string[]).includes(value);
}

/** Karyawan aktif divisi Sales. Menu "Portal Sales" di Dashboard Umum hanya untuk mereka (Admin masuk lewat Login Sales). */
export async function isSalesEmployee(db: Prisma.TransactionClient | PrismaClient, employeeId: string | null): Promise<boolean> {
  if (!employeeId) return false;
  const employee = await db.employee.findUnique({ where: { id: employeeId }, select: { status: true, division: true } });
  return employee?.status === "ACTIVE" && employee.division === SALES_DIVISION;
}

/** Admin, atau karyawan aktif divisi Sales. */
export async function canUseSalesPortal(db: Prisma.TransactionClient | PrismaClient, user: { role: Role; employeeId: string | null }): Promise<boolean> {
  return user.role === "ADMIN" || isSalesEmployee(db, user.employeeId);
}
