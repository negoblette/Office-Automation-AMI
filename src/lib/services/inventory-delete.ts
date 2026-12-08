// Hapus data inventaris oleh Admin (2026-12-08, keputusan user — membersihkan data uji coba di produksi). Soft delete
// (aturan proyek: data tidak benar-benar hilang, bisa dipulihkan IT), alasan wajib, audit DELETE memuat isi lengkap.
// - Peminjaman: hanya status akhir (Selesai / Dibatalkan / Ditolak) — tidak ada unit yang tertahan & tidak ada approval yang
//   masih berjalan. Approval-nya disembunyikan (`ApprovalRequest.entityDeletedAt`).
// - Penerimaan barang: unit-unitnya ikut dihapus; ditolak bila ada unit yang masih punya riwayat peminjaman (yang belum
//   dihapus) atau pernah diserahkan ke karyawan.
// - Nomor PTF / HAF dibebaskan (`freedFormNumber`) supaya Admin bisa mengatur ulang counter di Setting → Inventaris; serial
//   number unit penerimaan yang dihapus dikosongkan supaya unit aslinya kelak bisa dicatat lagi. Nilai asli ada di audit.
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isDeletableLoanStatus } from "@/lib/demo-loan";
import type { RequestMeta } from "@/lib/request-meta";
import type { InventoryDeleteInput } from "@/lib/validators/demo-loan";
import { ForbiddenError, lockApprovalOf } from "./approval";
import { logAudit } from "./audit";
import type { LoanActor } from "./demo-loan";
import { ServiceError } from "./errors";
import { freedFormNumber } from "./numbering";

type Tx = Prisma.TransactionClient;

/** Baris tanpa hitungan relasi `_count` (untuk snapshot audit). */
function withoutCount<T extends { _count: unknown }>(row: T): Omit<T, "_count"> {
  const plain: Partial<T> = { ...row };
  delete plain._count;
  return plain as Omit<T, "_count">;
}

function assertAdmin(actor: LoanActor, what: string) {
  if (actor.role !== "ADMIN") throw new ForbiddenError(`Hanya Admin yang bisa menghapus ${what}`);
}

/** Hapus satu peminjaman (Admin). Nomor PTF & HAF-nya bebas dipakai lagi; approval-nya tidak tampil lagi. */
export async function deleteDemoLoan(db: PrismaClient, actor: LoanActor, loanId: string, input: InventoryDeleteInput, meta?: RequestMeta) {
  assertAdmin(actor, "peminjaman");
  return db.$transaction(async (tx: Tx) => {
    // Urutan kunci seragam: pengajuan dulu, baru peminjaman (sama dengan aksi peminjaman lain).
    await lockApprovalOf(tx, "DEMO_LOAN", loanId);
    await tx.$queryRaw`SELECT id FROM "DemoLoan" WHERE id = ${loanId} FOR UPDATE`;
    const loan = await tx.demoLoan.findUnique({
      where: { id: loanId },
      include: { items: { orderBy: { id: "asc" } }, extensions: { select: { id: true } }, releases: { select: { id: true } }, pickups: true },
    });
    if (!loan || loan.deletedAt) throw new ServiceError("Peminjaman tidak ditemukan atau sudah dihapus");
    if (!isDeletableLoanStatus(loan.status)) {
      throw new ServiceError("Hanya peminjaman yang Selesai, Dibatalkan, atau Ditolak yang bisa dihapus. Selesaikan dulu peminjaman ini lewat alurnya.");
    }

    const now = new Date();
    await tx.demoLoan.update({
      where: { id: loan.id },
      data: {
        deletedAt: now,
        number: freedFormNumber(loan.number, loan.id),
        hafNumber: loan.hafNumber ? freedFormNumber(loan.hafNumber, loan.id) : null,
      },
    });
    // Semua approval milik peminjaman ini (pengajuan, verifikasi pengecekan, perpanjangan, pengembalian sebagian) sudah
    // diputuskan — status akhir — jadi cukup disembunyikan.
    await tx.approvalRequest.updateMany({
      where: {
        OR: [
          { module: { in: ["DEMO_LOAN", "DEMO_LOAN_RETURN"] }, entityId: loan.id },
          { module: "DEMO_LOAN_EXTENSION", entityId: { in: loan.extensions.map((extension) => extension.id) } },
          { module: "DEMO_LOAN_RELEASE", entityId: { in: loan.releases.map((release) => release.id) } },
        ],
      },
      data: { entityDeletedAt: now },
    });
    await logAudit(tx, {
      actorId: actor.id,
      action: "DELETE",
      entity: "DemoLoan",
      entityId: loan.id,
      before: loan,
      after: { deletedAt: now, reason: input.reason, freedNumbers: [loan.number, loan.hafNumber].filter(Boolean) },
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });
    return { number: loan.number };
  });
}

/**
 * Hapus satu penerimaan barang (Admin) beserta unit-unitnya. Unit yang masih punya riwayat peminjaman yang belum dihapus,
 * atau pernah diserahkan ke karyawan, membuatnya ditolak — hapus dulu peminjamannya. Pengembalian ke principal /
 * distributor milik penerimaan ini ikut tersembunyi; nomor HAF & PTF-nya dibebaskan.
 */
export async function deleteGoodsReceipt(db: PrismaClient, actor: LoanActor, receiptId: string, input: InventoryDeleteInput, meta?: RequestMeta) {
  assertAdmin(actor, "penerimaan barang");
  return db.$transaction(async (tx: Tx) => {
    // Urutan kunci: unit dulu, baru penerimaan — sama dengan pengembalian barang (`returnGoods` mengunci unit lalu menulis
    // baris yang merujuk penerimaan), supaya dua transaksi tidak saling menunggu.
    const unitIds = (await tx.asset.findMany({ where: { receiptId }, select: { id: true } })).map((unit) => unit.id).sort();
    if (unitIds.length) await tx.$queryRaw`SELECT id FROM "Asset" WHERE id IN (${Prisma.join(unitIds)}) ORDER BY id FOR UPDATE`;
    await tx.$queryRaw`SELECT id FROM "GoodsReceipt" WHERE id = ${receiptId} FOR UPDATE`;
    const receipt = await tx.goodsReceipt.findUnique({ where: { id: receiptId }, include: { returns: { include: { items: true } } } });
    if (!receipt || receipt.deletedAt) throw new ServiceError("Penerimaan barang tidak ditemukan atau sudah dihapus");

    const units = await tx.asset.findMany({
      where: { receiptId },
      orderBy: { id: "asc" },
      include: { _count: { select: { assignments: true, loanItems: { where: { loan: { deletedAt: null } } } } } },
    });
    const used = units.filter((unit) => unit._count.loanItems > 0 || unit._count.assignments > 0);
    if (used.length) {
      const names = used.map((unit) => `${unit.deviceName}${unit.serialNo ? ` (SN ${unit.serialNo})` : ""}`).join(", ");
      throw new ServiceError(
        `Penerimaan ini belum bisa dihapus — unit berikut punya riwayat peminjaman atau serah terima ke karyawan: ${names}. Hapus dulu peminjamannya (yang sudah Selesai / Dibatalkan / Ditolak); unit yang pernah diserahkan ke karyawan tidak bisa dihapus.`,
      );
    }

    const now = new Date();
    for (const unit of units.map(withoutCount)) {
      const after = await tx.asset.update({
        where: { id: unit.id },
        // Unit yang masih di AMI ikut dihapus (keluar dari Daftar Unit, rak dikosongkan); serial dibebaskan untuk semua.
        data: unit.deletedAt ? { serialNo: null } : { serialNo: null, deletedAt: now, rackId: null, rackPosition: null },
      });
      await logAudit(tx, {
        actorId: actor.id,
        action: unit.deletedAt ? "UPDATE" : "DELETE",
        entity: "Asset",
        entityId: unit.id,
        before: unit,
        after: { ...after, deletedWithReceiptId: receipt.id, reason: input.reason },
        ip: meta?.ip,
        userAgent: meta?.userAgent,
      });
    }
    for (const goodsReturn of receipt.returns) {
      await tx.goodsReturn.update({ where: { id: goodsReturn.id }, data: { number: freedFormNumber(goodsReturn.number, goodsReturn.id) } });
    }
    await tx.goodsReceipt.update({ where: { id: receipt.id }, data: { deletedAt: now, hafNumber: freedFormNumber(receipt.hafNumber, receipt.id) } });
    await logAudit(tx, {
      actorId: actor.id,
      action: "DELETE",
      entity: "GoodsReceipt",
      entityId: receipt.id,
      before: { ...receipt, units: units.map(withoutCount) },
      after: {
        deletedAt: now,
        reason: input.reason,
        freedNumbers: [receipt.hafNumber, ...receipt.returns.map((goodsReturn) => goodsReturn.number)],
      },
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });
    return { hafNumber: receipt.hafNumber, unitCount: units.filter((unit) => !unit.deletedAt).length };
  });
}
