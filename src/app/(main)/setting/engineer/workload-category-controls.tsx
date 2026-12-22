"use client";

import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Controller, type FieldValues, useFormContext } from "react-hook-form";
import type { z } from "zod";
import { TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { MAX_CATEGORY_KEYWORDS, workloadCategorySchema } from "@/lib/validators/workload";
import { GOOGLE_COLOR_IDS, GOOGLE_EVENT_COLORS, isGoogleColorId } from "@/lib/workload";
import { deleteWorkloadCategoryAction, saveWorkloadCategoryAction } from "./actions";

export type CategoryView = { id: string; name: string; keywords: string[]; colorIds: string[]; sortOrder: number };

/** Pilihan warna agenda Google, dengan contoh warnanya. */
function ColorField() {
  const { control } = useFormContext<FieldValues>();
  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2">
      <legend className="mb-2 text-[13px] font-bold text-ink-2">Warna agenda di Google</legend>
      <Controller
        control={control}
        name="colorIds"
        render={({ field }) => {
          const values: string[] = Array.isArray(field.value) ? field.value : [];
          return (
            <div className="flex flex-wrap gap-x-5 gap-y-1">
              {GOOGLE_COLOR_IDS.map((id) => (
                <label key={id} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="size-[18px] shrink-0 cursor-pointer accent-primary"
                    checked={values.includes(id)}
                    onChange={(event) => field.onChange(event.target.checked ? [...values, id] : values.filter((value) => value !== id))}
                  />
                  <span className="size-3.5 rounded-full" style={{ backgroundColor: GOOGLE_EVENT_COLORS[id].hex }} aria-hidden />
                  {GOOGLE_EVENT_COLORS[id].label}
                </label>
              ))}
            </div>
          );
        }}
      />
    </fieldset>
  );
}

/** Tambah (tanpa `category`) atau ubah kategori Workload. */
export function CategoryDialog({ category, nextOrder }: { category?: CategoryView; nextOrder: number }) {
  const defaults: z.input<typeof workloadCategorySchema> = {
    name: category?.name ?? "",
    keywords: category?.keywords.join(", ") ?? "",
    colorIds: (category?.colorIds ?? []).filter(isGoogleColorId),
    sortOrder: category?.sortOrder ?? nextOrder,
  };
  return (
    <FormDialog
      trigger={
        category ? (
          <Button variant="ghost" size="icon-sm" aria-label={`Ubah ${category.name}`}>
            <Pencil aria-hidden />
          </Button>
        ) : (
          <Button variant="outline" size="lg">
            <Plus aria-hidden /> Tambah kategori
          </Button>
        )
      }
      title={category ? `Ubah ${category.name}` : "Tambah Kategori Workload"}
      description="Agenda masuk kategori pertama yang cocok, mulai dari urutan terkecil."
      schema={workloadCategorySchema}
      defaults={defaults}
      submitLabel="Simpan"
      action={(values) => saveWorkloadCategoryAction(category?.id ?? null, values)}
      wide
    >
      <TextInputField name="name" label="Nama" required maxLength={40} />
      <TextInputField name="sortOrder" label="Urutan" required type="number" inputMode="numeric" min={1} max={99} step={1} />
      <TextInputField
        name="keywords"
        label="Kata di judul"
        hint={`Pisahkan dengan koma, maks. ${MAX_CATEGORY_KEYWORDS} kata. Dicocokkan sebagai kata utuh, huruf besar/kecil tidak dibedakan.`}
        placeholder="mis. PoC, Demo"
        className="sm:col-span-2"
      />
      <ColorField />
    </FormDialog>
  );
}

export function DeleteCategoryButton({ category }: { category: CategoryView }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, notify } = useFeedback();
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      disabled={pending}
      aria-label={`Hapus ${category.name}`}
      onClick={async () => {
        const ok = await confirm({ title: `Hapus ${category.name}?`, description: "Agendanya pindah ke kategori lain yang cocok, atau Tanpa kategori.", confirmLabel: "Hapus", tone: "danger" });
        if (!ok) return;
        startTransition(async () => {
          const result = await deleteWorkloadCategoryAction(category.id);
          if (!result.ok) return notify(result.error, "danger");
          notify(`${category.name} dihapus`);
          router.refresh();
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />}
    </Button>
  );
}
