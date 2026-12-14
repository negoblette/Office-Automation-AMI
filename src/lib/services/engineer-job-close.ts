// Menutup pekerjaan engineer (2026-12-11): mencatat gagal, dan menutup yang masih berjalan saat opportunity-nya Lost / dihapus.
// Dipisah dari `engineer-job.ts` supaya `sales-opportunity.ts` tidak saling mengimpor dengannya.
import type { EngineerJob, EngineerJobStep, Prisma } from "@/generated/prisma/client";
import { isBlankStep, likelyFailedStep, OPEN_JOB_STATUSES } from "@/lib/engineer";
import { logAudit } from "./audit";
import { withdrawJobReview } from "./engineer-job-review";

type JobWithSteps = EngineerJob & { steps: EngineerJobStep[] };

/**
 * Catat tender gagal di satu langkah karena opportunity-nya Lost (pekerjaannya sudah dikunci pemanggil): langsung Selesai tanpa
 * pemeriksaan. Langkah kosong sebelum langkah itu jadi Dilewati; yang setelahnya dibiarkan kosong dan tampil "Tidak dilanjutkan".
 * (Gagal yang dinyatakan engineer diperiksa dulu, `failEngineerJob`.)
 */
export async function recordJobFailure(tx: Prisma.TransactionClient, actorId: string, job: JobWithSteps, stepId: string, reason: string) {
  const index = job.steps.findIndex((step) => step.id === stepId);
  const skipped = job.steps.slice(0, index).filter(isBlankStep);
  await tx.engineerJobStep.updateMany({ where: { id: { in: skipped.map((step) => step.id) } }, data: { status: "SKIPPED" } });
  await tx.engineerJobStep.update({ where: { id: stepId }, data: { status: "FAILED" } });
  const after = await tx.engineerJob.update({
    where: { id: job.id },
    data: { status: "DONE", result: "FAILED", conclusion: reason, completedAt: new Date(), completedById: actorId },
  });
  await logAudit(tx, {
    actorId,
    action: "UPDATE",
    entity: "EngineerJob",
    entityId: job.id,
    before: { status: job.status, result: job.result },
    after: { ...after, failedStep: job.steps[index].code, skippedSteps: skipped.map((step) => step.code) },
  });
  return after;
}

/**
 * Tutup semua pekerjaan yang masih berjalan. Panggil setelah baris opportunity dikunci (urutan: opportunity → pengajuan
 * pemeriksaan → pekerjaan). Yang sedang diperiksa ditutup pemeriksaannya dulu. `lostReason` diisi (opportunity Lost) → tender
 * yang sudah dikerjakan tercatat Gagal di langkah yang sedang berjalan; pekerjaan lain Dibatalkan dengan `reason`.
 */
export async function closeOpenEngineerJobs(
  tx: Prisma.TransactionClient,
  actorId: string,
  opportunityId: string,
  { reason, lostReason }: { reason: string; lostReason?: string },
): Promise<void> {
  // Kunci dulu, baru dibaca: pemeriksa yang sedang memutuskan & engineer yang sedang menyimpan langkah ditunggu selesai.
  await tx.$queryRaw`
    SELECT r.id FROM "ApprovalRequest" AS r JOIN "EngineerJob" AS j ON j.id = r."entityId"
    WHERE r.module = 'ENGINEER_JOB' AND j."opportunityId" = ${opportunityId} ORDER BY r.id FOR UPDATE OF r`;
  await tx.$queryRaw`SELECT id FROM "EngineerJob" WHERE "opportunityId" = ${opportunityId} ORDER BY id FOR UPDATE`;
  const reviewing = await tx.engineerJob.findMany({ where: { opportunityId, status: "REVIEW" }, select: { id: true } });
  for (const job of reviewing) await withdrawJobReview(tx, actorId, job.id, `Dibatalkan: ${reason}`);
  const jobs = await tx.engineerJob.findMany({
    where: { opportunityId, status: { in: [...OPEN_JOB_STATUSES] } },
    include: { steps: { orderBy: { sortOrder: "asc" } } },
  });
  for (const job of jobs) {
    if (lostReason !== undefined && job.type === "TENDER" && job.status === "IN_PROGRESS") {
      await recordJobFailure(tx, actorId, job, likelyFailedStep(job.steps).id, `${reason}: ${lostReason}`);
      continue;
    }
    const after = await tx.engineerJob.update({
      where: { id: job.id },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actorId, cancelReason: reason },
    });
    await logAudit(tx, { actorId, action: "UPDATE", entity: "EngineerJob", entityId: job.id, before: { ...job, steps: undefined }, after });
  }
}
