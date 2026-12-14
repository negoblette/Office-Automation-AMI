// Pengerjaan engineer per opportunity (permintaan user 2026-12-14): semua pekerjaan satu opportunity (Introduce, PoC, Tender,
// Implementation) dalam satu jalur, posisinya sekarang, dan riwayat gabungannya. Terutama untuk Kepala Divisi Engineer.
// - Hak lihat sama dengan daftar pekerjaan (`loadEngineerJobs`): Kepala Divisi & Admin semua, engineer lain hanya pekerjaan
//   yang ditugaskan kepadanya (keputusan user: aturan sekarang tetap). Opportunity tanpa pekerjaan yang terlihat = tidak ada.
// - Tanpa harga, COGS, termin, nilai, dan catatan: perubahan stage Sales hanya stage & status, tanpa nominal & alasan Lost.
import type { PrismaClient } from "@/generated/prisma/client";
import { ENGINEER_JOB_TYPE_LABEL, engineerJobBadge, isOpenJob } from "@/lib/engineer";
import { toJakartaIsoDate } from "@/lib/format";
import { isPhysicalItem, PHYSICAL_ITEM_CATEGORIES } from "@/lib/order-goods";
import { itemCategoryLabel, opportunityTitle, SALES_STAGE_LABEL } from "@/lib/sales";
import type { Actor } from "./access";
import { jobEvents, lastActivityOf, toTrackedJob, type TrackedJob } from "./engineer-dashboard";
import { loadEngineerJobs } from "./engineer-job";
import { orderGoodsHistory } from "./order-goods-history";

const personSelect = { select: { email: true, employee: { select: { fullName: true } } } } as const;
const personName = (user: { email: string; employee: { fullName: string } | null }) => user.employee?.fullName ?? user.email;

const daysBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));

/** Ringkasan satu opportunity dari pekerjaan-pekerjaannya. `jobs` urut sesuai waktu diminta. */
function summarize(jobs: TrackedJob[], today: string) {
  const { opportunity, title, salesName } = jobs[0];
  const open = jobs.filter((job) => isOpenJob(job.status));
  // Posisi = pekerjaan berjalan yang paling baru diminta.
  const current = open.at(-1) ?? null;
  const lastActivity = new Date(Math.max(...jobs.map((job) => lastActivityOf(job).getTime())));
  const timer = open.find((job) => job.dueDate);
  return {
    id: opportunity.id,
    number: opportunity.number,
    stage: opportunity.stage,
    status: opportunity.status,
    title,
    salesName,
    open: open.length > 0,
    jobs: jobs.map((job) => ({
      id: job.id,
      number: job.number,
      type: job.type,
      typeLabel: ENGINEER_JOB_TYPE_LABEL[job.type],
      badge: engineerJobBadge(job.type, job.status, job.result),
    })),
    current: current && {
      typeLabel: ENGINEER_JOB_TYPE_LABEL[current.type],
      label: current.status === "REQUESTED" ? "Menunggu ditunjuk" : (current.currentStepLabel ?? "Tinggal diselesaikan"),
      steps: current.steps.map(({ id, fullLabel, status, statusLabel, progressLabel }) => ({ id, fullLabel, status, statusLabel, progressLabel })),
      currentStepId: current.currentStepId,
      goods: current.goods && { label: current.goods.label, variant: current.goods.variant },
    },
    engineers: [...new Set(jobs.flatMap((job) => job.engineers.map((engineer) => engineer.name)))],
    lastActivity,
    idleDays: daysBetween(toJakartaIsoDate(lastActivity), today),
    stale: open.some((job) => job.stale),
    behindDays: Math.max(0, ...open.map((job) => job.behindDays)),
    dueDate: timer?.dueDate ?? null,
    dueLeft: timer?.dueLeft ?? null,
  };
}

export type EngineerOpportunityRow = ReturnType<typeof summarize>;

/** Kelompokkan pekerjaan per opportunity. */
function groupByOpportunity(jobs: TrackedJob[]): TrackedJob[][] {
  const groups = new Map<string, TrackedJob[]>();
  for (const job of [...jobs].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    groups.set(job.opportunity.id, [...(groups.get(job.opportunity.id) ?? []), job]);
  }
  return [...groups.values()];
}

/**
 * Semua opportunity yang punya pekerjaan engineer. Yang perlu dikejar paling atas: masih berjalan, lewat target / timer terlama,
 * tanpa kabar, lalu yang paling baru diisi.
 */
export async function listEngineerOpportunities(db: PrismaClient, viewer: Actor) {
  const today = toJakartaIsoDate();
  const jobs = (await loadEngineerJobs(db, viewer)).map((job) => toTrackedJob(job, today));
  return groupByOpportunity(jobs)
    .map((group) => summarize(group, today))
    .sort(
      (a, b) =>
        Number(b.open) - Number(a.open) ||
        b.behindDays - a.behindDays ||
        Number(b.stale) - Number(a.stale) ||
        b.lastActivity.getTime() - a.lastActivity.getTime(),
    );
}

type HistoryEvent = { key: string; at: Date; actor: string | null; text: string; tone: "default" | "success" | "danger"; job?: { id: string; title: string } };

/** Perubahan stage & status Sales (tanpa nominal & catatan). Simpan ulang tanpa perubahan stage / status tidak ditampilkan. */
function salesEvents(history: { id: string; stage: keyof typeof SALES_STAGE_LABEL; status: string; createdAt: Date; changedBy: Parameters<typeof personName>[0] }[]): HistoryEvent[] {
  return history.flatMap((entry, index) => {
    const previous = history[index - 1];
    const stage = SALES_STAGE_LABEL[entry.stage];
    const text = !previous
      ? `membuat opportunity di stage ${stage}`
      : entry.status !== previous.status
        ? entry.status === "WON"
          ? "menandai opportunity Win"
          : entry.status === "LOST"
            ? "menandai opportunity Lost"
            : `membuka lagi opportunity di stage ${stage}`
        : entry.stage !== previous.stage
          ? `memindahkan stage ke ${stage}`
          : null;
    if (!text) return [];
    const tone = entry.status === "WON" && previous?.status !== "WON" ? "success" : entry.status === "LOST" && previous?.status !== "LOST" ? "danger" : "default";
    return [{ key: entry.id, at: entry.createdAt, actor: personName(entry.changedBy), text, tone }];
  });
}

/** Satu opportunity beserta semua pekerjaan engineer yang boleh dilihat viewer; `null` = tidak ada / tidak boleh dilihat. */
export async function getEngineerOpportunity(db: PrismaClient, viewer: Actor, opportunityId: string) {
  const today = toJakartaIsoDate();
  const loaded = await loadEngineerJobs(db, viewer, { opportunityId });
  if (loaded.length === 0) return null;
  const jobs = groupByOpportunity(loaded.map((job) => toTrackedJob(job, today)))[0];
  const row = await db.salesOpportunity.findFirst({
    where: { id: opportunityId, deletedAt: null },
    select: {
      number: true,
      name: true,
      stage: true,
      status: true,
      expectedCloseDate: true,
      closedDate: true,
      salesProcess: true,
      customer: { select: { name: true } },
      owner: personSelect,
      contact: { select: { fullName: true, position: true, phone: true, email: true, deletedAt: true } },
      items: {
        where: { category: { in: [...PHYSICAL_ITEM_CATEGORIES] } },
        orderBy: { sortOrder: "asc" },
        select: { id: true, description: true, sku: true, quantity: true, category: true, hardwareType: true },
      },
      history: { orderBy: { createdAt: "asc" }, select: { id: true, stage: true, status: true, createdAt: true, changedBy: personSelect } },
    },
  });
  if (!row) return null;

  const jobLink = (job: TrackedJob) => ({ id: job.id, title: `${ENGINEER_JOB_TYPE_LABEL[job.type]} ${job.number}` });
  // Barang datang & Pengiriman diambil dari riwayat barang (lebih rinci); langkah yang dilewati & pemasangan dari riwayat pekerjaan.
  const stepEvents = jobs.flatMap((job) =>
    jobEvents({ ...job, steps: job.steps.filter((step) => !step.operational || step.status === "SKIPPED") }).map((event) => ({ ...event, job: jobLink(job) })),
  );
  const implementations = jobs.filter((job) => job.type === "IMPLEMENTATION");
  const goodsEvents = implementations.length
    ? (await orderGoodsHistory(db, { receiptIds: implementations[0].goods!.receipts.map((receipt) => receipt.id), jobs: implementations }))
        .filter((event) => event.source !== "skip" && event.source !== "INSTALLATION")
        .map((event) => ({ ...event, job: jobLink(implementations.at(-1)!) }))
    : [];

  return {
    ...summarize(jobs, today),
    customerName: row.customer.name,
    contact: row.contact && !row.contact.deletedAt ? row.contact : null,
    salesName: personName(row.owner),
    title: opportunityTitle(row.customer.name, row.name),
    closedDate: row.closedDate ? toJakartaIsoDate(row.closedDate) : null,
    expectedCloseDate: toJakartaIsoDate(row.expectedCloseDate),
    salesProcess: row.salesProcess,
    /** Barang fisik yang dipesan, untuk dibandingkan dengan yang datang (hanya bila ada Implementation). */
    orderedItems: implementations.length
      ? row.items
          .filter((item) => isPhysicalItem(item.category))
          .map((item) => ({ id: item.id, description: item.description, sku: item.sku, quantity: item.quantity, categoryLabel: itemCategoryLabel(item) }))
      : [],
    detailJobs: jobs,
    history: [...stepEvents, ...goodsEvents, ...salesEvents(row.history)].sort((a, b) => b.at.getTime() - a.at.getTime()),
  };
}

export type EngineerOpportunityDetail = NonNullable<Awaited<ReturnType<typeof getEngineerOpportunity>>>;
