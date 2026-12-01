"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { CalendarRange, Loader2, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Controller, FormProvider, useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form";
import type { z } from "zod";
import { DateInputField, FormSection, SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { FormAlert } from "@/components/form/form-actions";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { RupiahInput } from "@/components/form/rupiah-input";
import { SelectField } from "@/components/form/select-field";
import { DraftNotice, useFormDraft, useUnsavedChangesGuard } from "@/components/form/unsaved-changes";
import { useActionSubmit } from "@/components/form/use-action-submit";
import { useFeedback } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { opportunityTotal, SALES_STAGE_LABEL, SALES_STAGE_PROBABILITY, SALES_STAGES, TERM_PERIOD_LABEL, TERM_PERIODS } from "@/lib/sales";
import type { OpportunityFormOptions } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { salesOpportunitySchema } from "@/lib/validators/sales";
import { saveOpportunityAction } from "./actions";
import { emptyItem } from "./form-defaults";

type Input = z.input<typeof salesOpportunitySchema>;
type Output = z.output<typeof salesOpportunitySchema>;
const NO_CONTACT = "__none__";
const MAX_ITEMS = 50;
const MAX_TERMS = 40;

const stageOptions = SALES_STAGES.map((stage) => ({ value: stage, label: `${SALES_STAGE_LABEL[stage]} · ${SALES_STAGE_PROBABILITY[stage]}%` }));
const periodOptions = TERM_PERIODS.map((period) => ({ value: period, label: TERM_PERIOD_LABEL[period] }));

const emptyTerm = (year: number) => ({ year: String(year), period: "FULL" as const, amount: null as unknown as number, note: "" });

/**
 * Form opportunity (Tahap 3): data utama, item (qty × harga dihitung otomatis), dan termin pembayaran opsional per tahun
 * atau per kuartal (nominal boleh berbeda; totalnya harus sama dengan nilai opportunity).
 */
export function OpportunityForm({
  opportunityId,
  defaultValues,
  options,
  draftKey,
  stageLocked = false,
}: {
  opportunityId: string | null;
  defaultValues: Input;
  options: OpportunityFormOptions;
  draftKey: string;
  /** Opportunity Win/Lost: stage dikunci sampai dibuka lagi. */
  stageLocked?: boolean;
}) {
  const router = useRouter();
  const { notify } = useFeedback();
  const form = useForm<Input, unknown, Output>({ resolver: zodResolver(salesOpportunitySchema), defaultValues });
  const { serverError, pending, submit } = useActionSubmit(form);
  useUnsavedChangesGuard(form.formState.isDirty);
  const draft = useFormDraft(form, draftKey);

  const customerId = useWatch({ control: form.control, name: "customerId" });
  const contacts = options.contacts.filter((contact) => contact.customerId === customerId);
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const total = opportunityTotal(items);
  const termsError = form.formState.errors.terms?.root?.message ?? form.formState.errors.terms?.message;
  const itemsError = form.formState.errors.items?.root?.message ?? form.formState.errors.items?.message;

  const onSubmit = form.handleSubmit((values) =>
    submit(
      () => saveOpportunityAction(opportunityId, values),
      (data) => {
        draft.clear();
        notify(opportunityId ? "Opportunity diperbarui" : "Opportunity ditambahkan");
        router.push(`/sales/opportunity/${data.id}`);
      },
    ),
  );

  return (
    <FormProvider {...form}>
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
        {draft.pendingDraft && <DraftNotice savedAt={draft.pendingDraft.savedAt} onRestore={draft.restore} onDiscard={draft.discard} />}
        <FormAlert message={serverError} />

        <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
          <FormSection title="Informasi Opportunity">
            <TextInputField name="name" label="Nama opportunity" required placeholder="mis. Pengadaan Server Data Center 2027" className="sm:col-span-2" />
            <FormField label="Customer" htmlFor="customerId" required error={form.formState.errors.customerId?.message} hint="Customer belum ada? Tambahkan lewat menu Contact → Tambah Customer.">
              <Controller
                control={form.control}
                name="customerId"
                render={({ field }) => (
                  <SelectField
                    id="customerId"
                    options={options.customers}
                    value={field.value || null}
                    placeholder="Pilih customer…"
                    aria-invalid={form.formState.errors.customerId ? true : undefined}
                    aria-describedby={fieldDescriptionId("customerId")}
                    onChange={(value) => {
                      // Ganti customer → contact lama (milik customer lain) dikosongkan.
                      if ((value ?? "") !== field.value) form.setValue("contactId", "");
                      field.onChange(value ?? "");
                    }}
                  />
                )}
              />
            </FormField>
            <FormField
              label="Contact"
              htmlFor="contactId"
              error={form.formState.errors.contactId?.message}
              hint={!customerId ? "Pilih customer dulu" : contacts.length ? undefined : "Belum ada contact untuk customer ini (tambahkan di menu Contact)"}
            >
              <Controller
                control={form.control}
                name="contactId"
                render={({ field }) => (
                  <SelectField
                    id="contactId"
                    options={[{ value: NO_CONTACT, label: "Tanpa contact" }, ...contacts]}
                    value={(field.value as string) || NO_CONTACT}
                    disabled={!customerId}
                    onChange={(value) => field.onChange(value === NO_CONTACT || !value ? "" : value)}
                  />
                )}
              />
            </FormField>
            <SelectInputField
              name="stage"
              label="Stage"
              required
              options={stageOptions}
              disabled={stageLocked}
              hint={stageLocked ? "Opportunity sudah Win/Lost — buka lagi dulu untuk mengubah stage." : "Win rate naik setiap stage maju."}
            />
            <DateInputField name="expectedCloseDate" label="Perkiraan closing" required />
            {options.owners && <SelectInputField name="ownerId" label="Sales pemilik" required options={options.owners} />}
            <TextareaField name="notes" label="Catatan" rows={3} className="sm:col-span-2" />
          </FormSection>
        </section>

        <ItemsSection itemsError={itemsError} total={total} />
        <TermsSection termsError={termsError} total={total} />

        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Link href={opportunityId ? `/sales/opportunity/${opportunityId}` : "/sales/opportunity"} className={buttonVariants({ variant: "outline", size: "lg" })}>
            Batal
          </Link>
          <Button type="submit" size="lg" disabled={pending}>
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            Simpan
          </Button>
        </div>
      </form>
    </FormProvider>
  );
}

function useTypedForm() {
  return useFormContext<Input, unknown, Output>();
}

/** Item: deskripsi, qty, harga satuan → total baris & nilai opportunity dihitung otomatis. */
function ItemsSection({ itemsError, total }: { itemsError?: string; total: number }) {
  const form = useTypedForm();
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const items = useWatch({ control: form.control, name: "items" }) ?? [];

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <div className="border-b border-border p-5 sm:px-6">
        <h2 className="text-[21px] font-semibold">Item</h2>
        <p className="text-sm text-muted-foreground">Nominal diketik manual; total = qty × harga satuan.</p>
        {itemsError && <p className="mt-2 text-sm font-semibold text-danger">{itemsError}</p>}
      </div>
      <div className="flex flex-col divide-y divide-border">
        {fields.map((field, index) => {
          const errors = form.formState.errors.items?.[index];
          const line = items[index];
          const lineTotal = opportunityTotal(line ? [line] : []);
          return (
            <div key={field.id} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-4 p-5 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,10rem)_auto] sm:px-6 xl:grid-cols-[minmax(0,1fr)_6rem_11rem_10rem_auto] xl:items-start">
              <TextInputField name={`items.${index}.description`} label={`Item ${index + 1}`} required placeholder="mis. Lisensi Microsoft 365 E3 (1 tahun)" className="col-span-full xl:col-span-1" />
              <TextInputField name={`items.${index}.quantity`} label="Qty" required inputMode="numeric" />
              <FormField label="Harga satuan" htmlFor={`items.${index}.unitPrice`} required error={errors?.unitPrice?.message}>
                <Controller
                  control={form.control}
                  name={`items.${index}.unitPrice`}
                  render={({ field: priceField }) => (
                    <RupiahInput
                      id={`items.${index}.unitPrice`}
                      value={priceField.value as number | null}
                      onChange={priceField.onChange}
                      onBlur={priceField.onBlur}
                      aria-required
                      aria-invalid={errors?.unitPrice ? true : undefined}
                      aria-describedby={fieldDescriptionId(`items.${index}.unitPrice`)}
                    />
                  )}
                />
              </FormField>
              <div className="col-span-full flex flex-col gap-1.5 sm:col-span-1">
                <span className="text-sm font-semibold text-ink-2">Total</span>
                <span className="flex h-11 items-center font-semibold tabular-nums">{formatRupiah(lineTotal)}</span>
              </div>
              <div className="col-span-full flex items-end sm:col-span-1 sm:h-full sm:pt-7">
                <Button type="button" variant="ghost" size="icon-sm" aria-label={`Hapus item ${index + 1}`} disabled={fields.length === 1} onClick={() => remove(index)}>
                  <Trash2 />
                </Button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-5 sm:px-6">
        <Button type="button" variant="outline" size="sm" disabled={fields.length >= MAX_ITEMS} onClick={() => append(emptyItem())}>
          <Plus aria-hidden /> Tambah Item
        </Button>
        <p className="text-sm text-muted-foreground">
          Nilai opportunity <span className="ml-2 text-lg font-bold text-foreground tabular-nums">{formatRupiah(total)}</span>
        </p>
      </div>
    </section>
  );
}

/** Termin pembayaran: per tahun atau per kuartal (nominal boleh berbeda), opsional. */
function TermsSection({ termsError, total }: { termsError?: string; total: number }) {
  const form = useTypedForm();
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name: "terms" });
  const terms = useWatch({ control: form.control, name: "terms" }) ?? [];
  const termTotal = terms.reduce((sum, term) => sum + (Number(term?.amount) || 0), 0);
  const difference = total - termTotal;
  const lastYear = Number(terms.at(-1)?.year) || new Date().getFullYear();

  /** Bagi nilai opportunity rata ke 4 kuartal satu tahun (sisa pembulatan di Q4) — bisa diubah setelahnya. */
  const splitQuarterly = () => {
    const year = Number(terms.at(-1)?.year) || new Date().getFullYear();
    const base = Math.floor(total / 4);
    replace(
      (["Q1", "Q2", "Q3", "Q4"] as const).map((period, index) => ({
        year: String(year),
        period,
        amount: (index === 3 ? total - base * 3 : base) as unknown as number,
        note: "",
      })),
    );
  };

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border p-5 sm:px-6">
        <div>
          <h2 className="text-[21px] font-semibold">Termin Pembayaran</h2>
          <p className="text-sm text-muted-foreground">Opsional. Multi year: satu baris per tahun, atau bagi per kuartal dengan nominal berbeda.</p>
        </div>
        <Button type="button" variant="outline" size="sm" disabled={total <= 0} onClick={splitQuarterly}>
          <CalendarRange aria-hidden /> Bagi rata per kuartal
        </Button>
      </div>
      {termsError && <p className="px-5 pt-4 text-sm font-semibold text-danger sm:px-6">{termsError}</p>}
      {fields.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground sm:px-6">Belum ada termin. Pembayaran dianggap sekali bayar.</p>
      ) : (
        <div className="flex flex-col divide-y divide-border">
          {fields.map((field, index) => {
            const errors = form.formState.errors.terms?.[index];
            return (
              <div key={field.id} className="grid gap-4 p-5 sm:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] sm:px-6 xl:grid-cols-[7rem_12rem_11rem_minmax(0,1fr)_auto] xl:items-start">
                <TextInputField name={`terms.${index}.year`} label="Tahun" required inputMode="numeric" />
                <SelectInputField name={`terms.${index}.period`} label="Periode" required options={periodOptions} />
                <FormField label="Nominal" htmlFor={`terms.${index}.amount`} required error={errors?.amount?.message}>
                  <Controller
                    control={form.control}
                    name={`terms.${index}.amount`}
                    render={({ field: amountField }) => (
                      <RupiahInput
                        id={`terms.${index}.amount`}
                        value={amountField.value as number | null}
                        onChange={amountField.onChange}
                        onBlur={amountField.onBlur}
                        aria-required
                        aria-invalid={errors?.amount ? true : undefined}
                        aria-describedby={fieldDescriptionId(`terms.${index}.amount`)}
                      />
                    )}
                  />
                </FormField>
                <TextInputField name={`terms.${index}.note`} label="Keterangan" placeholder="mis. DP 30% / setelah instalasi" className="sm:col-span-2 xl:col-span-1" />
                <div className="flex items-end xl:h-full xl:pt-7">
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={`Hapus termin ${index + 1}`} onClick={() => remove(index)}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-5 sm:px-6">
        <Button type="button" variant="outline" size="sm" disabled={fields.length >= MAX_TERMS} onClick={() => append(emptyTerm(fields.length ? lastYear + 1 : lastYear))}>
          <Plus aria-hidden /> Tambah Termin
        </Button>
        {fields.length > 0 && (
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <div className="flex gap-2">
              <dt className="text-muted-foreground">Total termin</dt>
              <dd className="font-semibold tabular-nums">{formatRupiah(termTotal)}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="text-muted-foreground">{difference === 0 ? "Sesuai nilai opportunity" : difference > 0 ? "Kurang" : "Lebih"}</dt>
              {difference !== 0 && <dd className={cn("font-semibold tabular-nums", "text-danger")}>{formatRupiah(Math.abs(difference))}</dd>}
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}
