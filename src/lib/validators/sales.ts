// Validasi Portal Sales (2026-12-01).
import { z } from "zod";
import { SalesActivityType, SalesItemCategory, SalesLicenseTerm, SalesPaymentMode, SalesProcess, SalesServiceProvider, SalesStage } from "@/generated/prisma/enums";
import { formatRupiah } from "@/lib/format";
import { opportunityTotal } from "@/lib/sales";
import { amountSchema, emailSchema, isoDateSchema, optionalField, parseRupiah, personNameSchema, textSchema } from "./common";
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

/** Nominal rupiah ≥ 0 (boleh 0), mis. COGS termin yang tidak menanggung biaya vendor. */
const nonNegativeAmountSchema = z.union([z.string(), z.number()]).transform((value, ctx) => {
  const amount = parseRupiah(value);
  if (amount === null || amount < 0) {
    ctx.addIssue({ code: "custom", message: "Nominal harus angka bulat tanpa desimal" });
    return z.NEVER;
  }
  return amount;
});

/**
 * Termin cicilan: tanggal boleh kosong (2026-12-04, diisi nanti), nominal wajib. COGS termin opsional (2026-12-04, mis.
 * vendor minta bayar penuh di muka): kosong = COGS item dibagi sebanding nominal termin (`termCogsSplit`).
 */
const installmentSchema = z.object({
  dueDate: optionalField(isoDateSchema),
  amount: amountSchema,
  cogs: optionalField(nonNegativeAmountSchema),
  note: optionalField(textSchema("Keterangan", { max: 200 })),
});

type ItemPayment = {
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
  paymentMode: SalesPaymentMode | null;
  fullDueDate: string | null;
  installments: readonly { dueDate: string | null; amount: number; cogs: number | null }[];
};

/**
 * Masalah pada cara bayar satu item. Cicil tanpa termin = belum dijadwalkan (boleh selama belum Win); bila ada termin, totalnya
 * wajib sama dengan nilai item. `required` (2026-12-10, saat ditandai Win): cara bayar dan tanggal setiap termin wajib terisi.
 */
export function paymentIssues(item: ItemPayment, { required = false }: { required?: boolean } = {}): { path: (string | number)[]; message: string }[] {
  const issues: { path: (string | number)[]; message: string }[] = [];
  if (required) {
    if (!item.paymentMode) issues.push({ path: ["paymentMode"], message: "Cara bayar wajib dipilih" });
    if (item.paymentMode === "FULL" && !item.fullDueDate) issues.push({ path: ["fullDueDate"], message: "Tanggal bayar wajib diisi" });
    if (item.paymentMode === "INSTALLMENT") {
      if (!item.installments.length) issues.push({ path: ["installments"], message: "Termin pembayaran wajib diisi" });
      item.installments.forEach((term, index) => {
        if (!term.dueDate) issues.push({ path: ["installments", index, "dueDate"], message: "Tanggal termin wajib diisi" });
      });
    }
  }
  if (item.paymentMode !== "INSTALLMENT" || !item.installments.length) return issues;
  const total = item.quantity * item.unitPrice;
  const sum = item.installments.reduce((acc, term) => acc + term.amount, 0);
  if (sum !== total) issues.push({ path: ["installments"], message: `Total cicilan ${formatRupiah(sum)} harus sama dengan nilai item ${formatRupiah(total)}` });
  // COGS per termin (opsional): tidak boleh melebihi COGS item; bila semua termin diisi, totalnya = COGS item.
  const filled = item.installments.filter((term) => term.cogs !== null);
  if (!filled.length) return issues;
  if (item.unitCost === null) return [...issues, { path: ["unitCost"], message: "Isi harga beli dulu untuk mengatur COGS per termin" }];
  const cogs = item.quantity * item.unitCost;
  const cogsSum = filled.reduce((acc, term) => acc + (term.cogs ?? 0), 0);
  if (cogsSum > cogs) {
    issues.push({ path: ["installments"], message: `Total COGS termin ${formatRupiah(cogsSum)} melebihi COGS item ${formatRupiah(cogs)}` });
  } else if (filled.length === item.installments.length && cogsSum !== cogs) {
    issues.push({ path: ["installments"], message: `Total COGS termin ${formatRupiah(cogsSum)} harus sama dengan COGS item ${formatRupiah(cogs)}` });
  }
  return issues;
}

/** Cara bayar satu item (form opportunity & dialog Win). */
const paymentFields = {
  paymentMode: optionalField(z.enum(SalesPaymentMode, { error: "Cara bayar tidak dikenal" })),
  fullDueDate: optionalField(isoDateSchema),
  installments: z.array(installmentSchema).max(36, { error: "Maksimal 36 termin per item" }),
};

/** Isian yang tidak sesuai cara bayar dikosongkan; termin bertanggal urut tanggal, yang tanpa tanggal di akhir. */
function normalizePayment<T extends Pick<ItemPayment, "paymentMode" | "fullDueDate"> & { installments: { dueDate: string | null }[] }>(item: T): T {
  return {
    ...item,
    fullDueDate: item.paymentMode === "FULL" ? item.fullDueDate : null,
    installments: item.paymentMode === "INSTALLMENT" ? [...item.installments].sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999")) : [],
  };
}

/** Jenis item + rinciannya (2026-12-10): Hardware / Non Hardware (Perpetual, Subscription, Principal Warranty) / Services (Internal, External). */
const itemTypeFields = {
  category: z.enum(SalesItemCategory, { error: "Jenis wajib dipilih" }),
  licenseTerm: optionalField(z.enum(SalesLicenseTerm, { error: "Pilih Perpetual, Subscription, atau Principal Warranty" })),
  serviceProvider: optionalField(z.enum(SalesServiceProvider, { error: "Pilih Internal atau External" })),
  hardwareType: optionalField(textSchema("Jenis hardware", { max: 80 })),
};
type ItemType = { category: SalesItemCategory; licenseTerm: SalesLicenseTerm | null; serviceProvider: SalesServiceProvider | null; hardwareType: string | null };

function typeIssues(item: ItemType): { path: string[]; message: string }[] {
  if (item.category === "LICENSE" && !item.licenseTerm) return [{ path: ["licenseTerm"], message: "Pilih Perpetual, Subscription, atau Principal Warranty" }];
  if (item.category === "SERVICE" && !item.serviceProvider) return [{ path: ["serviceProvider"], message: "Pilih Internal atau External" }];
  return [];
}

/** Rincian yang tidak sesuai jenisnya dikosongkan. */
function normalizeType<T extends ItemType>(item: T): T {
  return {
    ...item,
    licenseTerm: item.category === "LICENSE" ? item.licenseTerm : null,
    serviceProvider: item.category === "SERVICE" ? item.serviceProvider : null,
    hardwareType: item.category === "HARDWARE" ? item.hardwareType : null,
  };
}

/**
 * Item opportunity (2026-12-02, revisi 2026-12-10): SKU (opsional), jenis + rinciannya (`itemTypeFields`; rincian Non Hardware &
 * Services wajib, jenis hardware opsional), vendor dari master Customer (opsional), harga jual & harga
 * beli (COGS) per unit, dan cara bayar opsional — belum diatur, bayar penuh (tanggal opsional), atau cicil (termin dengan
 * tanggal opsional; bila ada termin, totalnya = nilai item). Rincian yang tidak sesuai jenis/cara bayar dikosongkan.
 */
const opportunityItemSchema = z
  .object({
    description: textSchema("Nama barang / jasa", { min: 2, max: 200 }),
    sku: optionalField(textSchema("SKU", { max: 80 })),
    ...itemTypeFields,
    vendorId: optionalField(z.string().min(1)),
    quantity: intSchema("Qty", 1, 1_000_000),
    unitPrice: amountSchema,
    unitCost: optionalField(amountSchema),
    ...paymentFields,
  })
  .superRefine((item, ctx) => {
    for (const issue of [...typeIssues(item), ...paymentIssues(item)]) ctx.addIssue({ code: "custom", ...issue });
  })
  .transform((item) => normalizePayment(normalizeType(item)));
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
    /** Sales process (2026-12-04): New Customer / New Solution / Expansion / Renewal. */
    salesProcess: z.enum(SalesProcess, { error: "Sales process wajib dipilih" }),
    expectedCloseDate: isoDateSchema,
    /** Nomor Sales Order (opsional, 2026-12-04). */
    salesOrderNo: optionalField(textSchema("Nomor SO", { max: 60 })),
    notes: optionalField(textSchema("Catatan", { max: 2000 })),
    items: z.array(opportunityItemSchema).max(50, { error: "Maksimal 50 item" }),
  })
  .superRefine((data, ctx) => {
    if (opportunityTotal(data.items) > MAX_OPPORTUNITY_AMOUNT) ctx.addIssue({ code: "custom", path: ["items"], message: "Nilai opportunity terlalu besar" });
  });
export type SalesOpportunityInput = z.infer<typeof salesOpportunitySchema>;

/** Ubah stage dari halaman detail (hanya selama Pending). */
export const opportunityStageSchema = z.enum(SalesStage, { error: "Stage tidak dikenal" });

/**
 * Cara bayar satu item di dialog Win (2026-12-10): termin wajib lengkap. Qty & harga hanya untuk mengecek total di browser; server
 * mengecek ulang dengan nilai di database.
 */
const winItemSchema = z
  .object({
    id: z.string().min(1),
    quantity: intSchema("Qty", 1, 1_000_000),
    unitPrice: amountSchema,
    unitCost: optionalField(amountSchema),
    ...paymentFields,
  })
  .superRefine((item, ctx) => {
    for (const issue of paymentIssues(item, { required: true })) ctx.addIssue({ code: "custom", ...issue });
  })
  .transform(normalizePayment);
export type WinItemInput = z.infer<typeof winItemSchema>;

/**
 * Tandai Win (termin pembayaran semua item wajib terisi; `items` kosong = memakai termin yang sudah tersimpan) / Lost (alasan
 * wajib) dengan tanggal closing, atau buka lagi (Pending).
 */
export const opportunityStatusSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("WON"),
    closedDate: isoDateSchema,
    note: optionalField(textSchema("Catatan", { max: 500 })),
    items: z.array(winItemSchema).max(50).optional(),
  }),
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

/** Target satu sales satu tahun: tahunan dan/atau 4 target kuartal (2026-12-10); kosong = tidak ada target untuk periode itu. */
export const salesTargetSchema = z.object({
  yearly: optionalField(amountSchema),
  quarters: z.array(optionalField(amountSchema)).length(4, { error: "Target kuartal harus 4 kuartal" }),
});
export type SalesTargetInput = z.infer<typeof salesTargetSchema>;

// ---------------------------------------------------------------------
// Database Item (2026-12-10)
// ---------------------------------------------------------------------

/** Barang / jasa di Database Item (diisi Admin): nama, SKU, jenis + rinciannya, dan vendor dari master Customer (opsional). */
export const salesCatalogItemSchema = z
  .object({
    name: textSchema("Nama barang / jasa", { min: 2, max: 200 }),
    sku: optionalField(textSchema("SKU", { max: 80 })),
    ...itemTypeFields,
    vendorId: optionalField(z.string().min(1)),
  })
  .superRefine((item, ctx) => {
    for (const issue of typeIssues(item)) ctx.addIssue({ code: "custom", ...issue });
  })
  .transform(normalizeType);
export type SalesCatalogItemInput = z.infer<typeof salesCatalogItemSchema>;

// ---------------------------------------------------------------------
// Pending Invoice (2026-12-04)
// ---------------------------------------------------------------------

/**
 * Invoice per tagihan (2026-12-04, revisi #3): satu termin (`kind: "term"`) atau satu item yang belum punya termin
 * (`kind: "item"`, seluruh nilai item). Dicentang = sudah di-invoice (tanggal invoice wajib) atau batalkan tandanya.
 */
const invoiceUnitRef = { kind: z.enum(["term", "item"], { error: "Jenis tagihan tidak dikenal" }), id: z.string().min(1, { error: "Tagihan tidak dikenal" }) };
export const invoiceUnitSchema = z.discriminatedUnion("invoiced", [
  z.object({ ...invoiceUnitRef, invoiced: z.literal(true), invoiceDate: isoDateSchema }),
  z.object({ ...invoiceUnitRef, invoiced: z.literal(false) }),
]);
export type InvoiceUnitInput = z.infer<typeof invoiceUnitSchema>;
