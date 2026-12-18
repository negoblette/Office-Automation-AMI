"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { enqueueJob } from "@/lib/mail/queue";
import { saveEngineerTimers } from "@/lib/services/engineer-setting";
import {
  CALENDAR_REVOKE_QUEUE,
  CALENDAR_SYNC_QUEUE,
  type CalendarRevokeJob,
  type CalendarSyncJob,
  disconnectCalendar,
  saveCalendarRule,
} from "@/lib/services/workload-calendar";
import { deleteWorkloadCategory, saveWorkloadCategory } from "@/lib/services/workload-category";
import { engineerTimersSchema } from "@/lib/validators/engineer";
import { calendarRuleSchema, workloadCategorySchema } from "@/lib/validators/workload";

const idSchema = z.string().min(1).max(64);

/** Kategori Workload berubah: halaman Setting & Workload memakai aturan baru. */
function revalidateWorkload() {
  revalidatePath("/setting/engineer");
  revalidatePath("/engineer/workload");
}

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

/** Sinkron Google Calendar di worker (hanya worker yang punya akses ke Google). Klik berulang dalam 30 detik diabaikan. */
async function requestSync(): Promise<boolean> {
  try {
    const job: CalendarSyncJob = { full: true };
    await enqueueJob(CALENDAR_SYNC_QUEUE, job, { singletonKey: "calendar-sync-manual", singletonSeconds: 30 });
    return true;
  } catch (error) {
    console.error("[calendar.sync] gagal masuk antrian", error);
    return false;
  }
}

/** Workload (2026-12-17): aturan satu kalender. Baru dibaca / judul perlu diisi lagi → langsung disinkronkan. */
export async function saveCalendarRuleAction(calendarId: string, values: unknown): Promise<ActionResult<{ queued: boolean }>> {
  const admin = await requireAdmin();
  try {
    const { resync } = await saveCalendarRule(prisma, admin.id, idSchema.parse(calendarId), calendarRuleSchema.parse(values));
    const queued = resync ? await requestSync() : true;
    revalidateWorkload();
    return { ok: true, data: { queued } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function syncCalendarsNowAction(): Promise<ActionResult> {
  await requireAdmin();
  if (!(await requestSync())) return { ok: false, error: "Gagal menjalankan sinkron — pastikan worker berjalan" };
  return { ok: true, data: undefined };
}

/** Putuskan akun Google: salinan agenda dihapus, aksesnya dicabut di Google oleh worker. */
export async function disconnectCalendarAction(): Promise<ActionResult<{ revoked: boolean }>> {
  const admin = await requireAdmin();
  try {
    const { sealedToken } = await disconnectCalendar(prisma, admin.id);
    let revoked = !sealedToken;
    if (sealedToken) {
      const job: CalendarRevokeJob = { sealedToken };
      revoked = await enqueueJob(CALENDAR_REVOKE_QUEUE, job).then(
        () => true,
        (error) => {
          console.error("[calendar.revoke] gagal masuk antrian", error);
          return false;
        },
      );
    }
    revalidateWorkload();
    return { ok: true, data: { revoked } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Kategori Workload (Tahap 2): `categoryId` null = tambah baru. */
export async function saveWorkloadCategoryAction(categoryId: string | null, values: unknown): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await saveWorkloadCategory(prisma, admin.id, categoryId === null ? null : idSchema.parse(categoryId), workloadCategorySchema.parse(values));
    revalidateWorkload();
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteWorkloadCategoryAction(categoryId: string): Promise<ActionResult> {
  const admin = await requireAdmin();
  try {
    await deleteWorkloadCategory(prisma, admin.id, idSchema.parse(categoryId));
    revalidateWorkload();
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}
