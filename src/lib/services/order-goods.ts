// Barang pesanan customer (2026-12-11, keputusan user): barang yang dibeli untuk opportunity Win diterima & dikirim oleh
// Operational, lalu tersambung ke pekerjaan Implementation engineer.
// - Terpisah dari Penerimaan Barang (`goods-receipt.ts`, barang pinjaman): barang milik customer TIDAK masuk Daftar Unit,
//   jadi tidak bisa dipinjamkan sebagai unit demo.
// - Boleh datang bertahap. Ditandai lengkap → langkah "Barang datang" selesai & engineer diberi tahu.
// - Engineer mengatur jadwal (`scheduleImplementation`) → Operational menandai Sudah Dikirim → timer Implementation mulai
//   (`EngineerJob.dueDate`, lamanya dari Setting → Engineer).
// - Tertaut ke opportunity, bukan ke pekerjaannya: customer yang hanya beli barang tetap bisa dicatat, dan PO nanti tinggal
//   disambungkan ke sini.
// - Nomor HAF mengikuti aturan lama (semua barang masuk = HAF, satu counter). TODO: user belum memutuskan final.
// Urutan kunci: opportunity → pekerjaan engineer.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { addDaysIso } from "@/lib/demo-loan";
import { isWorkableJob, OPEN_JOB_STATUSES } from "@/lib/engineer";
import { formatDate, fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import type { RequestMeta } from "@/lib/request-meta";
import type { InventoryDeleteInput } from "@/lib/validators/demo-loan";
import type { OrderReceiptInput, OrderSentInput } from "@/lib/validators/order-goods";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { lockJob, stepOf } from "./engineer-job";
import { getEngineerTimers } from "./engineer-setting";
import { ServiceError } from "./errors";
import { assertInventoryPic, assertOperational } from "./inventory-access";
import { freedFormNumber, nextHafNumber } from "./numbering";
import { lockOpportunity } from "./sales-opportunity";

type Tx = Prisma.TransactionClient;

const OPERATIONAL_ONLY = "Hanya Operational yang bisa memproses barang pesanan. Operational ditunjuk Admin di Setting → Inventaris & Rak.";

/** Penerimaan terakhir yang ditandai lengkap; `null` = pesanan belum lengkap. */
async function completingReceipt(tx: Tx, opportunityId: string) {
  return tx.orderReceipt.findFirst({ where: { opportunityId, deletedAt: null, complete: true }, orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }] });
}

/**
 * Samakan langkah "Barang datang" pekerjaan yang masih berjalan dengan keadaan pesanannya: lengkap → selesai (juga bila tadinya
 * dilewati), belum lengkap → kembali menunggu. Panggil setelah opportunity dikunci.
 */
async function syncArrivalStep(tx: Tx, actorId: string, opportunityId: string) {
  const receipt = await completingReceipt(tx, opportunityId);
  const open = await tx.engineerJob.findMany({
    where: { opportunityId, type: "IMPLEMENTATION", status: { in: [...OPEN_JOB_STATUSES] } },
    orderBy: { id: "asc" },
    select: { id: true },
  });
  for (const { id } of open) {
    const job = await lockJob(tx, id);
    if (!job) continue;
    const before = stepOf(job, "ARRIVAL");
    if (!receipt && before.status !== "DONE") continue;
    if (!receipt && stepOf(job, "DELIVERY").status === "DONE") throw new ServiceError("Barangnya sudah dikirim ke customer. Batalkan pengirimannya dulu.");
    const after = await tx.engineerJobStep.update({
      where: { id: before.id },
      data: receipt
        ? { status: "DONE", date: receipt.receivedDate, filledById: actorId, filledAt: new Date() }
        : { status: "PENDING", date: null, filledById: null, filledAt: null },
    });
    await logAudit(tx, { actorId, action: "UPDATE", entity: "EngineerJobStep", entityId: before.id, before, after });
  }
}

/** Catat barang pesanan yang datang; HAF langsung bisa dicetak. */
export async function receiveOrder(db: PrismaClient, actor: Actor, opportunityId: string, input: OrderReceiptInput, today = toJakartaIsoDate()) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor, OPERATIONAL_ONLY);
    await lockOpportunity(tx, opportunityId);
    const opportunity = await tx.salesOpportunity.findFirst({ where: { id: opportunityId, deletedAt: null }, select: { status: true } });
    if (!opportunity) throw new ServiceError("Pesanan tidak ditemukan");
    if (opportunity.status !== "WON") throw new ServiceError("Barang pesanan hanya bisa diterima untuk opportunity Win");
    if (await completingReceipt(tx, opportunityId)) throw new ServiceError("Pesanan ini sudah ditandai lengkap. Tandai belum lengkap dulu di Riwayat.");
    if (input.receivedDate > today) throw new ServiceError("Tanggal terima tidak boleh di masa depan", "receivedDate");
    await assertInventoryPic(tx, input.picId);
    const receiver = await tx.employee.findUnique({ where: { id: input.receiverId }, select: { status: true } });
    if (receiver?.status !== "ACTIVE") throw new ServiceError("Penerima harus karyawan aktif", "receiverId");

    const { items, completeness, receivedDate, ...data } = input;
    const receipt = await tx.orderReceipt.create({
      data: {
        ...data,
        opportunityId,
        hafNumber: await nextHafNumber(tx, input.ownerName, fromIsoDate(today)),
        receivedDate: fromIsoDate(receivedDate),
        complete: completeness === "COMPLETE",
        preparedById: actor.id,
        items: { create: items.map((item, index) => ({ ...item, sortOrder: index })) },
      },
      include: { items: true },
    });
    await logAudit(tx, { actorId: actor.id, action: "CREATE", entity: "OrderReceipt", entityId: receipt.id, after: receipt });
    if (receipt.complete) await syncArrivalStep(tx, actor.id, opportunityId);
    return receipt;
  });
}

/** Tandai pesanan lengkap (pada penerimaan terakhirnya) atau kembalikan jadi belum lengkap. */
export async function setOrderComplete(db: PrismaClient, actor: Actor, opportunityId: string, complete: boolean) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor, OPERATIONAL_ONLY);
    await lockOpportunity(tx, opportunityId);
    const latest = await tx.orderReceipt.findFirst({ where: { opportunityId, deletedAt: null }, orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }] });
    if (!latest) throw new ServiceError("Belum ada barang yang diterima untuk pesanan ini");
    if (Boolean(await completingReceipt(tx, opportunityId)) === complete) return;
    await tx.orderReceipt.updateMany({ where: complete ? { id: latest.id } : { opportunityId, deletedAt: null }, data: { complete } });
    await syncArrivalStep(tx, actor.id, opportunityId);
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "OrderReceipt", entityId: latest.id, before: { complete: !complete }, after: { complete } });
  });
}

/** Hapus penerimaan yang salah catat (Admin, alasan wajib). Soft delete; nomor HAF-nya bebas dipakai lagi. */
export async function deleteOrderReceipt(db: PrismaClient, actor: Actor, receiptId: string, input: InventoryDeleteInput, meta?: RequestMeta) {
  if (actor.role !== "ADMIN") throw new ServiceError("Hanya Admin yang bisa menghapus penerimaan barang");
  return db.$transaction(async (tx) => {
    const target = await tx.orderReceipt.findFirst({ where: { id: receiptId, deletedAt: null }, select: { opportunityId: true } });
    if (!target) throw new ServiceError("Penerimaan barang tidak ditemukan atau sudah dihapus");
    await lockOpportunity(tx, target.opportunityId);
    // Dibaca ulang setelah dikunci: dua penghapusan bersamaan tidak diproses dua kali.
    const before = await tx.orderReceipt.findFirst({ where: { id: receiptId, deletedAt: null }, include: { items: true } });
    if (!before) throw new ServiceError("Penerimaan barang tidak ditemukan atau sudah dihapus");
    const deletedAt = new Date();
    await tx.orderReceipt.update({ where: { id: receiptId }, data: { deletedAt, hafNumber: freedFormNumber(before.hafNumber, before.id) } });
    if (before.complete) await syncArrivalStep(tx, actor.id, before.opportunityId);
    await logAudit(tx, {
      actorId: actor.id,
      action: "DELETE",
      entity: "OrderReceipt",
      entityId: receiptId,
      before,
      after: { deletedAt, reason: input.reason, freedNumbers: [before.hafNumber] },
      ip: meta?.ip,
      userAgent: meta?.userAgent,
    });
    return { hafNumber: before.hafNumber };
  });
}

/** Pekerjaan Implementation yang barangnya bisa diproses Operational. */
async function lockSendable(tx: Tx, jobId: string) {
  const job = await lockJob(tx, jobId);
  if (!job || job.type !== "IMPLEMENTATION") throw new ServiceError("Pekerjaan tidak ditemukan");
  if (!isWorkableJob(job.status)) throw new ServiceError("Pekerjaan ini belum punya engineer atau sudah ditutup");
  return job;
}

/** Barang sudah dikirim ke customer → langkah Pengiriman selesai dan timer Implementation mulai. */
export async function markOrderSent(db: PrismaClient, actor: Actor, jobId: string, input: OrderSentInput, today = toJakartaIsoDate()) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor, OPERATIONAL_ONLY);
    const job = await lockSendable(tx, jobId);
    const [arrival, before] = [stepOf(job, "ARRIVAL"), stepOf(job, "DELIVERY")];
    if (before.status !== "PENDING") throw new ServiceError(before.status === "DONE" ? "Barang ini sudah ditandai dikirim" : "Pengiriman dilewati oleh engineer");
    if (arrival.status === "PENDING") throw new ServiceError("Barangnya belum ditandai lengkap datang");
    if (!before.plannedDate) throw new ServiceError("Engineer belum mengatur jadwal kirim");
    if (input.sentDate > today) throw new ServiceError("Tanggal kirim tidak boleh di masa depan", "sentDate");
    if (arrival.date && input.sentDate < toJakartaIsoDate(arrival.date)) {
      throw new ServiceError(`Tanggal kirim tidak boleh sebelum barang datang (${formatDate(arrival.date, "short")})`, "sentDate");
    }
    const { implementationDays } = await getEngineerTimers(tx);
    const dueDate = fromIsoDate(addDaysIso(input.sentDate, implementationDays));
    const after = await tx.engineerJobStep.update({
      where: { id: before.id },
      data: { status: "DONE", date: fromIsoDate(input.sentDate), note: input.note, filledById: actor.id, filledAt: new Date() },
    });
    await tx.engineerJob.update({ where: { id: jobId }, data: { dueDate } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJobStep", entityId: before.id, before, after: { ...after, dueDate, implementationDays } });
    return { dueDate: toJakartaIsoDate(dueDate) };
  });
}

/** Salah tandai: pengiriman dibatalkan selama barang belum dipasang. Jadwalnya tetap, timernya berhenti. */
export async function cancelOrderSent(db: PrismaClient, actor: Actor, jobId: string) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor, OPERATIONAL_ONLY);
    const job = await lockSendable(tx, jobId);
    const before = stepOf(job, "DELIVERY");
    if (before.status !== "DONE") throw new ServiceError("Barang ini belum ditandai dikirim");
    if (stepOf(job, "INSTALLATION").status === "DONE") throw new ServiceError("Barangnya sudah dipasang engineer");
    const after = await tx.engineerJobStep.update({ where: { id: before.id }, data: { status: "PENDING", date: null, note: null, filledById: null, filledAt: null } });
    await tx.engineerJob.update({ where: { id: jobId }, data: { dueDate: null } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJobStep", entityId: before.id, before: { ...before, dueDate: job.dueDate }, after });
  });
}
