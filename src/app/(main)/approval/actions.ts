"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { assertNightLockAllows, type CurrentUser, requireApprover } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { enqueueApprovalNotifications } from "@/lib/mail/approval-emails";
import { requestMeta } from "@/lib/request-meta";
import { type ApproveResult, approveRequest, rejectRequest, revokeApproval } from "@/lib/services/approval";
import { type CorrectionTarget, correctRequest, getCorrectionTargets } from "@/lib/services/approval-correction";
import { isOvertimeApprovalRequest } from "@/lib/services/night-lock";

/**
 * Kunci jam malam Engineer (2026-12-07): approver yang terkunci hanya boleh memproses pengajuan overtime (sesi, planning,
 * reimburse overtime). `requestId` boleh string atau objek isian `{ requestId }`. Di luar try: redirect = throw.
 */
async function requireApproverFor(input: unknown): Promise<CurrentUser> {
  const user = await requireApprover({ nightLock: "allow" });
  const requestId = input && typeof input === "object" ? (input as { requestId?: unknown }).requestId : input;
  await assertNightLockAllows(user, () => typeof requestId === "string" && isOvertimeApprovalRequest(prisma, requestId));
  return user;
}

const approveSchema = z.object({
  requestId: z.string().min(1),
  note: z.string().trim().max(500, { error: "Catatan maksimal 500 karakter" }).optional(),
  /** Klaim kesehatan: nominal disetujui (v1.14); diabaikan modul lain / level non-final. */
  approvedAmount: z.number().int().positive({ error: "Nominal disetujui harus lebih dari 0" }).nullish(),
  /** Cuti: hari kerja yang dipotong dari saldo (2026-10-30); diabaikan modul lain. */
  deductDays: z.number({ error: "Isi jumlah hari" }).int({ error: "Harus bilangan bulat" }).min(0, { error: "Minimal 0" }).nullish(),
  /** Reimburse overtime: nominal per baris overtime (2026-10-30). */
  overtimeAmounts: z.record(z.string(), z.number().int().positive({ error: "Nominal overtime harus lebih dari 0" })).nullish(),
});

/** Setujui step PENDING. Hak approve dicek engine (approver step, bukan sekadar Admin). */
export async function approveAction(values: unknown): Promise<ActionResult<{ status: ApproveResult["status"] }>> {
  const admin = await requireApproverFor(values);
  try {
    const { requestId, note, approvedAmount, deductDays, overtimeAmounts } = approveSchema.parse(values);
    const result = await approveRequest(prisma, {
      requestId,
      actorId: admin.id,
      note: note || null,
      approvedAmount: approvedAmount ?? null,
      deductDays: deductDays ?? null,
      overtimeAmounts: overtimeAmounts ?? null,
      meta: requestMeta(await headers()),
    });
    // Email di-enqueue SETELAH transaksi approve commit.
    await enqueueApprovalNotifications(prisma, result.notifications);
    revalidatePath("/", "layout");
    return { ok: true, data: { status: result.status } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Baris yang bisa dikoreksi approver step aktif. */
export async function getCorrectionTargetsAction(requestId: string): Promise<ActionResult<CorrectionTarget[]>> {
  const user = await requireApproverFor(requestId);
  try {
    return { ok: true, data: await getCorrectionTargets(prisma, z.string().min(1).parse(requestId), user.id) };
  } catch (error) {
    return toActionError(error);
  }
}

const correctionSchema = z.array(
  z.object({
    targetId: z.string().min(1),
    values: z.record(z.string(), z.union([z.string().max(500, { error: "Isian maksimal 500 karakter" }), z.number(), z.boolean(), z.null()])),
  }),
);

/** Simpan koreksi approver (dicatat di ApprovalCorrection + audit; validasi per field di service). */
export async function correctRequestAction(requestId: string, changes: unknown): Promise<ActionResult> {
  const user = await requireApproverFor(requestId);
  try {
    await correctRequest(prisma, user.id, z.string().min(1).parse(requestId), correctionSchema.parse(changes), requestMeta(await headers()));
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

const revokeSchema = z.object({
  requestId: z.string().min(1),
  reason: z.string().trim().min(3, { error: "Alasan minimal 3 karakter" }).max(500, { error: "Alasan maksimal 500 karakter" }),
});

/** Batalkan persetujuan terakhir (approver yang menyetujui / Admin) → step kembali menunggu. */
export async function revokeApprovalAction(values: unknown): Promise<ActionResult> {
  const user = await requireApproverFor(values);
  try {
    const { requestId, reason } = revokeSchema.parse(values);
    const result = await revokeApproval(prisma, { requestId, actorId: user.id, reason, meta: requestMeta(await headers()) });
    await enqueueApprovalNotifications(prisma, result.notifications);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

const rejectSchema = z.object({
  requestId: z.string().min(1),
  reason: z.string().trim().min(3, { error: "Alasan minimal 3 karakter" }).max(500, { error: "Alasan maksimal 500 karakter" }),
});

/** Tolak pengajuan (2026-10-12, OI-05): alasan wajib, email ke pemohon untuk direvisi. */
export async function rejectAction(values: unknown): Promise<ActionResult> {
  const user = await requireApproverFor(values);
  try {
    const { requestId, reason } = rejectSchema.parse(values);
    const result = await rejectRequest(prisma, { requestId, actorId: user.id, reason, meta: requestMeta(await headers()) });
    await enqueueApprovalNotifications(prisma, result.notifications);
    revalidatePath("/", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
