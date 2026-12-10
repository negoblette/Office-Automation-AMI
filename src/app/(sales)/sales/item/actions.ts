"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { deleteCatalogItem, saveCatalogItem } from "@/lib/services/sales-catalog";
import { salesCatalogItemSchema } from "@/lib/validators/sales";

const id = z.string().min(1);

/** Tambah / ubah barang di Database Item (2026-12-10, hanya Admin). */
export async function saveCatalogItemAction(itemId: string | null, values: unknown): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    await saveCatalogItem(prisma, user, itemId === null ? null : id.parse(itemId), salesCatalogItemSchema.parse(values));
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCatalogItemAction(itemId: string): Promise<ActionResult> {
  const user = await requireAdmin();
  try {
    await deleteCatalogItem(prisma, user, id.parse(itemId));
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
