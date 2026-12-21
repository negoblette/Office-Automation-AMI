// Pemeriksaan pekerjaan engineer sebelum Selesai / Gagal (2026-12-14, approval ENGINEER_JOB, default Ko Yosep).
// - Engineer menekan Selesaikan / Tender Gagal / PoC Tidak Berhasil → status REVIEW (`engineer-job.ts`): langkah terkunci, target &
//   timer berhenti, Sales belum diberi tahu. Hasil & kesimpulannya sudah tersimpan, menunggu diperiksa.
// - Disetujui (efek final) → Selesai dengan hasil itu; langkah yang belum disentuh jadi Dilewati; Sales mendapat lonceng.
// - Dikembalikan (efek tolak, alasan wajib) → Dikerjakan lagi; engineer memperbaiki lalu menyelesaikan lagi dari level 1.
// - Dibatalkan, atau opportunity Lost / dihapus, selama diperiksa → pemeriksaannya ditutup (`withdrawJobReview`).
// Dipanggil approval engine / pemanggil di dalam transaksi. Urutan kunci: pengajuan → (opportunity →) pekerjaan.
// File ini sengaja tidak mengimpor `approval.ts` (dipakai `approval-effects.ts`, jadi tidak boleh saling mengimpor).
import type { Prisma } from "@/generated/prisma/client";
import { stepsToSkip } from "@/lib/engineer";
import { logAudit } from "./audit";
import { sendPocHandover } from "./engineer-handover";
import { ServiceError } from "./errors";

type Tx = Prisma.TransactionClient;

/** Kunci pekerjaan lalu baca ulang; harus masih menunggu diperiksa. */
async function lockReviewedJob(tx: Tx, jobId: string) {
  await tx.$queryRaw`SELECT id FROM "EngineerJob" WHERE id = ${jobId} FOR UPDATE`;
  const job = await tx.engineerJob.findUnique({ where: { id: jobId }, include: { steps: { orderBy: { sortOrder: "asc" } } } });
  if (job?.status !== "REVIEW") throw new ServiceError("Pekerjaan ini sudah tidak menunggu diperiksa. Muat ulang halaman.");
  return job;
}

/**
 * Disetujui pemeriksa: Selesai dengan hasil yang diajukan. Langkah yang belum disentuh jadi Dilewati. PoC / Tender: kesimpulannya
 * dikirim ke langkah Handover dari PoC di Implementation opportunity yang sama (2026-12-18, `engineer-handover.ts`).
 */
export async function applyReviewedJob(tx: Tx, jobId: string, approvedAt: Date, actorId: string | null) {
  const job = await lockReviewedJob(tx, jobId);
  const skipped = stepsToSkip(job.steps);
  await tx.engineerJobStep.updateMany({ where: { id: { in: skipped.map((step) => step.id) } }, data: { status: "SKIPPED" } });
  const after = await tx.engineerJob.update({ where: { id: jobId }, data: { status: "DONE", completedAt: approvedAt } });
  const handedOver = job.type === "POC" || job.type === "TENDER" ? await sendPocHandover(tx, job.opportunityId) : 0;
  if (actorId) {
    await logAudit(tx, {
      actorId,
      action: "UPDATE",
      entity: "EngineerJob",
      entityId: jobId,
      before: { status: job.status },
      after: {
        status: after.status,
        completedAt: approvedAt,
        reviewed: true,
        skippedSteps: skipped.map((step) => step.code),
        ...(handedOver ? { pocHandoverTo: handedOver } : {}),
      },
    });
  }
}

/** Kembali Dikerjakan: langkah gagal jadi Belum selesai, hasil & tanggal diajukan dikosongkan. Kesimpulan tetap, diisi ulang di dialog. */
async function resetSubmission(tx: Tx, jobId: string) {
  await tx.engineerJobStep.updateMany({ where: { jobId, status: "FAILED" }, data: { status: "PENDING" } });
  return tx.engineerJob.update({ where: { id: jobId }, data: { status: "IN_PROGRESS", result: null, submittedAt: null, completedById: null } });
}

/** Dikembalikan pemeriksa (alasannya tersimpan di approval): engineer memperbaiki lalu menyelesaikan lagi. */
export async function returnReviewedJob(tx: Tx, jobId: string, actorId: string | null) {
  const job = await lockReviewedJob(tx, jobId);
  const after = await resetSubmission(tx, jobId);
  if (actorId) {
    await logAudit(tx, {
      actorId,
      action: "UPDATE",
      entity: "EngineerJob",
      entityId: jobId,
      before: { status: job.status, result: job.result },
      after: { status: after.status, returned: true },
    });
  }
}

/**
 * Tutup pemeriksaan yang masih berjalan karena pekerjaannya dibatalkan / opportunity-nya Lost atau dihapus: level yang belum
 * memutuskan → REJECTED dengan `note` (bukan penolakan; tanpa email), lalu pekerjaan kembali Dikerjakan supaya pemanggil
 * menutupnya seperti biasa. Pengajuan & pekerjaannya sudah dikunci pemanggil.
 */
export async function withdrawJobReview(tx: Tx, actorId: string, jobId: string, note: string) {
  const request = await tx.approvalRequest.findUnique({ where: { module_entityId: { module: "ENGINEER_JOB", entityId: jobId } } });
  if (request?.status === "PENDING") {
    const now = new Date();
    await tx.approvalRequestStep.updateMany({
      where: { requestId: request.id, status: { in: ["PENDING", "WAITING"] } },
      data: { status: "REJECTED", note, actedById: actorId, actedAt: now },
    });
    await tx.approvalRequest.update({ where: { id: request.id }, data: { status: "REJECTED", currentLevel: null, completedAt: now } });
  }
  return resetSubmission(tx, jobId);
}
