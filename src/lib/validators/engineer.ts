// Validasi Portal Engineer (2026-12-11).
import { z } from "zod";
import { EngineerJobType } from "@/generated/prisma/enums";
import { isoDateSchema, optionalField, textSchema } from "./common";

/** Sales meminta bantuan engineer dari opportunity. Target ≥ hari ini dicek di service. */
export const requestEngineerJobSchema = z.object({
  type: z.enum(EngineerJobType, { error: "Jenis pekerjaan wajib dipilih" }),
  need: textSchema("Kebutuhan", { min: 5, max: 1000 }),
  targetDate: optionalField(isoDateSchema),
});
export type RequestEngineerJobInput = z.infer<typeof requestEngineerJobSchema>;

/** Kepala Divisi Engineer menunjuk tim (boleh beberapa engineer) dan satu PIC dari tim itu (2026-12-18). */
export const assignEngineersSchema = z
  .object({
    engineerIds: z.array(z.string().min(1)).min(1, { error: "Pilih minimal 1 engineer" }).max(10, { error: "Maksimal 10 engineer" }),
    picId: z.string({ error: "PIC wajib dipilih" }).min(1, { error: "PIC wajib dipilih" }),
  })
  .superRefine((value, ctx) => {
    if (value.picId && !value.engineerIds.includes(value.picId)) ctx.addIssue({ code: "custom", path: ["picId"], message: "PIC harus anggota tim" });
  });
export type AssignEngineersInput = z.infer<typeof assignEngineersSchema>;

/**
 * Isian satu langkah. Selesai wajib bertanggal; batas tanggalnya (tidak di masa depan) dicek di service per langkah.
 * Status Gagal tidak diisi dari sini, hanya lewat "Tender Gagal" / "PoC Tidak Berhasil". `endDate` hanya untuk langkah
 * berentang (Jadwal PoC & Penjadwalan, 2026-12-18; langkah lain diabaikan service): kosong = satu hari, tidak boleh sebelum
 * tanggal mulai.
 */
export const engineerStepSchema = z
  .object({
    status: z.enum(["DONE", "PENDING", "SKIPPED"], { error: "Status wajib dipilih" }),
    date: optionalField(isoDateSchema),
    endDate: optionalField(isoDateSchema),
    note: optionalField(textSchema("Catatan", { max: 2000 })),
    fileKey: optionalField(z.string().max(100)),
    fileName: optionalField(textSchema("Nama file", { max: 200 })),
  })
  .superRefine((value, ctx) => {
    if (value.status === "DONE" && !value.date) ctx.addIssue({ code: "custom", path: ["date"], message: "Tanggal wajib diisi" });
    if (value.status !== "SKIPPED" && value.endDate) {
      if (!value.date) ctx.addIssue({ code: "custom", path: ["date"], message: "Tanggal mulai wajib diisi" });
      else if (value.endDate < value.date) ctx.addIssue({ code: "custom", path: ["endDate"], message: "Tanggal selesai tidak boleh sebelum tanggal mulai" });
    }
  });
export type EngineerStepInput = z.infer<typeof engineerStepSchema>;

/** Langkah yang dilewati sekaligus (satu langkah, atau seluruh PoC di dalam Tender). */
export const skipEngineerStepsSchema = z.array(z.string().min(1)).min(1).max(20);

/** Batas kesimpulan: dinaikkan 2026-12-18 supaya muat gabungan catatan semua langkah. */
export const MAX_CONCLUSION = 6000;

export const completeEngineerJobSchema = z.object({ conclusion: textSchema("Kesimpulan", { min: 3, max: MAX_CONCLUSION }) });
export type CompleteEngineerJobInput = z.infer<typeof completeEngineerJobSchema>;

/** Tender gagal / PoC tidak berhasil: di langkah mana dan kenapa. */
export const failEngineerJobSchema = z.object({
  stepId: z.string({ error: "Langkah wajib dipilih" }).min(1, { error: "Langkah wajib dipilih" }),
  reason: textSchema("Alasan", { min: 3, max: 2000 }),
});
export type FailEngineerJobInput = z.infer<typeof failEngineerJobSchema>;

/** Jadwal kirim & pasang (Implementation). Yang wajib diisi bergantung langkah yang belum selesai, dicek di service. */
export const implementationScheduleSchema = z.object({
  deliveryDate: optionalField(isoDateSchema),
  installDate: optionalField(isoDateSchema),
});
export type ImplementationScheduleInput = z.infer<typeof implementationScheduleSchema>;

export const cancelEngineerJobSchema = z.object({ reason: textSchema("Alasan", { min: 3, max: 300 }) });
export type CancelEngineerJobInput = z.infer<typeof cancelEngineerJobSchema>;
