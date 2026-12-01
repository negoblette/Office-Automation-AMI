"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { saveTargets } from "@/lib/services/sales-report";
import { salesTargetSchema } from "@/lib/validators/sales";

/** Simpan target setahun satu sales (Kepala Divisi Sales & Admin; dicek di service). */
export async function saveTargetsAction(userId: string, year: number, values: unknown): Promise<ActionResult> {
  const user = await requireSalesPortal();
  try {
    await saveTargets(prisma, user, z.string().min(1).parse(userId), z.number().int().parse(year), salesTargetSchema.parse(values));
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
