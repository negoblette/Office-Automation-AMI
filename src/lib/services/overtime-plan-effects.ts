// Efek approval planning overtime (2026-11-30, modul OVERTIME_PLAN). File terpisah dari overtime-plan.ts supaya
// approval-effects.ts tidak mengimpor balik approval engine (impor melingkar).
import type { Prisma } from "@/generated/prisma/client";
import { ServiceError } from "./errors";

type Tx = Prisma.TransactionClient;

/** Disetujui final → bisa dipilih saat Clock Out sesi di rentang tanggalnya. */
export async function applyApprovedPlan(tx: Tx, planId: string, approvedAt: Date) {
  await tx.overtimePlan.update({ where: { id: planId }, data: { status: "APPROVED", approvedAt } });
}

/** Persetujuan dibatalkan approver: kembali menunggu — kecuali sudah dipakai sesi atau dibatalkan pemohon. */
export async function revertApprovedPlan(tx: Tx, planId: string) {
  const plan = await tx.overtimePlan.findUniqueOrThrow({ where: { id: planId }, include: { _count: { select: { overtimes: true } } } });
  if (plan.cancelledAt) throw new ServiceError("Planning ini sudah dibatalkan pemohon — persetujuannya tidak bisa dibatalkan");
  if (plan._count.overtimes > 0) throw new ServiceError("Planning ini sudah dipakai sesi overtime — persetujuannya tidak bisa dibatalkan");
  await tx.overtimePlan.update({ where: { id: planId }, data: { status: "PENDING", approvedAt: null } });
}

/** Ditolak → pemohon merevisi lalu mengajukan ulang (atau membatalkannya). */
export async function rejectPlan(tx: Tx, planId: string) {
  await tx.overtimePlan.update({ where: { id: planId }, data: { status: "REJECTED" } });
}
