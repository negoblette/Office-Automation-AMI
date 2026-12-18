// Validasi Workload dari Google Calendar (2026-12-17): aturan per kalender & kategori di Setting → Engineer.
import { z } from "zod";
import { CalendarOwnerRule } from "@/generated/prisma/enums";
import { GOOGLE_COLOR_IDS } from "@/lib/workload";
import { optionalField } from "./common";

export const CALENDAR_OWNER_RULE_LABEL: Record<CalendarOwnerRule, string> = {
  ATTENDEES: "Tamu yang diundang",
  CREATOR: "Pembuat agenda",
  TITLE: "Nama engineer di judul",
  FIXED: "Seluruhnya milik satu engineer",
};

/** Yang ditampilkan dari tiap agenda: judul & jam, atau hanya jam sibuk (judul tidak disimpan). */
export const CALENDAR_DETAIL_LABEL = { title: "Judul & jam", busy: "Hanya jam sibuk" } as const;

export const calendarRuleSchema = z
  .object({
    enabled: z.boolean(),
    ownerRule: z.enum(CalendarOwnerRule, { error: "Pemilik agenda wajib dipilih" }),
    ownerUserId: optionalField(z.string().max(64)),
    detail: z.enum(["title", "busy"], { error: "Pilih yang ditampilkan" }),
  })
  .superRefine((value, ctx) => {
    if (value.ownerRule === "FIXED" && !value.ownerUserId) ctx.addIssue({ code: "custom", path: ["ownerUserId"], message: "Pilih engineer pemiliknya" });
    if (value.ownerRule === "TITLE" && value.detail === "busy") {
      ctx.addIssue({ code: "custom", path: ["detail"], message: "Pemilik dari nama di judul butuh judul agenda" });
    }
  });
export type CalendarRuleInput = z.infer<typeof calendarRuleSchema>;

export const MAX_CATEGORY_KEYWORDS = 10;

/** Kategori Workload (Tahap 2): kata di judul (dipisah koma) dan/atau warna agenda Google. */
export const workloadCategorySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { error: "Nama wajib diisi" })
      .max(40, { error: "Maksimal 40 karakter" })
      .transform((value) => value.replace(/\s+/g, " ")),
    keywords: z
      .string()
      .max(400, { error: "Terlalu panjang" })
      .transform((value) => {
        const seen = new Set<string>();
        return value
          .split(",")
          .map((keyword) => keyword.trim().replace(/\s+/g, " "))
          .filter((keyword) => keyword && !seen.has(keyword.toLowerCase()) && seen.add(keyword.toLowerCase()));
      })
      .pipe(
        z
          .array(z.string().max(40, { error: "Setiap kata maksimal 40 karakter" }))
          .max(MAX_CATEGORY_KEYWORDS, { error: `Maksimal ${MAX_CATEGORY_KEYWORDS} kata` }),
      ),
    colorIds: z.array(z.enum(GOOGLE_COLOR_IDS)).max(GOOGLE_COLOR_IDS.length),
    sortOrder: z.coerce
      .number({ error: "Urutan wajib diisi" })
      .int({ error: "Urutan harus bilangan bulat" })
      .min(1, { error: "Minimal 1" })
      .max(99, { error: "Maksimal 99" }),
  })
  .superRefine((value, ctx) => {
    if (value.keywords.length === 0 && value.colorIds.length === 0) ctx.addIssue({ code: "custom", path: ["keywords"], message: "Isi kata di judul atau pilih warna" });
  });
export type WorkloadCategoryInput = z.infer<typeof workloadCategorySchema>;
