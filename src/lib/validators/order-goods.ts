// Barang pesanan customer (2026-12-11): penerimaan & pengiriman oleh Operational. Aturan tanggal, hak akses & status
// pesanannya dicek di services/order-goods.ts.
import { z } from "zod";
import { splitSerials } from "./asset";
import { isoDateSchema, optionalField, textSchema } from "./common";

export const MAX_ORDER_ROWS = 50;
const MAX_ROW_QUANTITY = 10_000;

const requiredId = (message: string) => z.string({ error: message }).min(1, { error: message });

/** Satu jenis barang yang datang. Serial number opsional, satu per baris, tidak lebih banyak dari jumlahnya. */
const orderReceiptRowSchema = z
  .object({
    deviceName: textSchema("Nama barang", { min: 2, max: 150 }),
    quantity: z.coerce
      .number({ error: "Jumlah wajib diisi" })
      .int({ error: "Jumlah harus bilangan bulat" })
      .min(1, { error: "Jumlah minimal 1" })
      .max(MAX_ROW_QUANTITY, { error: `Jumlah maksimal ${MAX_ROW_QUANTITY.toLocaleString("id-ID")}` }),
    serials: z.preprocess((value) => (typeof value === "string" ? splitSerials(value) : (value ?? [])), z.array(z.string())),
    condition: z.enum(["GOOD", "DAMAGED", "INCOMPLETE"], { error: "Kondisi wajib dipilih" }),
    note: optionalField(textSchema("Catatan", { max: 500 })),
  })
  .superRefine((row, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    const badLength = row.serials.find((serial) => serial.length < 3 || serial.length > 50);
    const repeated = row.serials.find((serial, index) => row.serials.indexOf(serial) !== index);
    if (badLength) issue("serials", `Serial number ${badLength} harus 3–50 karakter`);
    else if (repeated) issue("serials", `Serial number ${repeated} ditulis dua kali`);
    else if (row.serials.length > row.quantity) issue("serials", `Ada ${row.serials.length} serial number, lebih banyak dari jumlah (${row.quantity})`);
    if (row.condition !== "GOOD" && !row.note) issue("note", "Jelaskan apa yang rusak atau kurang");
  });

/** Satu kedatangan barang pesanan = satu HAF. */
export const orderReceiptSchema = z.object({
  ownership: z.enum(["PRINCIPAL", "DISTRIBUTOR"], { error: "Pilih principal atau distributor" }),
  ownerName: textSchema("Nama principal / distributor", { min: 2, max: 100 }),
  contactName: textSchema("Nama kontak", { min: 2, max: 100 }),
  senderName: optionalField(textSchema("Nama pengirim", { min: 2, max: 100 })),
  receivedDate: isoDateSchema,
  picId: requiredId("PIC wajib dipilih"),
  receiverId: requiredId("Penerima wajib dipilih"),
  note: optionalField(textSchema("Catatan", { max: 500 })),
  completeness: z.enum(["COMPLETE", "PARTIAL"], { error: "Pilih sudah lengkap atau baru sebagian" }),
  items: z
    .array(orderReceiptRowSchema)
    .min(1, { error: "Tambahkan minimal 1 barang" })
    .max(MAX_ORDER_ROWS, { error: `Maksimal ${MAX_ORDER_ROWS} baris` }),
});
export type OrderReceiptInput = z.infer<typeof orderReceiptSchema>;

/** Operational: barang sudah dikirim ke customer. Timer Implementation mulai dari tanggal ini. */
export const orderSentSchema = z.object({
  sentDate: isoDateSchema,
  note: optionalField(textSchema("Catatan", { max: 500 })),
});
export type OrderSentInput = z.infer<typeof orderSentSchema>;
