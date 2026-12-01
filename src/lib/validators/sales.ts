// Validasi Portal Sales (2026-12-01).
import { z } from "zod";
import { emailSchema, optionalField, personNameSchema, textSchema } from "./common";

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
