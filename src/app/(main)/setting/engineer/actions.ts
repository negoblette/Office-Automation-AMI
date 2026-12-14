"use server";

import { revalidatePath } from "next/cache";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { saveEngineerTimers } from "@/lib/services/engineer-setting";
import { engineerTimersSchema } from "@/lib/validators/engineer";

export async function saveEngineerTimersAction(values: unknown): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await saveEngineerTimers(prisma, admin.id, engineerTimersSchema.parse(values));
    revalidatePath("/setting/engineer");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
