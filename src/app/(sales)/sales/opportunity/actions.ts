"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { changeOpportunityStage, deleteOpportunity, saveOpportunity, setOpportunityInvoice, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { opportunityInvoiceSchema, opportunityStageSchema, opportunityStatusSchema, salesOpportunitySchema } from "@/lib/validators/sales";

const id = z.string().min(1);

function revalidateSales() {
  revalidatePath("/sales", "layout");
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

/** Pending Invoice (2026-12-04): tandai opportunity Win sudah di-invoice (masuk revenue) atau batalkan tandanya. */
export async function setOpportunityInvoiceAction(opportunityId: string, values: unknown): Promise<ActionResult<undefined>> {
  const user = await requireSalesPortal();
  return run(async () => {
    await setOpportunityInvoice(prisma, user, id.parse(opportunityId), opportunityInvoiceSchema.parse(values));
    return undefined;
  });
}
