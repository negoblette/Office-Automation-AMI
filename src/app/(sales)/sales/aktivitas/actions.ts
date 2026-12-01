"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { cancelActivity, completeActivity, deleteActivity, saveActivity } from "@/lib/services/sales-activity";
import { completeActivitySchema, salesActivitySchema } from "@/lib/validators/sales";

const id = z.string().min(1);

async function run(action: () => Promise<unknown>): Promise<ActionResult> {
  try {
    await action();
    // Aktivitas tampil di dashboard, halaman aktivitas, contact, dan opportunity.
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

/** Tambah / ubah aktivitas (Portal Sales Tahap 4). */
export async function saveActivityAction(activityId: string | null, values: unknown): Promise<ActionResult> {
  const user = await requireSalesPortal();
  return run(() => saveActivity(prisma, user, activityId === null ? null : id.parse(activityId), salesActivitySchema.parse(values)));
}

export async function completeActivityAction(activityId: string, values: unknown): Promise<ActionResult> {
  const user = await requireSalesPortal();
  return run(() => completeActivity(prisma, user, id.parse(activityId), completeActivitySchema.parse(values).result));
}

export async function cancelActivityAction(activityId: string): Promise<ActionResult> {
  const user = await requireSalesPortal();
  return run(() => cancelActivity(prisma, user, id.parse(activityId)));
}

export async function deleteActivityAction(activityId: string): Promise<ActionResult> {
  const user = await requireSalesPortal();
  return run(() => deleteActivity(prisma, user, id.parse(activityId)));
}
