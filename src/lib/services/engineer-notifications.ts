// Notifikasi lonceng Portal Engineer (2026-12-11), digabung ke `getNotifications`.
// - Kepala Divisi Engineer (Approver divisi Engineer; Admin tidak): permintaan yang menunggu ditunjuk — satu antrian.
// - Engineer: pekerjaan yang baru ditugaskan kepadanya oleh orang lain, dan pekerjaannya yang dibatalkan orang lain.
// - Sales pemilik opportunity: pekerjaan yang selesai (tender / PoC: beserta hasilnya) atau dibatalkan orang lain. Sejak 2026-12-14
//   "selesai" = sudah diperiksa Kepala Divisi Engineer (approval ENGINEER_JOB); antrian pemeriksaan ada di lonceng Approval.
// - Engineer yang ditunjuk: tender / PoC-nya yang ditutup gagal oleh orang lain (mis. Sales menandai Lost).
// - Engineer yang ditunjuk & Kepala Divisi: barang pesanan Implementation datang / dikirim, dan timernya (7 hari sebelum batas,
//   lalu saat lewat; tampil sampai pekerjaannya ditutup).
// Selain antrian & timer, notifikasi tampil 14 hari sejak kejadiannya.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { addDaysIso, daysUntilDue } from "@/lib/demo-loan";
import { ENGINEER_JOB_TYPE_LABEL, jobOutcome, TIMER_SOON_DAYS } from "@/lib/engineer";
import { formatDate, fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { opportunityTitle } from "@/lib/sales";
import type { NotificationItem } from "./notifications";
import { isEngineerEmployee } from "./portal";

type EngineerNotificationUser = { id: string; role: Role; employeeId: string | null };

const WINDOW_DAYS = 14;
const MAX_ITEMS = 20;

const jobSelect = {
  id: true,
  type: true,
  result: true,
  conclusion: true,
  completedAt: true,
  cancelReason: true,
  steps: { where: { status: "FAILED" }, select: { code: true } },
  opportunity: { select: { id: true, name: true, ownerId: true, customer: { select: { name: true } } } },
} as const;

const titleOf = (job: { opportunity: { name: string; customer: { name: string } } }) => opportunityTitle(job.opportunity.customer.name, job.opportunity.name);

async function requestQueue(db: PrismaClient, user: EngineerNotificationUser): Promise<NotificationItem[]> {
  if (user.role !== "APPROVER" || !(await isEngineerEmployee(db, user.employeeId))) return [];
  const waiting = await db.engineerJob.findMany({
    where: { status: "REQUESTED", opportunity: { deletedAt: null } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (!waiting.length) return [];
  return [
    {
      key: "engrequest",
      kind: "engineer",
      title: `${waiting.length} permintaan Sales menunggu engineer`,
      detail: "Tunjuk engineer yang mengerjakan",
      href: "/engineer/pekerjaan?tab=menunggu",
      tone: "info",
      seen: waiting.map((job) => job.id),
    },
  ];
}

/** Barang datang / dikirim & timer Implementation, untuk engineer yang ditunjuk dan Kepala Divisi Engineer (Admin tidak). */
async function implementationItems(db: PrismaClient, user: EngineerNotificationUser, now: Date, since: Date): Promise<NotificationItem[]> {
  const today = toJakartaIsoDate(now);
  const isLead = user.role === "APPROVER" && (await isEngineerEmployee(db, user.employeeId));
  const jobs = await db.engineerJob.findMany({
    where: {
      type: "IMPLEMENTATION",
      status: { in: ["ASSIGNED", "IN_PROGRESS"] },
      opportunity: { deletedAt: null },
      ...(!isLead && { assignees: { some: { userId: user.id } } }),
      OR: [
        { steps: { some: { code: { in: ["ARRIVAL", "DELIVERY"] }, status: "DONE", filledAt: { gte: since } } } },
        { dueDate: { lte: fromIsoDate(addDaysIso(today, TIMER_SOON_DAYS)) } },
      ],
    },
    orderBy: { dueDate: { sort: "asc", nulls: "last" } },
    take: MAX_ITEMS,
    select: {
      id: true,
      dueDate: true,
      steps: { where: { code: { in: ["ARRIVAL", "DELIVERY"] }, status: "DONE" }, select: { code: true, filledAt: true, filledById: true } },
      opportunity: jobSelect.opportunity,
    },
  });
  return jobs.flatMap((job) => {
    const title = titleOf(job);
    const href = `/engineer/pekerjaan/${job.id}`;
    const dueDate = job.dueDate && toJakartaIsoDate(job.dueDate);
    const dueLeft = dueDate ? daysUntilDue(dueDate, today) : null;
    const news = (code: string) => job.steps.find((step) => step.code === code && step.filledAt && step.filledAt >= since && step.filledById !== user.id)?.filledAt;
    const [arrived, sent] = [news("ARRIVAL"), news("DELIVERY")];
    const items: NotificationItem[] = [];
    if (dueDate && dueLeft !== null && dueLeft <= TIMER_SOON_DAYS) {
      items.push({
        key: `engtimer:${job.id}:${dueDate}:${dueLeft < 0 ? "overdue" : "soon"}`,
        kind: "engineer",
        title: dueLeft < 0 ? `Implementation lewat batas ${-dueLeft} hari` : `Batas Implementation ${dueLeft === 0 ? "hari ini" : `${dueLeft} hari lagi`}`,
        detail: title,
        href,
        tone: dueLeft < 0 ? "danger" : "warning",
      });
    }
    // Barang yang sudah dikirim tidak perlu diberitakan datang lagi.
    if (sent) {
      items.push({
        key: `engsent:${job.id}:${sent.getTime()}`,
        kind: "engineer",
        title: "Barang sudah dikirim ke customer",
        detail: [title, dueDate && `batas ${formatDate(`${dueDate}T00:00:00Z`, "short")}`].filter(Boolean).join(" · "),
        href,
        tone: "info",
      });
    } else if (arrived && !job.steps.some((step) => step.code === "DELIVERY")) {
      items.push({ key: `enggoods:${job.id}:${arrived.getTime()}`, kind: "engineer", title: "Barang pesanan sudah datang", detail: `${title} · atur jadwal kirim`, href, tone: "info" });
    }
    return items;
  });
}

export async function engineerNotificationItems(db: PrismaClient, user: EngineerNotificationUser, now: Date): Promise<NotificationItem[]> {
  const since = new Date(now.getTime() - WINDOW_DAYS * 86_400_000);
  const opportunity = { deletedAt: null };
  const [queue, implementation, assigned, completed, cancelled] = await Promise.all([
    requestQueue(db, user),
    implementationItems(db, user, now, since),
    db.engineerJobAssignee.findMany({
      where: { userId: user.id, assignedAt: { gte: since }, job: { status: { in: ["ASSIGNED", "IN_PROGRESS"] }, assignedById: { not: user.id }, opportunity } },
      orderBy: { assignedAt: "desc" },
      take: MAX_ITEMS,
      select: { assignedAt: true, job: { select: jobSelect } },
    }),
    db.engineerJob.findMany({
      where: {
        status: "DONE",
        completedAt: { gte: since },
        completedById: { not: user.id },
        OR: [{ opportunity: { ownerId: user.id } }, { result: "FAILED", assignees: { some: { userId: user.id } } }],
        opportunity,
      },
      orderBy: { completedAt: "desc" },
      take: MAX_ITEMS,
      select: jobSelect,
    }),
    db.engineerJob.findMany({
      where: {
        status: "CANCELLED",
        cancelledAt: { gte: since },
        cancelledById: { not: user.id },
        OR: [{ assignees: { some: { userId: user.id } } }, { opportunity: { ownerId: user.id } }],
        opportunity,
      },
      orderBy: { cancelledAt: "desc" },
      take: MAX_ITEMS,
      select: jobSelect,
    }),
  ]);

  // Sales pemilik dibawa ke opportunity-nya, engineer ke pekerjaannya.
  const hrefOf = (job: { id: string; opportunity: { id: string; ownerId: string } }) =>
    job.opportunity.ownerId === user.id ? `/sales/opportunity/${job.opportunity.id}#pekerjaan-engineer` : `/engineer/pekerjaan/${job.id}`;
  return [
    ...queue,
    ...implementation,
    ...assigned.map(({ assignedAt, job }) => ({
      key: `engassigned:${job.id}:${assignedAt.getTime()}`,
      kind: "engineer" as const,
      title: `Pekerjaan baru: ${ENGINEER_JOB_TYPE_LABEL[job.type]}`,
      detail: titleOf(job),
      href: `/engineer/pekerjaan/${job.id}`,
      tone: "info" as const,
    })),
    ...completed.map((job) => ({
      key: `engdone:${job.id}:${job.completedAt!.getTime()}`,
      kind: "engineer" as const,
      title: `${ENGINEER_JOB_TYPE_LABEL[job.type]}: ${jobOutcome(job.type, job.result, job.steps[0]?.code) ?? "Selesai"}`,
      detail: [titleOf(job), job.result === "FAILED" && job.conclusion].filter(Boolean).join(" · "),
      href: hrefOf(job),
      tone: job.result === "FAILED" ? ("warning" as const) : ("info" as const),
    })),
    ...cancelled.map((job) => ({
      key: `engcancelled:${job.id}`,
      kind: "engineer" as const,
      title: `${ENGINEER_JOB_TYPE_LABEL[job.type]} dibatalkan`,
      detail: [titleOf(job), job.cancelReason].filter(Boolean).join(" · "),
      href: hrefOf(job),
      tone: "warning" as const,
    })),
  ];
}
