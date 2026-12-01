"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { deleteContact, saveContact } from "@/lib/services/sales-contact";
import { salesContactSchema } from "@/lib/validators/sales";

const id = z.string().min(1);

/** Tambah / ubah contact (Portal Sales Tahap 2). Mengembalikan id untuk membuka detailnya. */
export async function saveContactAction(contactId: string | null, values: unknown): Promise<ActionResult<{ id: string }>> {
  const user = await requireSalesPortal();
  try {
    const saved = await saveContact(prisma, user, contactId === null ? null : id.parse(contactId), salesContactSchema.parse(values));
    revalidatePath("/sales/contact", "layout");
    return { ok: true, data: { id: saved.id } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteContactAction(contactId: string): Promise<ActionResult> {
  const user = await requireSalesPortal();
  try {
    await deleteContact(prisma, user, id.parse(contactId));
    revalidatePath("/sales/contact", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
