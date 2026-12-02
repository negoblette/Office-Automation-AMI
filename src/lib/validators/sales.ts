// Validasi Portal Sales (2026-12-01).
import { z } from "zod";
import { SalesActivityType, SalesItemCategory, SalesLicenseTerm, SalesPaymentMode, SalesServiceProvider, SalesStage } from "@/generated/prisma/enums";
import { formatRupiah } from "@/lib/format";
import { opportunityTotal } from "@/lib/sales";
import { amountSchema, emailSchema, isoDateSchema, optionalField, personNameSchema, textSchema } from "./common";
import { timeSchema } from "./attendance";

/** Telepon kantor / HP contact: bebas format (021-…, +62 8…, ext.), hanya angka dan tanda baca telepon. */
const contactPhoneSchema = textSchema("Telepon", { min: 6, max: 30 }).pipe(
  z.string().regex(/^\+?[0-9()\s./-]+$/, { error: "Telepon hanya boleh angka, spasi, +, -, /, ( )" }),
);

/** Contact (Tahap 2): customer dari master yang sudah ada; `ownerId` hanya dipakai Kepala Divisi Sales & Admin. */
export const salesContactSchema = z.object({
  customerId: z.string({ error: "Customer wajib dipilih" }).min(1, { error: "Customer wajib dipilih" }),
  ownerId: optionalField(z.string().min(1)),
  fullName: personNameSchema,
  position: optionalField(textSchema("Jabatan", { max: 100 })),
  department: optionalField(textSchema("Departemen", { max: 100 })),
  phone: optionalField(contactPhoneSchema),
  email: optionalField(emailSchema),
  notes: optionalField(textSchema("Catatan", { max: 1000 })),
});
export type SalesContactInput = z.infer<typeof salesContactSchema>;

// ---------------------------------------------------------------------
// Opportunity (Tahap 3)
// ---------------------------------------------------------------------

/** Bilangan bulat dari input angka (string / number) dalam rentang. */
function intSchema(label: string, min: number, max: number) {
  return z.union([z.string(), z.number()], { error: `${label} wajib diisi` }).transform((value, ctx) => {
    const text = String(value).trim().replace(/\./g, "");
    const number = /^\d+$/.test(text) ? Number(text) : Number.NaN;
    if (!Number.isInteger(number) || number < min || number > max) {
      ctx.addIssue({ code: "custom", message: `${label} harus angka bulat ${min}–${max.toLocaleString("id-ID")}` });
      return z.NEVER;
    }
    return number;
  });
}

const installmentSchema = z.object({
  dueDate: isoDateSchema,
  amount: amountSchema,
  note: optionalField(textSchema("Keterangan", { max: 200 })),
});

/**
 * Item opportunity (2026-12-02): jenis + rinciannya (License tahunan/lifetime wajib, Services Local/External wajib, jenis
 * hardware opsional), vendor, harga jual & harga beli (COGS) per unit, dan cara bayar — penuh (tanggal opsional) atau cicil
 * (≥ 1 termin bertanggal, total = nilai item). Rincian yang tidak sesuai jenis/cara bayar dikosongkan.
 */
const opportunityItemSchema = z
  .object({
    description: textSchema("Item", { min: 2, max: 200 }),
    category: z.enum(SalesItemCategory, { error: "Jenis wajib dipilih" }),
    licenseTerm: optionalField(z.enum(SalesLicenseTerm, { error: "Pilih Yearly atau Lifetime" })),
    serviceProvider: optionalField(z.enum(SalesServiceProvider, { error: "Pilih Local AMI atau External AMI" })),
    hardwareType: optionalField(textSchema("Jenis hardware", { max: 80 })),
    vendor: optionalField(textSchema("Distributor / vendor", { max: 120 })),
    quantity: intSchema("Qty", 1, 1_000_000),
    unitPrice: amountSchema,
    unitCost: optionalField(amountSchema),
    paymentMode: z.enum(SalesPaymentMode, { error: "Cara bayar wajib dipilih" }),
    fullDueDate: optionalField(isoDateSchema),
    installments: z.array(installmentSchema).max(36, { error: "Maksimal 36 termin per item" }),
  })
  .superRefine((item, ctx) => {
    if (item.category === "LICENSE" && !item.licenseTerm) ctx.addIssue({ code: "custom", path: ["licenseTerm"], message: "Pilih Yearly atau Lifetime" });
    if (item.category === "SERVICE" && !item.serviceProvider) ctx.addIssue({ code: "custom", path: ["serviceProvider"], message: "Pilih Local AMI atau External AMI" });
    if (item.paymentMode === "INSTALLMENT") {
      if (item.installments.length === 0) {
        ctx.addIssue({ code: "custom", path: ["installments"], message: "Tambahkan termin cicilan" });
        return;
      }
      const total = item.quantity * item.unitPrice;
      const sum = item.installments.reduce((acc, term) => acc + term.amount, 0);
      if (sum !== total) ctx.addIssue({ code: "custom", path: ["installments"], message: `Total cicilan ${formatRupiah(sum)} harus sama dengan nilai item ${formatRupiah(total)}` });
    }
  })
  .transform((item) => ({
    ...item,
    licenseTerm: item.category === "LICENSE" ? item.licenseTerm : null,
    serviceProvider: item.category === "SERVICE" ? item.serviceProvider : null,
    hardwareType: item.category === "HARDWARE" ? item.hardwareType : null,
    fullDueDate: item.paymentMode === "FULL" ? item.fullDueDate : null,
    installments: item.paymentMode === "INSTALLMENT" ? [...item.installments].sort((a, b) => a.dueDate.localeCompare(b.dueDate)) : [],
  }));
export type SalesOpportunityItemInput = z.infer<typeof opportunityItemSchema>;

/** Batas total supaya hitungan tetap aman di JavaScript (Number) — Rp 9 kuadriliun. */
const MAX_OPPORTUNITY_AMOUNT = Number.MAX_SAFE_INTEGER;

/** Opportunity: item opsional (2026-12-02) — tanpa item nilainya Rp 0. Termin diatur per item. */
export const salesOpportunitySchema = z
  .object({
    name: textSchema("Nama opportunity", { min: 3, max: 150 }),
    customerId: z.string({ error: "Customer wajib dipilih" }).min(1, { error: "Customer wajib dipilih" }),
    contactId: optionalField(z.string().min(1)),
    ownerId: optionalField(z.string().min(1)),
    stage: z.enum(SalesStage, { error: "Stage wajib dipilih" }),
    expectedCloseDate: isoDateSchema,
    notes: optionalField(textSchema("Catatan", { max: 2000 })),
    items: z.array(opportunityItemSchema).max(50, { error: "Maksimal 50 item" }),
  })
  .superRefine((data, ctx) => {
    if (opportunityTotal(data.items) > MAX_OPPORTUNITY_AMOUNT) ctx.addIssue({ code: "custom", path: ["items"], message: "Nilai opportunity terlalu besar" });
  });
export type SalesOpportunityInput = z.infer<typeof salesOpportunitySchema>;

/** Ubah stage dari halaman detail (hanya selama Pending). */
export const opportunityStageSchema = z.enum(SalesStage, { error: "Stage tidak dikenal" });

/** Tandai Win / Lost (tanggal closing, alasan Lost wajib) atau buka lagi (Pending). */
export const opportunityStatusSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("WON"), closedDate: isoDateSchema, note: optionalField(textSchema("Catatan", { max: 500 })) }),
  z.object({ status: z.literal("LOST"), closedDate: isoDateSchema, lostReason: textSchema("Alasan Lost", { min: 3, max: 300 }) }),
  z.object({ status: z.literal("PENDING"), note: optionalField(textSchema("Alasan dibuka lagi", { max: 500 })) }),
]);
export type OpportunityStatusInput = z.infer<typeof opportunityStatusSchema>;

// ---------------------------------------------------------------------
// Aktivitas (Tahap 4)
// ---------------------------------------------------------------------

const activityResultSchema = textSchema("Hasil aktivitas", { min: 3, max: 2000 });

/** Aktivitas: rencana (boleh tanggal lalu = terlambat) atau langsung Selesai dengan hasil (tidak boleh di masa depan, dicek service). */
export const salesActivitySchema = z
  .object({
    type: z.enum(SalesActivityType, { error: "Jenis aktivitas wajib dipilih" }),
    subject: textSchema("Judul", { min: 3, max: 150 }),
    date: isoDateSchema,
    time: timeSchema,
    customerId: z.string({ error: "Customer wajib dipilih" }).min(1, { error: "Customer wajib dipilih" }),
    contactId: optionalField(z.string().min(1)),
    opportunityId: optionalField(z.string().min(1)),
    ownerId: optionalField(z.string().min(1)),
    status: z.enum(["PLANNED", "DONE"], { error: "Status wajib dipilih" }),
    notes: optionalField(textSchema("Agenda / catatan", { max: 2000 })),
    result: optionalField(activityResultSchema),
  })
  .superRefine((data, ctx) => {
    if (data.status === "DONE" && !data.result) ctx.addIssue({ code: "custom", path: ["result"], message: "Hasil aktivitas wajib diisi bila sudah selesai" });
  });
export type SalesActivityInput = z.infer<typeof salesActivitySchema>;

/** Tandai aktivitas rencana sebagai Selesai. */
export const completeActivitySchema = z.object({ result: activityResultSchema });

// ---------------------------------------------------------------------
// Target (Tahap 5)
// ---------------------------------------------------------------------

/** Target satu sales satu tahun: tahunan dan/atau 12 target bulanan; kosong = tidak ada target untuk periode itu. */
export const salesTargetSchema = z.object({
  yearly: optionalField(amountSchema),
  months: z.array(optionalField(amountSchema)).length(12, { error: "Target bulanan harus 12 bulan" }),
});
export type SalesTargetInput = z.infer<typeof salesTargetSchema>;
