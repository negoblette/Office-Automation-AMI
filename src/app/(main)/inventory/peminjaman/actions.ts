"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { inventoryEnabled } from "@/lib/features";
import { enqueueApprovalNotifications } from "@/lib/mail/approval-emails";
import { enqueueLoanFollowUpEmails } from "@/lib/mail/demo-loan-emails";
import { requestMeta } from "@/lib/request-meta";
import { deleteDemoLoan } from "@/lib/services/inventory-delete";
import {
  cancelDemoLoan,
  cancelLoanPickup,
  markDemoLoanDelivered,
  resolveLoanFollowUp,
  returnDemoLoan,
  reviseDemoLoan,
  scheduleLoanPickup,
  setItemSender,
  submitDemoLoan,
} from "@/lib/services/demo-loan";
import { cancelLoanExtension, requestLoanExtension } from "@/lib/services/demo-loan-extension";
import { resolveLoanUnits, scheduleRemainingPickup, submitLoanRelease } from "@/lib/services/demo-loan-release";
import {
  deliverDemoLoanSchema,
  demoLoanExtensionSchema,
  demoLoanSchema,
  inventoryDeleteSchema,
  itemSenderSchema,
  loanPickupSchema,
  loanReleaseSchema,
  remainingPickupSchema,
  resolveFollowUpSchema,
  returnDemoLoanSchema,
  unitFollowUpSchema,
} from "@/lib/validators/demo-loan";

// Peminjaman unit demo (Fase 16, Tahap 16.2). Persetujuan lewat Approval Center (approval engine, modul DEMO_LOAN);
// hak akses dicek ulang di service. Email di-enqueue SETELAH transaksi commit.

async function run<T>(action: (user: Awaited<ReturnType<typeof requireUser>>) => Promise<T>): Promise<ActionResult<T>> {
  const user = await requireUser();
  if (!inventoryEnabled(user)) return { ok: false, error: "Modul Inventaris sedang ditunda." };
  try {
    const data = await action(user);
    // Daftar, detail, lonceng, badge Approval & dashboard ikut berubah.
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

const id = (value: string) => z.string().min(1).max(64).parse(value);

export async function submitDemoLoanAction(values: unknown): Promise<ActionResult<{ loanId: string }>> {
  return run(async (user) => {
    const result = await submitDemoLoan(prisma, user, demoLoanSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { loanId: result.loanId };
  });
}

/** Ubah pengajuan yang belum disetujui; yang ditolak otomatis diajukan ulang (approval dari level 1). */
export async function reviseDemoLoanAction(loanId: string, values: unknown): Promise<ActionResult<{ loanId: string; resubmitted: boolean }>> {
  return run(async (user) => {
    const result = await reviseDemoLoan(prisma, user, id(loanId), demoLoanSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { loanId: result.loanId, resubmitted: result.resubmitted };
  });
}

export async function cancelDemoLoanAction(loanId: string): Promise<ActionResult> {
  return run(async (user) => {
    await cancelDemoLoan(prisma, user, id(loanId));
    return undefined;
  });
}

/**
 * Admin: hapus peminjaman yang Selesai / Dibatalkan / Ditolak (2026-12-08, mis. data uji coba). Soft delete, alasan
 * wajib; hak akses & status dicek ulang di service.
 */
export async function deleteDemoLoanAction(loanId: string, values: unknown): Promise<ActionResult<{ number: string }>> {
  return run(async (user) => deleteDemoLoan(prisma, user, id(loanId), inventoryDeleteSchema.parse(values), requestMeta(await headers())));
}

/** Operational: barang sudah diantar → status Dipinjam (Tahap 16.3). */
export async function markDeliveredAction(loanId: string, values: unknown): Promise<ActionResult> {
  return run(async (user) => {
    await markDemoLoanDelivered(prisma, user, id(loanId), deliverDemoLoanSchema.parse(values));
    return undefined;
  });
}

/** Operational: jadwalkan / ubah jadwal pengambilan → status Pengambilan, nomor HAF terbit (2026-11-19). */
export async function scheduleLoanPickupAction(loanId: string, values: unknown): Promise<ActionResult<{ hafNumber: string | null }>> {
  return run(async (user) => {
    const loan = await scheduleLoanPickup(prisma, user, id(loanId), loanPickupSchema.parse(values));
    return { hafNumber: loan.hafNumber };
  });
}

/** Operational: batalkan pengambilan → kembali Dipinjam (nomor HAF tetap melekat). */
export async function cancelLoanPickupAction(loanId: string): Promise<ActionResult> {
  return run(async (user) => {
    await cancelLoanPickup(prisma, user, id(loanId));
    return undefined;
  });
}

/**
 * Operational: Pengecekan Unit setelah barang tiba di AMI (revisi 2026-11-20). Ada unit Rusak / Tidak lengkap → Perlu
 * Tindak Lanjut: email tindak lanjut ke PIC & Operational. Semua Baik → Menunggu verifikasi engineer: email approval
 * (bila flow langsung menyetujui, email "disetujui" ikut terkirim lewat enqueueApprovalNotifications). Setelah commit.
 */
export async function returnDemoLoanAction(loanId: string, values: unknown): Promise<ActionResult<{ loanId: string; status: string }>> {
  return run(async (user) => {
    const result = await returnDemoLoan(prisma, user, id(loanId), returnDemoLoanSchema.parse(values));
    if (result.status === "FOLLOW_UP") await enqueueLoanFollowUpEmails(prisma, result.loanId);
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { loanId: result.loanId, status: result.status };
  });
}

/**
 * Operational: tindak lanjut unit rusak / tidak lengkap selesai → Menunggu verifikasi engineer (approval Ko Yosep,
 * revisi 2026-11-20); disetujui → Selesai & unit bebas. Email approval setelah commit.
 */
export async function resolveFollowUpAction(loanId: string, values: unknown): Promise<ActionResult<{ status: string }>> {
  return run(async (user) => {
    const result = await resolveLoanFollowUp(prisma, user, id(loanId), resolveFollowUpSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { status: result.status };
  });
}

/** Operational: isi hasil tindak lanjut unit yang dicentang (2026-12-08, per unit; peminjaman tetap Perlu Tindak Lanjut). */
export async function resolveLoanUnitsAction(loanId: string, values: unknown): Promise<ActionResult<{ count: number }>> {
  return run(async (user) => {
    const result = await resolveLoanUnits(prisma, user, id(loanId), unitFollowUpSchema.parse(values));
    return { count: result.count };
  });
}

/**
 * Operational: selesaikan unit yang sudah kembali (2026-12-08) → verifikasi pengembalian sebagian (approval flow
 * Verifikasi Pengembalian Unit). Email approval setelah commit. `completed` = unit terakhir ikut bebas → Selesai.
 */
export async function submitLoanReleaseAction(loanId: string, values: unknown): Promise<ActionResult<{ approved: boolean; completed: boolean }>> {
  return run(async (user) => {
    const result = await submitLoanRelease(prisma, user, id(loanId), loanReleaseSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { approved: result.status === "APPROVED", completed: result.loanStatus === "RETURNED" };
  });
}

/** Operational: jadwalkan pengambilan sisa unit yang masih di peminjam (2026-12-08; HAF nomor sama, unit pengambilan ini saja). */
export async function scheduleRemainingPickupAction(loanId: string, values: unknown): Promise<ActionResult<{ pickupId: string; hafNumber: string }>> {
  return run(async (user) => scheduleRemainingPickup(prisma, user, id(loanId), remainingPickupSchema.parse(values)));
}

/**
 * Ajukan perpanjangan jatuh tempo (Tahap 16.4): pemohon peminjaman / Operational, selama barang masih dipinjam.
 * Email approval ke approver (dan email "diperpanjang" ke Operational bila langsung disetujui) setelah commit.
 */
export async function requestLoanExtensionAction(loanId: string, values: unknown): Promise<ActionResult<{ approved: boolean }>> {
  return run(async (user) => {
    const result = await requestLoanExtension(prisma, user, id(loanId), demoLoanExtensionSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    return { approved: result.status === "APPROVED" };
  });
}

/** Batalkan perpanjangan yang belum diputuskan (hanya yang mengajukan). */
export async function cancelLoanExtensionAction(extensionId: string): Promise<ActionResult> {
  return run(async (user) => {
    await cancelLoanExtension(prisma, user, id(extensionId));
    return undefined;
  });
}

/** Operational: pilih pengantar barang (Item Sender) untuk peminjaman yang sudah disetujui. */
export async function setItemSenderAction(loanId: string, values: unknown): Promise<ActionResult> {
  return run(async (user) => {
    await setItemSender(prisma, user, id(loanId), itemSenderSchema.parse(values));
    return undefined;
  });
}
