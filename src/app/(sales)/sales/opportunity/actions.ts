"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { cancelEngineerJob, requestEngineerJob } from "@/lib/services/engineer-job";
import { changeOpportunityStage, deleteOpportunity, saveOpportunity, setInvoiceUnit, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { cancelEngineerJobSchema, requestEngineerJobSchema } from "@/lib/validators/engineer";
import { invoiceUnitSchema, opportunityStageSchema, opportunityStatusSchema, salesOpportunitySchema } from "@/lib/validators/sales";

const id = z.string().min(1);

/** Stage / status opportunity & permintaan engineer juga tampil di Portal Engineer (2026-12-11). */
function revalidateSales() {
  revalidatePath("/sales", "layout");
  revalidatePath("/engineer", "layout");
}

async function run<T>(action: () => Promise<T>): Promise<ActionResult<T>> {
  try {
    const data = await action();
    revalidateSales();
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

/** Tambah / ubah opportunity (Portal Sales Tahap 3). Mengembalikan id untuk membuka detailnya. */
export async function saveOpportunityAction(opportunityId: string | null, values: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireSalesPortal();
  return run(async () => {
    const saved = await saveOpportunity(prisma, user, opportunityId === null ? null : id.parse(opportunityId), salesOpportunitySchema.parse(values));
    return { id: saved.id };
  });
}

export async function changeOpportunityStageAction(opportunityId: string, stage: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await changeOpportunityStage(prisma, user, id.parse(opportunityId), opportunityStageSchema.parse(stage));
    return undefined;
  });
}

export async function setOpportunityStatusAction(opportunityId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await setOpportunityStatus(prisma, user, id.parse(opportunityId), opportunityStatusSchema.parse(values));
    return undefined;
  });
}

export async function deleteOpportunityAction(opportunityId: string): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await deleteOpportunity(prisma, user, id.parse(opportunityId));
    return undefined;
  });
}

/** Pending Invoice per tagihan (2026-12-04): tandai satu termin / item tanpa termin sudah di-invoice (masuk revenue) atau batalkan. */
export async function setInvoiceUnitAction(values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await setInvoiceUnit(prisma, user, invoiceUnitSchema.parse(values));
    return undefined;
  });
}

/** Minta bantuan engineer dari opportunity (Portal Engineer, 2026-12-11). */
export async function requestEngineerJobAction(opportunityId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await requestEngineerJob(prisma, user, id.parse(opportunityId), requestEngineerJobSchema.parse(values));
    return undefined;
  });
}

export async function cancelEngineerJobAction(jobId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await cancelEngineerJob(prisma, user, id.parse(jobId), cancelEngineerJobSchema.parse(values));
    return undefined;
  });
}
