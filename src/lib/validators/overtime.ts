// Overtime engineer (2026-10-30): clock out = finalize (customer + project + pekerjaan) → approval Ko Yosep.
// Planning overtime (2026-11-30): rencana lembur rentang tanggal → approval modul OVERTIME_PLAN; opsional.
import { z } from "zod";
import { daysBetween } from "@/lib/demo-loan";
import { timeSchema } from "./attendance";
import { isoDateSchema, optionalField, textSchema } from "./common";
import type { ReimbursementInput } from "./reimbursement";

const requiredId = (message: string) => z.string({ error: message }).min(1, { error: message });

export const overtimeFinishSchema = z.object({
  customerId: requiredId("Customer wajib dipilih"),
  projectId: requiredId("Project wajib dipilih"),
  activity: textSchema("Pekerjaan", { min: 2, max: 300 }),
  /** Planning disetujui yang mencakup tanggal sesi (2026-11-30); kosong = tanpa planning. Dicek di service. */
  planId: optionalField(z.string().min(1)),
});
export type OvertimeFinishInput = z.infer<typeof overtimeFinishSchema>;

/** Rentang planning paling panjang (hari kalender, termasuk hari pertama). */
export const MAX_OVERTIME_PLAN_DAYS = 31;

/**
 * Planning overtime (2026-11-30): rentang tanggal, jam rencana yang sama tiap hari (jam selesai lebih kecil dari jam
 * mulai = lewat tengah malam), customer + project, rencana pekerjaan. "Tidak sebelum hari ini", customer & project dicek
 * di service.
 */
export const overtimePlanSchema = z
  .object({
    startDate: isoDateSchema,
    endDate: isoDateSchema,
    startTime: timeSchema,
    endTime: timeSchema,
    customerId: requiredId("Customer wajib dipilih"),
    projectId: requiredId("Project wajib dipilih"),
    activity: textSchema("Rencana pekerjaan", { min: 2, max: 500 }),
  })
  .superRefine((plan, ctx) => {
    if (plan.endDate < plan.startDate) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "Tanggal selesai tidak boleh sebelum tanggal mulai" });
    } else if (daysBetween(plan.startDate, plan.endDate) + 1 > MAX_OVERTIME_PLAN_DAYS) {
      ctx.addIssue({ code: "custom", path: ["endDate"], message: `Rentang planning maksimal ${MAX_OVERTIME_PLAN_DAYS} hari` });
    }
    if (plan.startTime === plan.endTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "Jam selesai tidak boleh sama dengan jam mulai" });
  });
export type OvertimePlanInput = z.infer<typeof overtimePlanSchema>;

/**
 * Form Reimburse Overtime: pengajuan terpisah berisi sesi overtime yang sudah disetujui; nominal diisi approver
 * (Ci Ika). Output = `reimbursementSchema` tanpa baris biasa.
 */
export const overtimeReimbursementFormSchema = z
  .object({
    note: optionalField(textSchema("Catatan", { max: 500 })),
    overtimeIds: z.array(z.string().min(1)).min(1, { error: "Pilih minimal 1 overtime" }).max(50, { error: "Maksimal 50 overtime per pengajuan" }),
  })
  .transform((v): ReimbursementInput => ({ note: v.note, items: [], overtimeIds: v.overtimeIds }));

/** Durasi sesi dalam menit penuh. */
export function overtimeMinutes(clockIn: Date, clockOut: Date): number {
  return Math.max(0, Math.floor((clockOut.getTime() - clockIn.getTime()) / 60_000));
}
