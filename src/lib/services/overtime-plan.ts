// Planning overtime (2026-11-30, permintaan user). Engineer mengajukan rencana lembur sebelum lembur: rentang tanggal,
// jam rencana (sama tiap hari), customer + project, rencana pekerjaan → approval modul OVERTIME_PLAN (flow sendiri,
// awalnya disalin dari flow Overtime = Ko Yosep), nomor OVP/…. Opsional: Mulai Overtime tetap bisa tanpa planning; saat
// Clock Out sesi bisa dihubungkan ke planning DISETUJUI yang mencakup tanggalnya (`finishOvertime`), dan sesi tetap
// diajukan approval sendiri. Ditolak → revisi & ajukan ulang (nomor sama). Pemohon bisa membatalkan selama belum dipakai sesi.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import type { OvertimePlanInput } from "@/lib/validators/overtime";
import type { Actor } from "./access";
import { type ApprovalNotification, buildApproval, restartApproval } from "./approval";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { nextDocumentNumber } from "./numbering";
import { assertOvertimeCustomerProject, requireOvertimeEmployee } from "./overtime";

type Tx = Prisma.TransactionClient;

async function getOwnPlan(tx: Tx, actor: Actor, planId: string) {
  const plan = await tx.overtimePlan.findUnique({ where: { id: planId } });
  if (!plan || plan.employeeId !== actor.employeeId) throw new ServiceError("Planning tidak ditemukan");
  return plan;
}

export type SubmitOvertimePlanResult = { planId: string; number: string; status: "PENDING" | "APPROVED"; notifications: ApprovalNotification[] };

/**
 * Ajukan planning baru, atau (`planId`) revisi planning yang DITOLAK lalu ajukan ulang dengan nomor yang sama — approval
 * mulai lagi dari level 1. Tanggal mulai tidak boleh sebelum hari ini (WIB). Email di-enqueue pemanggil setelah commit.
 */
export async function submitOvertimePlan(
  db: PrismaClient,
  actor: Actor,
  input: OvertimePlanInput,
  planId: string | null = null,
  today = toJakartaIsoDate(),
): Promise<SubmitOvertimePlanResult> {
  return db.$transaction(async (tx) => {
    const employeeId = await requireOvertimeEmployee(tx, actor);
    const before = planId ? await getOwnPlan(tx, actor, planId) : null;
    if (before && (before.status !== "REJECTED" || before.cancelledAt)) throw new ServiceError("Hanya planning yang ditolak yang bisa direvisi");
    if (input.startDate < today) throw new ServiceError("Tanggal mulai tidak boleh sebelum hari ini", "startDate");
    await assertOvertimeCustomerProject(tx, input.customerId, input.projectId);

    const data = {
      startDate: fromIsoDate(input.startDate),
      endDate: fromIsoDate(input.endDate),
      startTime: input.startTime,
      endTime: input.endTime,
      customerId: input.customerId,
      projectId: input.projectId,
      activity: input.activity,
      status: "PENDING" as const,
      approvedAt: null,
    };
    let plan;
    if (before) {
      // Bersyarat: dua klik "Ajukan Ulang" bersamaan tidak membuat approval dua kali.
      const { count } = await tx.overtimePlan.updateMany({ where: { id: before.id, status: "REJECTED", cancelledAt: null }, data });
      if (count === 0) throw new ServiceError("Planning ini sudah diajukan ulang");
      plan = await tx.overtimePlan.findUniqueOrThrow({ where: { id: before.id } });
    } else {
      plan = await tx.overtimePlan.create({ data: { ...data, employeeId, number: await nextDocumentNumber(tx, "OVP") } });
    }
    const approvalInput = { module: "OVERTIME_PLAN" as const, entityId: plan.id, entityNumber: plan.number, requesterId: actor.id };
    const approval = before ? await restartApproval(tx, approvalInput) : await buildApproval(tx, approvalInput);
    await logAudit(tx, {
      actorId: actor.id,
      action: before ? "UPDATE" : "CREATE",
      entity: "OvertimePlan",
      entityId: plan.id,
      ...(before ? { before } : {}),
      after: { ...plan, resubmit: Boolean(before) },
    });
    return { planId: plan.id, number: plan.number, status: approval.status, notifications: approval.notifications };
  });
}

/**
 * Batalkan planning milik sendiri (menunggu, disetujui, atau ditolak) selama belum dipakai sesi overtime. Yang masih
 * menunggu keluar dari antrian approver (pengajuan approval-nya dihapus; jejaknya di AuditLog); yang sudah disetujui
 * tetap menyimpan riwayat approval-nya.
 */
export async function cancelOvertimePlan(db: PrismaClient, actor: Actor, planId: string, now = new Date()) {
  return db.$transaction(async (tx) => {
    const before = await getOwnPlan(tx, actor, planId);
    if (before.cancelledAt) throw new ServiceError("Planning ini sudah dibatalkan");
    if (await tx.overtime.count({ where: { planId: before.id } })) throw new ServiceError("Planning ini sudah dipakai sesi overtime — tidak bisa dibatalkan");
    // Bersyarat pada status: bila approver baru saja memutuskan, pembatalan ditolak (muat ulang dulu).
    const { count } = await tx.overtimePlan.updateMany({ where: { id: before.id, status: before.status, cancelledAt: null }, data: { cancelledAt: now } });
    if (count === 0) throw new ServiceError("Planning ini baru saja diproses approver. Muat ulang halaman lalu coba lagi.");
    if (before.status === "PENDING") {
      const { count: removed } = await tx.approvalRequest.deleteMany({ where: { module: "OVERTIME_PLAN", entityId: before.id, status: "PENDING" } });
      if (removed === 0) throw new ServiceError("Planning ini baru saja diproses approver. Muat ulang halaman lalu coba lagi.");
    }
    const after = await tx.overtimePlan.findUniqueOrThrow({ where: { id: before.id } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "OvertimePlan", entityId: before.id, before, after: { ...after, cancelled: true } });
    return after;
  });
}

// Efek approval (disetujui / ditolak / dibatalkan persetujuannya): overtime-plan-effects.ts.
