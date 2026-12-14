// Setting → Engineer (2026-12-11): lama timer dalam hari kalender, diatur Admin. Disimpan sebagai satu objek supaya timer lain
// (mis. menunggu barang setelah PO dibuat, menyusul bersama fitur PO) cukup ditambahkan di `engineerTimersSchema` dan di sini.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { type EngineerTimers, engineerTimersSchema } from "@/lib/validators/engineer";
import { logAudit } from "./audit";

export const ENGINEER_TIMERS_KEY = "engineer.timers";

const DEFAULT_TIMERS: EngineerTimers = { implementationDays: 30 };

export async function getEngineerTimers(db: PrismaClient | Prisma.TransactionClient): Promise<EngineerTimers> {
  const value = (await db.appSetting.findUnique({ where: { key: ENGINEER_TIMERS_KEY } }))?.value;
  const parsed = engineerTimersSchema.safeParse({ ...DEFAULT_TIMERS, ...(value && typeof value === "object" ? value : {}) });
  return parsed.success ? parsed.data : DEFAULT_TIMERS;
}

/** Berlaku untuk pengiriman berikutnya; batas yang sudah berjalan (`EngineerJob.dueDate`) tidak bergeser. */
export async function saveEngineerTimers(db: PrismaClient, actorId: string, input: EngineerTimers) {
  return db.$transaction(async (tx) => {
    const before = await getEngineerTimers(tx);
    await tx.appSetting.upsert({ where: { key: ENGINEER_TIMERS_KEY }, create: { key: ENGINEER_TIMERS_KEY, value: input }, update: { value: input } });
    await logAudit(tx, { actorId, action: "UPDATE", entity: "AppSetting", entityId: ENGINEER_TIMERS_KEY, before, after: input });
  });
}
