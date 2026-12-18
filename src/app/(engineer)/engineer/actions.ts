"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { inventoryEnabled } from "@/lib/features";
import { enqueueApprovalNotifications } from "@/lib/mail/approval-emails";
import type { ApprovalNotification } from "@/lib/services/approval";
import {
  assignEngineers,
  cancelEngineerJob,
  completeEngineerJob,
  failEngineerJob,
  reopenEngineerJob,
  restoreSkippedStep,
  saveEngineerJobStep,
  scheduleImplementation,
  skipEngineerJobSteps,
} from "@/lib/services/engineer-job";
import { submitJobLoan } from "@/lib/services/engineer-loan";
import { demoLoanSchema } from "@/lib/validators/demo-loan";
import {
  assignEngineersSchema,
  cancelEngineerJobSchema,
  completeEngineerJobSchema,
  engineerStepSchema,
  failEngineerJobSchema,
  implementationScheduleSchema,
  skipEngineerStepsSchema,
} from "@/lib/validators/engineer";

const id = z.string().min(1);

/** Ajukan pinjam unit demo dari pekerjaan PoC / Tender (2026-12-11). Email approval dikirim setelah transaksi commit. */
export async function submitJobLoanAction(jobId: string, values: unknown): Promise<ActionResult<{ loanId: string }>> {
  const user = await requireEngineerPortal();
  if (!inventoryEnabled(user)) return { ok: false, error: "Modul Inventaris sedang ditunda." };
  try {
    const result = await submitJobLoan(prisma, user, id.parse(jobId), demoLoanSchema.parse(values));
    await enqueueApprovalNotifications(prisma, result.notifications);
    revalidatePath("/", "layout");
    return { ok: true, data: { loanId: result.loanId } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Hasilnya juga tampil di opportunity (Portal Sales) & Barang Pesanan (Inventaris). Hak per pekerjaan dicek di service. */
async function run(action: () => Promise<unknown>): Promise<ActionResult<undefined>> {
  try {
    await action();
    revalidatePath("/engineer", "layout");
    revalidatePath("/sales", "layout");
    revalidatePath("/inventory/pesanan");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function assignEngineersAction(jobId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => assignEngineers(prisma, user, id.parse(jobId), assignEngineersSchema.parse(values)));
}

export async function saveEngineerStepAction(jobId: string, stepId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => saveEngineerJobStep(prisma, user, id.parse(jobId), id.parse(stepId), engineerStepSchema.parse(values)));
}

export async function skipEngineerStepsAction(jobId: string, stepIds: string[]): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => skipEngineerJobSteps(prisma, user, id.parse(jobId), skipEngineerStepsSchema.parse(stepIds)));
}

export async function restoreStepAction(jobId: string, stepId: string): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => restoreSkippedStep(prisma, user, id.parse(jobId), id.parse(stepId)));
}

export async function scheduleImplementationAction(jobId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => scheduleImplementation(prisma, user, id.parse(jobId), implementationScheduleSchema.parse(values)));
}

/**
 * Selesaikan / Gagal (2026-12-14): pekerjaannya diperiksa dulu (approval ENGINEER_JOB). Email ke pemeriksa dikirim setelah
 * transaksi commit; halaman Approval & lonceng ikut diperbarui. `done` = langsung Selesai tanpa pemeriksaan (pekerjaan yang
 * diselesaikan Ko Yosep sendiri, 2026-12-17).
 */
async function submitForReview(
  submit: () => Promise<{ status: "PENDING" | "APPROVED"; notifications: ApprovalNotification[] }>,
): Promise<ActionResult<{ done: boolean }>> {
  try {
    const result = await submit();
    await enqueueApprovalNotifications(prisma, result.notifications);
    revalidatePath("/", "layout");
    return { ok: true, data: { done: result.status === "APPROVED" } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function failEngineerJobAction(jobId: string, values: unknown): Promise<ActionResult<{ done: boolean }>> {
  const user = await requireEngineerPortal();
  return submitForReview(async () => failEngineerJob(prisma, user, id.parse(jobId), failEngineerJobSchema.parse(values)));
}

export async function completeEngineerJobAction(jobId: string, values: unknown): Promise<ActionResult<{ done: boolean }>> {
  const user = await requireEngineerPortal();
  return submitForReview(async () => completeEngineerJob(prisma, user, id.parse(jobId), completeEngineerJobSchema.parse(values)));
}

export async function reopenEngineerJobAction(jobId: string): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  return run(async () => reopenEngineerJob(prisma, user, id.parse(jobId)));
}

/** Batal juga menutup pemeriksaan yang sedang berjalan, jadi antrian Approval ikut diperbarui. */
export async function cancelJobFromEngineerAction(jobId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireEngineerPortal();
  const result = await run(async () => cancelEngineerJob(prisma, user, id.parse(jobId), cancelEngineerJobSchema.parse(values)));
  if (result.ok) revalidatePath("/approval");
  return result;
}
