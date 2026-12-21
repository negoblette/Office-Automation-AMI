// Penyelesaian sebagian peminjaman yang Perlu Tindak Lanjut (2026-12-08, permintaan user: 28 unit distributor dipinjam
// customer, 26 sudah kembali & harus segera dikembalikan ke distributor, 2 masih di customer). Semua langkah Operational:
//  - Hasil tindak lanjut bisa diisi per unit (centang unit rusak / tidak lengkap → hasil + catatan), tidak harus semua.
//  - "Selesaikan unit yang sudah kembali": centang unit Baik / yang hasil tindak lanjutnya sudah diisi → verifikasi
//    pengembalian sebagian (approval DEMO_LOAN_RELEASE, flow DEMO_LOAN_RETURN = Ko Yosep). Disetujui → unit bebas
//    (`releasedAt`, demo-loan-release-effects.ts); semua unit bebas → Selesai. Ditolak → unit tetap tertahan, ajukan lagi.
//  - "Jadwalkan pengambilan sisa unit": unit yang masih di peminjam (dicatat Tidak lengkap saat pengecekan) diambil
//    susulan — HAF nomor sama, hanya memuat unit pengambilan itu.
// Unit yang masih di customer TIDAK punya kondisi sendiri (keputusan user 2026-12-08): dicatat Tidak lengkap + keterangan.
// Pengingat tetap lewat email tindak lanjut mingguan ke PIC & Operational (demo-loan-reminder.ts).
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { FLOW_MODULE_OF } from "@/lib/approval-modules";
import { addDaysIso, followUpBlockReason, type LoanItemProgress, MAX_PICKUP_AHEAD_DAYS, needsFollowUp, releaseBlockReason } from "@/lib/demo-loan";
import { formatDate, fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import type { LoanReleaseInput, RemainingPickupInput, UnitFollowUpInput } from "@/lib/validators/demo-loan";
import { type ApprovalNotification, buildApproval } from "./approval";
import { logAudit } from "./audit";
import type { LoanActor } from "./demo-loan";
import { loanEventSnapshot } from "./demo-loan-release-effects";
import { ServiceError } from "./errors";
import { assertOperational } from "./inventory-access";

type Tx = Prisma.TransactionClient;

/** Kunci baris peminjaman (Perlu Tindak Lanjut) + unitnya, beserta tanda unit yang sedang menunggu verifikasi sebagian. */
async function lockFollowUpLoan(tx: Tx, loanId: string) {
  await tx.$queryRaw`SELECT id FROM "DemoLoan" WHERE id = ${loanId} FOR UPDATE`;
  const loan = await tx.demoLoan.findUnique({
    where: { id: loanId },
    include: { items: { orderBy: { id: "asc" }, include: { releaseItems: { where: { release: { status: "PENDING" } }, select: { id: true } } } } },
  });
  if (!loan) throw new ServiceError("Peminjaman tidak ditemukan");
  if (loan.status !== "FOLLOW_UP") throw new ServiceError("Peminjaman ini tidak sedang menunggu tindak lanjut");
  return loan;
}

type LockedItem = Awaited<ReturnType<typeof lockFollowUpLoan>>["items"][number];

export const progressOf = (item: {
  returnCondition: LoanItemProgress["returnCondition"];
  resolvedCondition: LoanItemProgress["resolvedCondition"];
  releasedAt: Date | null;
  releaseItems: unknown[];
}): LoanItemProgress => ({
  returnCondition: item.returnCondition,
  resolvedCondition: item.resolvedCondition,
  released: Boolean(item.releasedAt),
  releasePending: item.releaseItems.length > 0,
});

const unitName = (item: { deviceName: string; serialNo: string | null }) => `${item.deviceName}${item.serialNo ? ` (SN ${item.serialNo})` : ""}`;

/** Unit yang dicentang, urut seperti di peminjaman. Unit yang bukan milik peminjaman ini ditolak. */
function pickItems(items: LockedItem[], itemIds: string[]): LockedItem[] {
  const wanted = new Set(itemIds);
  const picked = items.filter((item) => wanted.has(item.id));
  if (picked.length !== wanted.size) {
    throw new ServiceError("Ada unit yang bukan bagian peminjaman ini. Muat ulang halaman lalu pilih lagi.", "itemIds");
  }
  return picked;
}

/** Tolak bila ada unit yang tidak memenuhi syarat; pesan menyebut unit & alasannya. */
function assertAllowed(items: LockedItem[], reasonOf: (item: LockedItem) => string | null, intro: string) {
  const blocked = items.flatMap((item) => {
    const reason = reasonOf(item);
    return reason ? [`${unitName(item)} — ${reason.toLowerCase()}`] : [];
  });
  if (blocked.length) throw new ServiceError(`${intro}: ${blocked.join("; ")}. Hapus centangnya lalu coba lagi.`, "itemIds");
}

/** Cuplikan unit tanpa relasi (untuk audit). */
function plainItem(item: LockedItem) {
  const plain: Partial<LockedItem> = { ...item };
  delete plain.releaseItems;
  return plain as Omit<LockedItem, "releaseItems">;
}

/**
 * Isi hasil tindak lanjut per unit (Operational). Sejak 2026-12-18 setiap unit membawa hasil & catatannya sendiri (sudah
 * lengkap / diperbaiki → kondisi akhir Baik; tetap rusak / tidak lengkap → kondisi akhir sama), jadi unit dengan hasil
 * berbeda tidak bisa tertukar. Hanya unit yang dikirim yang diubah. Boleh mengubah hasil yang sudah diisi selama unitnya
 * belum diselesaikan / sedang diverifikasi.
 */
export async function resolveLoanUnits(db: PrismaClient, actor: LoanActor, loanId: string, input: UnitFollowUpInput) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor);
    const loan = await lockFollowUpLoan(tx, loanId);
    if (input.units.length === 0) throw new ServiceError("Pilih hasil minimal untuk 1 unit", "units");
    const results = new Map(input.units.map((unit) => [unit.itemId, unit]));
    const picked = pickItems(loan.items, [...results.keys()]);
    assertAllowed(picked, (item) => followUpBlockReason(progressOf(item)), "Hasil tindak lanjut unit berikut tidak bisa diisi");
    const now = new Date();
    for (const item of picked) {
      const unit = results.get(item.id)!;
      await tx.demoLoanItem.update({
        where: { id: item.id },
        data: { resolvedCondition: unit.result === "RESOLVED" ? "GOOD" : item.returnCondition, resolvedNote: unit.note, resolvedAt: now },
      });
    }
    const afterItems = await tx.demoLoanItem.findMany({ where: { id: { in: picked.map((item) => item.id) } }, orderBy: { id: "asc" } });
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: "DemoLoan",
      entityId: loanId,
      before: loanEventSnapshot("UNIT_FOLLOW_UP", loan, picked.map(plainItem)),
      after: loanEventSnapshot("UNIT_FOLLOW_UP", loan, afterItems),
    });
    return { loanId, count: picked.length };
  });
}

/**
 * Selesaikan unit yang sudah kembali (Operational): verifikasi pengembalian sebagian untuk unit yang dicentang — kembali
 * Baik, atau rusak / tidak lengkap yang hasil tindak lanjutnya sudah diisi, belum diselesaikan & tidak sedang diverifikasi.
 * Kirim `notifications` (email approval) setelah commit. Flow tanpa level / semua level terlewati → langsung disetujui
 * (efek final berjalan di transaksi ini); `loanStatus` dibaca ulang (RETURNED bila unit terakhir ikut bebas).
 */
export async function submitLoanRelease(db: PrismaClient, actor: LoanActor, loanId: string, input: LoanReleaseInput) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor);
    const loan = await lockFollowUpLoan(tx, loanId);
    const picked = pickItems(loan.items, input.itemIds);
    assertAllowed(picked, (item) => releaseBlockReason(progressOf(item)), "Unit berikut belum bisa diselesaikan");
    const release = await tx.demoLoanRelease.create({
      data: { loanId, requesterId: actor.id, note: input.note, items: { create: picked.map((item) => ({ itemId: item.id })) } },
      include: { items: true },
    });
    await logAudit(tx, { actorId: actor.id, action: "CREATE", entity: "DemoLoanRelease", entityId: release.id, after: release });
    const approval = await buildApproval(tx, {
      module: "DEMO_LOAN_RELEASE",
      entityId: release.id,
      entityNumber: loan.number,
      requesterId: actor.id,
      flowModule: FLOW_MODULE_OF.DEMO_LOAN_RELEASE,
    });
    const after = await tx.demoLoan.findUniqueOrThrow({ where: { id: loanId }, select: { status: true } });
    return { releaseId: release.id, status: approval.status, loanStatus: after.status, notifications: approval.notifications as ApprovalNotification[] };
  });
}

/**
 * Jadwalkan pengambilan sisa unit (Operational): unit yang masih di peminjam (rusak / tidak lengkap, hasil belum diisi)
 * diambil susulan oleh kurir AMI. Nomor HAF tetap nomor peminjaman; HAF pengambilan ini hanya memuat unit yang dicentang
 * ("kuantitas disesuaikan"). Unit yang dijadwalkan lagi pindah ke pengambilan terbaru.
 */
export async function scheduleRemainingPickup(db: PrismaClient, actor: LoanActor, loanId: string, input: RemainingPickupInput, today = toJakartaIsoDate()) {
  return db.$transaction(async (tx) => {
    await assertOperational(tx, actor);
    const loan = await lockFollowUpLoan(tx, loanId);
    if (!loan.hafNumber) throw new ServiceError("Peminjaman ini belum punya nomor HAF");
    const picked = pickItems(loan.items, input.itemIds);
    assertAllowed(
      picked,
      (item) => (needsFollowUp(progressOf(item)) ? null : "sudah kembali / hasil tindak lanjutnya sudah diisi"),
      "Hanya unit yang masih rusak / tidak lengkap (belum diisi hasilnya) yang bisa diambil susulan",
    );
    const checkedIso = loan.returnedAt ? toJakartaIsoDate(loan.returnedAt) : null;
    if (checkedIso && input.pickupDate < checkedIso) {
      throw new ServiceError(`Tanggal pengambilan tidak boleh sebelum tanggal pengecekan (${formatDate(`${checkedIso}T00:00:00Z`)})`, "pickupDate");
    }
    if (input.pickupDate > addDaysIso(today, MAX_PICKUP_AHEAD_DAYS)) {
      throw new ServiceError(`Tanggal pengambilan paling lambat ${MAX_PICKUP_AHEAD_DAYS} hari dari hari ini`, "pickupDate");
    }
    const courier = await tx.employee.findUnique({ where: { id: input.courierId }, select: { status: true } });
    if (courier?.status !== "ACTIVE") throw new ServiceError("Kurir harus karyawan aktif", "courierId");
    const pickup = await tx.demoLoanPickup.create({
      data: { loanId, pickupDate: fromIsoDate(input.pickupDate), courierId: input.courierId, preparedById: actor.id },
    });
    await tx.demoLoanItem.updateMany({ where: { id: { in: picked.map((item) => item.id) } }, data: { pickupId: pickup.id } });
    await logAudit(tx, { actorId: actor.id, action: "CREATE", entity: "DemoLoanPickup", entityId: pickup.id, after: { ...pickup, itemIds: input.itemIds } });
    const afterItems = await tx.demoLoanItem.findMany({ where: { id: { in: picked.map((item) => item.id) } }, orderBy: { id: "asc" } });
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: "DemoLoan",
      entityId: loanId,
      before: loanEventSnapshot("REMAINING_PICKUP", loan, picked.map(plainItem)),
      after: loanEventSnapshot("REMAINING_PICKUP", loan, afterItems, { pickupDate: input.pickupDate }),
    });
    return { pickupId: pickup.id, hafNumber: loan.hafNumber };
  });
}

/** Peminjaman milik verifikasi pengembalian sebagian (link email / lonceng / Approval → halaman detail peminjaman). */
export async function loanIdOfRelease(db: PrismaClient, releaseId: string): Promise<string | null> {
  const release = await db.demoLoanRelease.findUnique({ where: { id: releaseId }, select: { loanId: true } });
  return release?.loanId ?? null;
}
