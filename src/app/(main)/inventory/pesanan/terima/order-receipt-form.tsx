"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { FileCheckCorner, Loader2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form";
import type { z } from "zod";
import { DateInputField, FormSection, SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { FormAlert } from "@/components/form/form-actions";
import { useUnsavedChangesGuard } from "@/components/form/unsaved-changes";
import { useActionSubmit } from "@/components/form/use-action-submit";
import { useFeedback } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { RETURN_CONDITION_LABEL } from "@/lib/demo-loan";
import { toOptions } from "@/lib/labels";
import type { GoodsReceiptFormOptions } from "@/lib/services/goods-receipt-queries";
import { splitSerials } from "@/lib/validators/asset";
import { MAX_ORDER_ROWS, orderReceiptSchema } from "@/lib/validators/order-goods";
import { OwnerFields } from "../../penerimaan/receipt-form";
import { receiveOrderAction } from "../actions";

type FormInput = z.input<typeof orderReceiptSchema>;
type FormOutput = z.output<typeof orderReceiptSchema>;

const EMPTY_ROW = { deviceName: "", quantity: 1, serials: "", condition: "GOOD", note: "" } as const;

function ItemRow({ index, onRemove }: { index: number; onRemove?: () => void }) {
  const { control } = useFormContext<FormInput>();
  const base = `items.${index}` as const;
  const quantity = Number(useWatch({ control, name: `${base}.quantity` })) || 0;
  const condition = useWatch({ control, name: `${base}.condition` });
  const serials = useWatch({ control, name: `${base}.serials` });
  const filled = typeof serials === "string" ? splitSerials(serials).length : 0;
  return (
    <li className="rounded-[16px] p-4 shadow-[inset_0_0_0_1px_var(--edge)]">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="font-semibold text-ink">Barang {index + 1}</p>
        {onRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove} aria-label={`Hapus barang ${index + 1}`}>
            <Trash2 aria-hidden /> Hapus
          </Button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInputField name={`${base}.deviceName`} label="Nama barang" required autoComplete="off" />
        <TextInputField name={`${base}.quantity`} label="Jumlah yang datang" required type="number" inputMode="numeric" min={1} step={1} />
        <TextareaField
          name={`${base}.serials`}
          label="Serial number (opsional)"
          className="sm:col-span-2"
          rows={Math.min(Math.max(quantity, 2), 8)}
          placeholder="Satu serial number per baris"
          hint={filled > 0 ? `${filled} dari ${quantity} terisi` : undefined}
        />
        <SelectInputField name={`${base}.condition`} label="Kondisi" required options={toOptions(RETURN_CONDITION_LABEL)} />
        <TextInputField name={`${base}.note`} label={condition === "GOOD" ? "Catatan (opsional)" : "Apa yang rusak / kurang"} required={condition !== "GOOD"} autoComplete="off" />
      </div>
    </li>
  );
}

/** Operational mencatat satu kedatangan barang pesanan customer. Dicek ulang di server. */
export function OrderReceiptForm({ opportunityId, defaultValues, options, today }: {
  opportunityId: string;
  defaultValues: FormInput;
  options: GoodsReceiptFormOptions;
  today: string;
}) {
  const router = useRouter();
  const { notify } = useFeedback();
  const form = useForm<FormInput, unknown, FormOutput>({ resolver: zodResolver(orderReceiptSchema), defaultValues });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const { serverError, pending, submit } = useActionSubmit(form);
  useUnsavedChangesGuard(form.formState.isDirty);
  const [incomplete, setIncomplete] = useState(false);
  const itemsError = form.formState.errors.items?.message ?? form.formState.errors.items?.root?.message;

  const onSubmit = form.handleSubmit(
    (values) => {
      setIncomplete(false);
      submit(
        () => receiveOrderAction(opportunityId, values),
        (data) => {
          notify(`Penerimaan tercatat, HAF ${data.hafNumber} siap dicetak`);
          router.push("/inventory/pesanan?tab=riwayat");
        },
      );
    },
    () => setIncomplete(true),
  );

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        <FormAlert message={serverError} />
        <div className="flex flex-col gap-[26px] rounded-2xl bg-card p-5 shadow-card sm:p-6">
          <FormSection title="Asal barang">
            <OwnerFields owners={options.owners} />
            <TextInputField name="contactName" label="Kontak (up:)" required autoComplete="off" />
            <TextInputField name="senderName" label="Pengirim (opsional)" autoComplete="off" placeholder="mis. kurir distributor" />
          </FormSection>

          <FormSection title="Penerimaan">
            <DateInputField name="receivedDate" label="Tanggal terima" required max={today} />
            <SelectInputField name="receiverId" label="Diterima oleh" required options={options.employees} placeholder="Pilih karyawan…" />
            <SelectInputField name="picId" label="PIC" required options={options.pics} placeholder="Pilih PIC…" hint="Engineer / Sales yang menangani pesanan ini." />
            <SelectInputField
              name="completeness"
              label="Kelengkapan pesanan"
              required
              options={[
                { value: "COMPLETE", label: "Lengkap, semua barang sudah datang" },
                { value: "PARTIAL", label: "Baru sebagian" },
              ]}
              placeholder="Pilih…"
              hint="Engineer baru diberi tahu setelah lengkap."
            />
            <TextareaField name="note" label="Catatan (opsional)" className="sm:col-span-2" rows={2} maxLength={500} />
          </FormSection>

          <FormSection title="Barang yang datang">
            <ol className="flex flex-col gap-4 sm:col-span-2" aria-label="Barang yang datang">
              {fields.map((field, index) => (
                <ItemRow key={field.id} index={index} onRemove={fields.length > 1 ? () => remove(index) : undefined} />
              ))}
            </ol>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Button type="button" variant="outline" className="self-start" disabled={fields.length >= MAX_ORDER_ROWS} onClick={() => append({ ...EMPTY_ROW })}>
                <Plus aria-hidden /> Tambah barang
              </Button>
              {itemsError && <p className="text-[12.5px] font-semibold text-red-ink">{itemsError}</p>}
            </div>
          </FormSection>
        </div>

        {incomplete && <FormAlert message="Masih ada isian yang belum lengkap. Periksa kolom yang ditandai." />}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link href="/inventory/pesanan" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Batal
          </Link>
          <Button type="submit" size="lg" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" aria-hidden /> : <FileCheckCorner aria-hidden />}
            Simpan & Terbitkan HAF
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}
