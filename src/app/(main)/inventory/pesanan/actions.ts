"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { inventoryEnabled } from "@/lib/features";
import { requestMeta } from "@/lib/request-meta";
import type { Actor } from "@/lib/services/access";
import { cancelOrderSent, deleteOrderReceipt, markOrderSent, receiveOrder, setOrderComplete } from "@/lib/services/order-goods";
import { inventoryDeleteSchema } from "@/lib/validators/demo-loan";
import { orderReceiptSchema, orderSentSchema } from "@/lib/validators/order-goods";

// Barang pesanan customer (2026-12-11). Hak akses (Operational; hapus = Admin) dicek di service. Hasilnya juga tampil di Portal
// Engineer, Portal Sales & lonceng, jadi seluruh shell dihitung ulang.
const id = z.string().min(1).max(64);

async function run<T>(action: (user: Actor) => Promise<T>): Promise<ActionResult<T>> {
  const user = await requireUser();
  if (!inventoryEnabled(user)) return { ok: false, error: "Modul Inventaris sedang ditunda." };
  try {
    const data = await action(user);
    revalidatePath("/", "layout");
    return { ok: true, data };
  } catch (error) {
    return toActionError(error);
  }
}

export async function receiveOrderAction(opportunityId: string, values: unknown): Promise<ActionResult<{ hafNumber: string }>> {
  return run(async (user) => {
    const { hafNumber } = await receiveOrder(prisma, user, id.parse(opportunityId), orderReceiptSchema.parse(values));
    return { hafNumber };
  });
}

export async function setOrderCompleteAction(opportunityId: string, complete: boolean): Promise<ActionResult<void>> {
  return run((user) => setOrderComplete(prisma, user, id.parse(opportunityId), z.boolean().parse(complete)));
}

export async function markOrderSentAction(jobId: string, values: unknown): Promise<ActionResult<{ dueDate: string }>> {
  return run((user) => markOrderSent(prisma, user, id.parse(jobId), orderSentSchema.parse(values)));
}

export async function cancelOrderSentAction(jobId: string): Promise<ActionResult<void>> {
  return run((user) => cancelOrderSent(prisma, user, id.parse(jobId)));
}

export async function deleteOrderReceiptAction(receiptId: string, values: unknown): Promise<ActionResult<{ hafNumber: string }>> {
  const meta = requestMeta(await headers());
  return run((user) => deleteOrderReceipt(prisma, user, id.parse(receiptId), inventoryDeleteSchema.parse(values), meta));
}
