// Efek approval verifikasi pengembalian sebagian (2026-12-08, modul DEMO_LOAN_RELEASE, memakai Approval Flow
// DEMO_LOAN_RETURN — default Ko Yosep). Dipanggil approval engine di dalam transaksi keputusan (approval-effects.ts).
// Modul terpisah dari demo-loan-release.ts supaya tidak ada impor melingkar (service memakai approval engine, engine
// memakai efek ini). Audit DemoLoan memuat HANYA unit yang terlibat + penanda `event`, supaya Riwayat Unit menampilkan
// kejadiannya untuk unit itu saja (asset-history.ts) dan unit lain di peminjaman tidak terbaca "dikeluarkan".
import type { DemoLoan, DemoLoanItem, Prisma } from "@/generated/prisma/client";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";

type Tx = Prisma.TransactionClient;

/** Kejadian penyelesaian sebagian yang dicatat di audit DemoLoan (dibaca Riwayat Unit). */
export type LoanUnitEvent = "UNIT_FOLLOW_UP" | "REMAINING_PICKUP" | "RELEASE_APPROVED" | "RELEASE_REJECTED";

/** Cuplikan audit DemoLoan untuk satu kejadian: data peminjaman yang dibaca Riwayat Unit + unit yang terlibat saja. */
export function loanEventSnapshot(
  event: LoanUnitEvent,
  loan: Pick<DemoLoan, "number" | "borrowerName" | "status" | "hafNumber">,
  items: DemoLoanItem[],
  extra: Record<string, unknown> = {},
) {
  return { event, number: loan.number, borrowerName: loan.borrowerName, status: loan.status, hafNumber: loan.hafNumber, ...extra, items };
}

/** Verifikasi + peminjamannya (baris peminjaman dikunci; urutan kunci pengajuan → peminjaman seperti aksi lain). */
async function lockRelease(tx: Tx, releaseId: string) {
  const release = await tx.demoLoanRelease.findUniqueOrThrow({ where: { id: releaseId }, include: { items: { select: { itemId: true } } } });
  await tx.$queryRaw`SELECT id FROM "DemoLoan" WHERE id = ${release.loanId} FOR UPDATE`;
  const loan = await tx.demoLoan.findUniqueOrThrow({ where: { id: release.loanId }, include: { items: { orderBy: { id: "asc" } } } });
  const itemIds = new Set(release.items.map((item) => item.itemId));
  return { release, loan, itemIds, involved: loan.items.filter((item) => itemIds.has(item.id)) };
}

/**
 * Disetujui final: unit yang diajukan bebas (`releasedAt`) — bisa dipinjam lagi atau dikembalikan ke principal /
 * distributor walau unit lain masih ditindaklanjuti. Semua unit peminjaman sudah bebas → peminjaman Selesai.
 */
export async function applyApprovedRelease(tx: Tx, releaseId: string, approvedAt: Date, actorId: string | null) {
  const { release, loan, itemIds, involved } = await lockRelease(tx, releaseId);
  if (release.status !== "PENDING") throw new ServiceError("Verifikasi pengembalian sebagian ini sudah tidak menunggu approval");
  if (loan.status !== "FOLLOW_UP") throw new ServiceError("Peminjaman ini tidak sedang menunggu tindak lanjut — tolak saja pengajuannya.");
  await tx.demoLoanItem.updateMany({ where: { id: { in: [...itemIds] } }, data: { releasedAt: approvedAt } });
  const decided = await tx.demoLoanRelease.update({ where: { id: releaseId }, data: { status: "APPROVED", decidedAt: approvedAt } });
  await logAudit(tx, { actorId, action: "UPDATE", entity: "DemoLoanRelease", entityId: releaseId, before: release, after: decided });
  const allReleased = loan.items.every((item) => item.releasedAt || itemIds.has(item.id));
  // Unit terakhir bebas → Selesai; yang menutup tindak lanjut = Operational yang mengajukan verifikasi terakhir.
  const after = allReleased
    ? await tx.demoLoan.update({
        where: { id: loan.id },
        data: { status: "RETURNED", followUpResolvedAt: approvedAt, followUpResolvedById: release.requesterId },
      })
    : loan;
  const afterItems = await tx.demoLoanItem.findMany({ where: { id: { in: [...itemIds] } }, orderBy: { id: "asc" } });
  await logAudit(tx, {
    actorId,
    action: "UPDATE",
    entity: "DemoLoan",
    entityId: loan.id,
    before: loanEventSnapshot("RELEASE_APPROVED", loan, involved),
    after: loanEventSnapshot("RELEASE_APPROVED", after, afterItems, { releaseId, completed: allReleased }),
  });
}

/** Ditolak (alasan wajib, di ApprovalRequestStep): unit tetap tertahan; Operational bisa memperbaiki lalu mengajukan lagi. */
export async function rejectRelease(tx: Tx, releaseId: string, actorId: string | null) {
  const { release, loan, involved } = await lockRelease(tx, releaseId);
  if (release.status !== "PENDING") return;
  const after = await tx.demoLoanRelease.update({ where: { id: releaseId }, data: { status: "REJECTED", decidedAt: new Date() } });
  await logAudit(tx, { actorId, action: "UPDATE", entity: "DemoLoanRelease", entityId: releaseId, before: release, after });
  await logAudit(tx, {
    actorId,
    action: "UPDATE",
    entity: "DemoLoan",
    entityId: loan.id,
    before: loanEventSnapshot("RELEASE_REJECTED", loan, involved),
    after: loanEventSnapshot("RELEASE_REJECTED", loan, involved, { releaseId }),
  });
}
