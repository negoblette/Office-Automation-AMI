"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { deleteCatalogItem, saveCatalogItem } from "@/lib/services/sales-catalog";
import { salesCatalogItemSchema } from "@/lib/validators/sales";

const id = z.string().min(1);

/** Tambah / ubah barang di Database Item (semua akun Portal Sales; mengubah & menghapus dibatasi service). */
export async function saveCatalogItemAction(itemId: string | null, values: unknown): Promise<ActionResult> {
  const user = await requireSalesPortal();
  try {
    await saveCatalogItem(prisma, user, itemId === null ? null : id.parse(itemId), salesCatalogItemSchema.parse(values));
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCatalogItemAction(itemId: string): Promise<ActionResult> {
  const user = await requireSalesPortal();
  try {
    await deleteCatalogItem(prisma, user, id.parse(itemId));
    revalidatePath("/sales", "layout");
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
