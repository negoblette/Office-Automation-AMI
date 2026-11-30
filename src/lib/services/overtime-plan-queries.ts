// Query planning overtime (2026-11-30): tab Planning di halaman Overtime & pilihan planning saat Clock Out. Hasil aman
// dikirim ke Client Component (tanpa Date).
import type { PrismaClient, RequestStatus } from "@/generated/prisma/client";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { projectLabel } from "@/lib/labels";
import { planDatesLabel, planTimeLabel } from "@/lib/overtime-plan";
import { type RejectionInfo, rejectionsOf } from "./approval";

export type OvertimePlanRow = {
  id: string;
  number: string;
  employeeId: string;
  employeeName: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  customerId: string;
  customerName: string;
  projectId: string;
  projectName: string;
  activity: string;
  status: RequestStatus;
  /** Level approval yang sedang menunggu (status PENDING). */
  currentLevel: number | null;
  rejection: RejectionInfo | null;
  /** Dibatalkan pemohon. */
  cancelled: boolean;
  /** Jumlah sesi overtime yang memakai planning ini. */
  sessionCount: number;
  /** Tanggal selesai sudah lewat. */
  past: boolean;
};

/** Daftar planning paling baru (tanggal mulai) di atas, maksimal 200. `employeeId` null = semua karyawan (Admin). */
export async function listOvertimePlans(db: PrismaClient, employeeId: string | null, today = toJakartaIsoDate()): Promise<OvertimePlanRow[]> {
  const plans = await db.overtimePlan.findMany({
    where: employeeId ? { employeeId } : {},
    orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
    take: 200,
    include: {
      employee: { select: { fullName: true } },
      customer: { select: { name: true } },
      project: { select: { code: true, name: true } },
      _count: { select: { overtimes: true } },
    },
  });
  const pendingIds = plans.filter((p) => p.status === "PENDING" && !p.cancelledAt).map((p) => p.id);
  const [rejections, requests] = await Promise.all([
    rejectionsOf(db, "OVERTIME_PLAN", plans.filter((p) => p.status === "REJECTED").map((p) => p.id)),
    pendingIds.length ? db.approvalRequest.findMany({ where: { module: "OVERTIME_PLAN", entityId: { in: pendingIds } }, select: { entityId: true, currentLevel: true } }) : [],
  ]);
  const levelOf = new Map(requests.map((r) => [r.entityId, r.currentLevel]));
  return plans.map((p) => {
    const endDate = toJakartaIsoDate(p.endDate);
    return {
      id: p.id,
      number: p.number,
      employeeId: p.employeeId,
      employeeName: p.employee.fullName,
      startDate: toJakartaIsoDate(p.startDate),
      endDate,
      startTime: p.startTime,
      endTime: p.endTime,
      customerId: p.customerId,
      customerName: p.customer.name,
      projectId: p.projectId,
      projectName: projectLabel(p.project),
      activity: p.activity,
      status: p.status,
      currentLevel: levelOf.get(p.id) ?? null,
      rejection: rejections.get(p.id) ?? null,
      cancelled: Boolean(p.cancelledAt),
      sessionCount: p._count.overtimes,
      past: endDate < today,
    };
  });
}

export type OvertimePlanOption = {
  value: string;
  label: string;
  /** Jam rencana, mis. "22:00–02:00 (+1 hari)". */
  time: string;
  startDate: string;
  endDate: string;
  customerId: string;
  projectId: string;
  activity: string;
};

/**
 * Planning DISETUJUI (tidak dibatalkan) milik karyawan yang tanggal selesainya ≥ `fromDate` — pilihan "Planning" di
 * dialog Clock Out / Revisi; dialog memfilter lagi per tanggal sesi.
 */
export async function listUsablePlans(db: PrismaClient, employeeId: string, fromDate: string): Promise<OvertimePlanOption[]> {
  const plans = await db.overtimePlan.findMany({
    where: { employeeId, status: "APPROVED", cancelledAt: null, endDate: { gte: fromIsoDate(fromDate) } },
    orderBy: [{ startDate: "asc" }, { createdAt: "asc" }],
  });
  // Label ringkas (nomor + tanggal) supaya muat di dialog; customer, project & pekerjaan terisi otomatis di bawahnya.
  return plans.map((p) => ({
    value: p.id,
    label: `${p.number} · ${planDatesLabel(p)}`,
    time: planTimeLabel(p.startTime, p.endTime),
    startDate: toJakartaIsoDate(p.startDate),
    endDate: toJakartaIsoDate(p.endDate),
    customerId: p.customerId,
    projectId: p.projectId,
    activity: p.activity,
  }));
}
