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

/** Kepala Divisi Engineer menunjuk engineer (boleh beberapa). */
export const assignEngineersSchema = z.object({
  engineerIds: z.array(z.string().min(1)).min(1, { error: "Pilih minimal 1 engineer" }).max(10, { error: "Maksimal 10 engineer" }),
});
export type AssignEngineersInput = z.infer<typeof assignEngineersSchema>;

/**
 * Isian satu langkah. Selesai wajib bertanggal; batas tanggalnya (tidak di masa depan) dicek di service per langkah.
 * Status Gagal tidak diisi dari sini, hanya lewat "Tender Gagal" / "PoC Tidak Berhasil".
 */
export const engineerStepSchema = z
  .object({
    status: z.enum(["DONE", "PENDING", "SKIPPED"], { error: "Status wajib dipilih" }),
    date: optionalField(isoDateSchema),
    note: optionalField(textSchema("Catatan", { max: 2000 })),
    fileKey: optionalField(z.string().max(100)),
    fileName: optionalField(textSchema("Nama file", { max: 200 })),
  })
  .superRefine((value, ctx) => {
    if (value.status === "DONE" && !value.date) ctx.addIssue({ code: "custom", path: ["date"], message: "Tanggal wajib diisi" });
  });
export type EngineerStepInput = z.infer<typeof engineerStepSchema>;

/** Langkah yang dilewati sekaligus (satu langkah, atau seluruh PoC di dalam Tender). */
export const skipEngineerStepsSchema = z.array(z.string().min(1)).min(1).max(20);

export const completeEngineerJobSchema = z.object({ conclusion: textSchema("Kesimpulan", { min: 3, max: 2000 }) });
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

/** Setting → Engineer. Timer lain (mis. menunggu barang setelah PO) ditambahkan di sini. */
export const engineerTimersSchema = z.object({
  implementationDays: z.coerce
    .number({ error: "Jumlah hari wajib diisi" })
    .int({ error: "Jumlah hari harus bilangan bulat" })
    .min(1, { error: "Minimal 1 hari" })
    .max(365, { error: "Maksimal 365 hari" }),
});
export type EngineerTimers = z.infer<typeof engineerTimersSchema>;

export const cancelEngineerJobSchema = z.object({ reason: textSchema("Alasan", { min: 3, max: 300 }) });
export type CancelEngineerJobInput = z.infer<typeof cancelEngineerJobSchema>;
