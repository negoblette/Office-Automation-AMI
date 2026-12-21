// Handover dari PoC ke tim Implementation (2026-12-18, keputusan user): TIDAK diisi siapa pun. Kesimpulan PoC — yang disusun
// PIC PoC dari catatan setiap langkah dan dilihat / diperbaiki dulu di dialog Selesaikan — dikirim otomatis ke langkah
// "Handover dari PoC" di Implementation opportunity yang sama setelah PoC selesai diperiksa (`applyReviewedJob`), atau saat
// Implementation diminta bila PoC-nya sudah selesai. Isinya salinan (`note`), jadi tim Implementation yang tidak ditugaskan di
// PoC tetap bisa membacanya. PoC dibuka lagi lalu selesai lagi → salinannya diperbarui selama Implementation belum ditutup.
// File ini sengaja tidak mengimpor `approval.ts` (dipanggil dari efek approval).
import type { Prisma } from "@/generated/prisma/client";
import { hasPocWork, OPEN_JOB_STATUSES, POC_HANDOVER_CODE, pocHandoverNote } from "@/lib/engineer";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";

type Tx = Prisma.TransactionClient;

/** PoC terakhir yang selesai diperiksa untuk opportunity ini (PoC, atau Tender yang langkah PoC-nya dikerjakan); `null` = tidak ada. */
async function latestPocSource(tx: Tx, opportunityId: string) {
  const jobs = await tx.engineerJob.findMany({
    where: { opportunityId, type: { in: ["POC", "TENDER"] }, status: "DONE", conclusion: { not: null }, completedAt: { not: null } },
    orderBy: { completedAt: "desc" },
    select: {
      number: true,
      type: true,
      result: true,
      conclusion: true,
      completedAt: true,
      picId: true,
      pic: { select: { email: true, employee: { select: { fullName: true } } } },
      steps: { select: { code: true, status: true } },
    },
  });
  return jobs.find((job) => hasPocWork(job.type, job.steps)) ?? null;
}

/** Isian langkah Handover dari sumbernya: tanggal = hari PoC selesai diperiksa, pengisi = PIC PoC. */
function handoverData(source: NonNullable<Awaited<ReturnType<typeof latestPocSource>>>) {
  return {
    status: "DONE" as const,
    date: fromIsoDate(toJakartaIsoDate(source.completedAt!)),
    note: pocHandoverNote({
      type: source.type,
      number: source.number,
      result: source.result,
      picName: source.pic ? (source.pic.employee?.fullName ?? source.pic.email) : null,
      conclusion: source.conclusion!,
    }),
    filledById: source.picId,
    filledAt: source.completedAt,
  };
}

/**
 * Isian awal langkah Handover saat Implementation diminta: sudah ada PoC selesai → langsung terisi; tidak ada PoC sama sekali →
 * Dilewati. Sejak 2026-12-21 Implementation tidak bisa diminta selama PoC / Tender berjalan (`blockedJobTypes`), jadi cabang
 * "menunggu (kosong)" hanya pengaman; Implementation lama yang sudah menunggu tetap terisi lewat `sendPocHandover`.
 */
export async function initialPocHandover(
  tx: Tx,
  opportunityId: string,
): Promise<{ status?: "DONE" | "SKIPPED"; date?: Date; note?: string; filledById?: string | null; filledAt?: Date | null }> {
  const source = await latestPocSource(tx, opportunityId);
  if (source) return handoverData(source);
  const running = await tx.engineerJob.count({ where: { opportunityId, type: { in: ["POC", "TENDER"] }, status: { in: [...OPEN_JOB_STATUSES] } } });
  return running ? {} : { status: "SKIPPED" };
}

/**
 * Kirim kesimpulan PoC ke Implementation yang masih berjalan (belum diajukan untuk diperiksa) di opportunity yang sama.
 * Dipanggil setelah pekerjaan PoC / Tender selesai diperiksa. Mengembalikan jumlah Implementation yang menerima.
 */
export async function sendPocHandover(tx: Tx, opportunityId: string): Promise<number> {
  const source = await latestPocSource(tx, opportunityId);
  if (!source) return 0;
  const { count } = await tx.engineerJobStep.updateMany({
    where: { code: POC_HANDOVER_CODE, job: { opportunityId, type: "IMPLEMENTATION", status: { in: ["REQUESTED", "ASSIGNED", "IN_PROGRESS"] } } },
    data: handoverData(source),
  });
  return count;
}
