"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowDown, ArrowUp, Divide, Loader2, Plus, Trash2, Undo2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { Controller, FormProvider, useFieldArray, useForm, useFormContext, useWatch } from "react-hook-form";
import type { z } from "zod";
import { AutocompleteInput } from "@/components/form/autocomplete-input";
import { DateInputField, FormSection, SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { CustomerDialog } from "@/app/(main)/project/project-dialogs";
import { FormAlert } from "@/components/form/form-actions";
import { FormErrorSummary } from "@/components/form/form-error-summary";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { RupiahInput } from "@/components/form/rupiah-input";
import { SelectField } from "@/components/form/select-field";
import { DraftNotice, useFormDraft, useUnsavedChangesGuard } from "@/components/form/unsaved-changes";
import { useActionSubmit } from "@/components/form/use-action-submit";
import { useFeedback } from "@/components/shared/feedback";
import { Button, buttonVariants } from "@/components/ui/button";
import type { SalesPaymentMode } from "@/generated/prisma/enums";
import { formatDate, formatRupiah } from "@/lib/format";
import {
  AMI_COMPANY_NAME,
  formatPercent,
  grossProfitPercent,
  opportunityCogs,
  opportunityTitle,
  opportunityTotal,
  PAYMENT_MODE_UNSET_LABEL,
  paymentSchedule,
  SALES_PAYMENT_MODE_LABEL,
  SALES_PROCESS_LABEL,
  SALES_STAGE_LABEL,
  SALES_STAGE_PROBABILITY,
  SALES_STAGES,
  termCogsSplit,
} from "@/lib/sales";
import type { OpportunityFormOptions } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { salesOpportunitySchema } from "@/lib/validators/sales";
import { ItemTypeFields } from "../item-type-fields";
import { saveOpportunityAction } from "./actions";
import { emptyInstallment, emptyItem } from "./form-defaults";

type Input = z.input<typeof salesOpportunitySchema>;
type Output = z.output<typeof salesOpportunitySchema>;
type ItemInput = Input["items"][number];
const NO_CONTACT = "__none__";
const MAX_ITEMS = 50;
const MAX_INSTALLMENTS = 36;

const stageOptions = SALES_STAGES.map((stage) => ({ value: stage, label: `${SALES_STAGE_LABEL[stage]} · ${SALES_STAGE_PROBABILITY[stage]}%` }));
const toOptions = <T extends string>(labels: Record<T, string>) => (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
const processOptions = toOptions(SALES_PROCESS_LABEL);

/** Nilai item yang sedang diisi (qty × harga jual), 0 bila belum valid. */
const itemTotal = (item: ItemInput | undefined) => (item ? opportunityTotal([item]) : 0);

/**
 * Form opportunity (Tahap 3, revisi 2026-12-02): data utama, item opsional (jenis, vendor, harga jual & beli/COGS) dengan
 * cara bayar per item — bayar penuh (tanggal opsional) atau cicil (tanggal bebas). Bagian Termin Pembayaran merangkum
 * jadwal semua item.
 */
export function OpportunityForm({
  opportunityId,
  defaultValues,
  options,
  draftKey,
  stageLocked = false,
  legacyTermsNote,
}: {
  opportunityId: string | null;
  defaultValues: Input;
  options: OpportunityFormOptions;
  draftKey: string;
  /** Opportunity Win/Lost: stage dikunci sampai dibuka lagi. */
  stageLocked?: boolean;
  /** Ada termin lama (sebelum termin per item) yang akan diganti saat disimpan. */
  legacyTermsNote?: string;
}) {
  const router = useRouter();
  const { notify } = useFeedback();
  const form = useForm<Input, unknown, Output>({ resolver: zodResolver(salesOpportunitySchema), defaultValues });
  const { serverError, pending, submit } = useActionSubmit(form);
  useUnsavedChangesGuard(form.formState.isDirty);
  const draft = useFormDraft(form, draftKey);

  const customerId = useWatch({ control: form.control, name: "customerId" });
  const name = useWatch({ control: form.control, name: "name" });
  const customerName = options.customers.find((c) => c.value === customerId)?.label;
  const contacts = options.contacts.filter((contact) => contact.customerId === customerId);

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
        {legacyTermsNote && <FormAlert message={legacyTermsNote} />}

        <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
          <FormSection title="Informasi Opportunity">
            <TextInputField
              name="name"
              label="Nama opportunity"
              required
              placeholder="mis. Pengadaan Server Data Center 2027"
              className="sm:col-span-2"
              hint={customerName ? `Tampil sebagai "${opportunityTitle(customerName, name?.trim() || "…")}"` : "Tampil sebagai \"Customer - Nama opportunity\""}
            />
            <FormField
              label="Customer"
              htmlFor="customerId"
              required
              error={form.formState.errors.customerId?.message}
              hint={
                <span>
                  Dari master Customer & Project. Belum ada?{" "}
                  <CustomerDialog
                    trigger={
                      <button type="button" className="font-semibold text-brand hover:underline">
                        Tambah perusahaan
                      </button>
                    }
                    onCreated={(id) => {
                      form.setValue("customerId", id, { shouldValidate: true, shouldDirty: true });
                      form.setValue("contactId", "");
                    }}
                  />
                </span>
              }
            >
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
            <SelectInputField name="salesProcess" label="Sales process" required options={processOptions} placeholder="Pilih sales process…" />
            <DateInputField name="expectedCloseDate" label="Perkiraan closing" required />
            <TextInputField name="salesOrderNo" label="Nomor SO" placeholder="Sesuai dengan no SO Ukirama" autoComplete="off" />
            {options.owners && <SelectInputField name="ownerId" label="Sales pemilik" required options={options.owners} />}
            <TextareaField name="notes" label="Catatan" rows={3} className="sm:col-span-2" />
          </FormSection>
        </section>

        <ItemsSection options={options} />
        <ScheduleSection />

        <FormErrorSummary />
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

/** Error field bersarang ("items.0.installments") dari formState. */
function useNestedError(path: string): string | undefined {
  const { formState } = useTypedForm();
  const node = path.split(".").reduce<unknown>((current, key) => (current as Record<string, unknown> | undefined)?.[key], formState.errors) as
    | { message?: string; root?: { message?: string } }
    | undefined;
  return node?.message ?? node?.root?.message;
}

function MoneyField({ name, label, required, hint, placeholder }: { name: string; label: string; required?: boolean; hint?: string; placeholder?: string }) {
  const form = useTypedForm();
  const error = useNestedError(name);
  return (
    <FormField label={label} htmlFor={name} required={required} error={error} hint={hint}>
      <Controller
        control={form.control}
        name={name as `items.${number}.unitPrice`}
        render={({ field }) => (
          <RupiahInput
            id={name}
            value={field.value as number | null}
            onChange={field.onChange}
            onBlur={field.onBlur}
            placeholder={placeholder}
            aria-required={required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={fieldDescriptionId(name)}
          />
        )}
      />
    </FormField>
  );
}

type CatalogItem = OpportunityFormOptions["catalog"][number];

/** Nama barang dengan saran dari Database Item (2026-12-10); nama lain tetap boleh diketik. */
function ItemNameField({ index, catalog, onPick }: { index: number; catalog: CatalogItem[]; onPick: (item: CatalogItem) => void }) {
  const form = useTypedForm();
  const name = `items.${index}.description` as const;
  const error = useNestedError(name);
  if (!catalog.length) return <TextInputField name={name} label="Nama barang / jasa" required placeholder="mis. Lisensi Microsoft 365 E3" />;
  return (
    <FormField label="Nama barang / jasa" htmlFor={name} required error={error} hint="Pilih dari Database Item atau ketik sendiri.">
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => (
          <AutocompleteInput
            id={name}
            value={(field.value as string) ?? ""}
            onChange={field.onChange}
            onPick={(label) => {
              const item = catalog.find((entry) => entry.label === label);
              if (item) onPick(item);
            }}
            onBlur={field.onBlur}
            inputRef={field.ref}
            suggestions={catalog.map((entry) => entry.label)}
            placeholder="mis. Lisensi Microsoft 365 E3"
            emptyText="Tidak ada di Database Item — tetap bisa dipakai"
            aria-required
            aria-invalid={error ? true : undefined}
            aria-describedby={fieldDescriptionId(name)}
          />
        )}
      />
    </FormField>
  );
}

const NO_VENDOR = "__none__";

/** Vendor item dari master Customer & Project (2026-12-04); perusahaan baru dari sini diberi label Vendor. */
function VendorField({ index, options }: { index: number; options: OpportunityFormOptions }) {
  const form = useTypedForm();
  const name = `items.${index}.vendorId` as const;
  const error = useNestedError(name);
  const [category, provider, vendorId] = useWatch({ control: form.control, name: [`items.${index}.category`, `items.${index}.serviceProvider`, name] });
  // Services Internal tanpa vendor & perusahaan sendiri belum ada di master → dibuat otomatis saat disimpan.
  const autoAmi = category === "SERVICE" && provider === "LOCAL_AMI" && !vendorId;
  return (
    <FormField
      label="Distributor / vendor"
      htmlFor={name}
      error={error}
      hint={
        <>
          {autoAmi && <span className="mb-0.5 block">Dikosongkan → otomatis {AMI_COMPANY_NAME} saat disimpan.</span>}
          <CustomerDialog
          defaultRoles={["VENDOR"]}
          trigger={
            <button type="button" className="font-semibold text-brand hover:underline">
              Tambah perusahaan
            </button>
          }
          onCreated={(id) => form.setValue(name, id, { shouldDirty: true })}
          />
        </>
      }
    >
      <Controller
        control={form.control}
        name={name}
        render={({ field }) => (
          <SelectField
            id={name}
            options={[{ value: NO_VENDOR, label: "Tanpa vendor" }, ...options.vendors]}
            value={(field.value as string) || NO_VENDOR}
            onChange={(value) => field.onChange(value === NO_VENDOR || !value ? "" : value)}
            aria-describedby={fieldDescriptionId(name)}
          />
        )}
      />
    </FormField>
  );
}

function ItemsSection({ options }: { options: OpportunityFormOptions }) {
  const form = useTypedForm();
  const { fields, append, remove, move } = useFieldArray({ control: form.control, name: "items" });
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const total = opportunityTotal(items);
  const cogs = opportunityCogs(items);
  const itemsError = useNestedError("items");

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <div className="border-b border-border p-5 sm:px-6">
        <h2 className="text-[21px] font-semibold">Item</h2>
        {itemsError && <p className="mt-1 text-sm font-semibold text-danger">{itemsError}</p>}
      </div>

      {fields.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground sm:px-6">Belum ada item.</p>
      ) : (
        <div className="divide-y divide-border">
          {fields.map((field, index) => (
            <ItemCard
              key={field.id}
              index={index}
              options={options}
              onRemove={() => remove(index)}
              onMoveUp={index > 0 ? () => move(index, index - 1) : undefined}
              onMoveDown={index < fields.length - 1 ? () => move(index, index + 1) : undefined}
            />
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border p-5 sm:px-6">
        <Button type="button" variant="outline" size="sm" disabled={fields.length >= MAX_ITEMS} onClick={() => append(emptyItem())}>
          <Plus aria-hidden /> Tambah Item
        </Button>
        <dl className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">Nilai opportunity</dt>
            <dd className="font-bold tabular-nums">{formatRupiah(total)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">COGS</dt>
            <dd className="font-semibold tabular-nums">{formatRupiah(cogs)}</dd>
          </div>
          <div className="flex items-center gap-2">
            <dt className="text-muted-foreground">Gross profit</dt>
            <dd className={cn("font-semibold tabular-nums", total - cogs < 0 && "text-danger")}>
              {formatRupiah(total - cogs)} ({formatPercent(grossProfitPercent(total - cogs, total))})
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

/** Pilihan cara bayar; `required` (dialog Win) = tanpa pilihan "Belum diatur". */
function PaymentModeToggle({ index, required }: { index: number; required: boolean }) {
  const form = useTypedForm();
  const modes = Object.keys(SALES_PAYMENT_MODE_LABEL) as SalesPaymentMode[];
  return (
    <Controller
      control={form.control}
      name={`items.${index}.paymentMode`}
      render={({ field }) => (
        <div id={field.name} tabIndex={-1} role="radiogroup" aria-label={`Cara bayar item ${index + 1}`} className="inline-flex w-fit flex-wrap rounded-lg bg-muted p-1">
          {(required ? modes : (["", ...modes] as const)).map((mode) => (
            <button
              key={mode || "unset"}
              type="button"
              role="radio"
              aria-checked={(field.value || "") === mode}
              onClick={() => {
                field.onChange(mode);
                // Pindah ke cicil tanpa termin → siapkan dua termin kosong.
                if (mode === "INSTALLMENT" && !(form.getValues(`items.${index}.installments`) ?? []).length) {
                  form.setValue(`items.${index}.installments`, [emptyInstallment(), emptyInstallment()]);
                }
                form.clearErrors([`items.${index}.paymentMode`, `items.${index}.fullDueDate`, `items.${index}.installments`]);
              }}
              className={cn("rounded-md px-4 py-1.5 text-sm font-medium", (field.value || "") === mode ? "bg-background shadow-sm" : "text-muted-foreground")}
            >
              {mode ? SALES_PAYMENT_MODE_LABEL[mode] : PAYMENT_MODE_UNSET_LABEL}
            </button>
          ))}
        </div>
      )}
    />
  );
}

/**
 * Cara bayar satu item: penuh (tanggal) atau cicil (termin). Dipakai form opportunity (opsional) dan dialog Win (`required`,
 * 2026-12-10: wajib lengkap). Form induknya harus punya `items.<index>` dengan paymentMode, fullDueDate & installments.
 */
export function ItemPaymentFields({ index, total, cogs, required = false }: { index: number; total: number; cogs: number; required?: boolean }) {
  const form = useTypedForm();
  const base = `items.${index}` as const;
  const mode = useWatch({ control: form.control, name: `${base}.paymentMode` });
  const error = useNestedError(`${base}.paymentMode`);
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-panel/60 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold">
          Pembayaran
          {required && <span className="text-red-ink"> *</span>}
        </span>
        <PaymentModeToggle index={index} required={required} />
      </div>
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
      {mode === "INSTALLMENT" ? (
        <Installments index={index} total={total} cogs={cogs} required={required} />
      ) : mode === "FULL" ? (
        <DateInputField
          name={`${base}.fullDueDate`}
          label="Tanggal bayar"
          required={required}
          hint={required ? undefined : "Opsional; wajib diisi sebelum Win."}
          className="max-w-56"
        />
      ) : (
        !required && <p className="text-sm text-muted-foreground">Cara bayar boleh diatur nanti, wajib diisi sebelum Win.</p>
      )}
    </div>
  );
}

function ItemCard({
  index,
  options,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  index: number;
  options: OpportunityFormOptions;
  onRemove: () => void;
  /** Geser susunan item (2026-12-04); undefined = sudah paling atas / bawah. */
  onMoveUp?: () => void;
  onMoveDown?: () => void;
}) {
  const form = useTypedForm();
  const base = `items.${index}` as const;
  const item = useWatch({ control: form.control, name: base });
  const total = itemTotal(item);
  const cogs = item ? opportunityCogs([item]) : 0;

  // Services Internal → vendor otomatis perusahaan sendiri (2026-12-04); pindah dari Internal → vendor AMI dikosongkan.
  // Hanya saat pilihan diubah user (bukan saat form dibuka), jadi vendor yang sudah tersimpan tidak tertimpa.
  const provider = item?.category === "SERVICE" ? ((item?.serviceProvider as string) ?? "") : "";
  const previousProvider = useRef(provider);
  useEffect(() => {
    if (previousProvider.current === provider) return;
    const vendorName = `items.${index}.vendorId` as const;
    if (provider === "LOCAL_AMI") form.setValue(vendorName, options.amiVendorId ?? "", { shouldDirty: true });
    else if (previousProvider.current === "LOCAL_AMI" && options.amiVendorId && form.getValues(vendorName) === options.amiVendorId) {
      form.setValue(vendorName, "", { shouldDirty: true });
    }
    previousProvider.current = provider;
  }, [provider, index, form, options.amiVendorId]);

  /** Dipilih dari Database Item → SKU, jenis & vendor ikut terisi (tetap bisa diubah). */
  const fillFromCatalog = (picked: CatalogItem) => {
    const set = (field: "description" | "sku" | "category" | "licenseTerm" | "serviceProvider" | "hardwareType" | "vendorId", value: string) =>
      form.setValue(`${base}.${field}`, value, { shouldDirty: true, shouldValidate: form.formState.isSubmitted });
    // Vendor diisi di sini, jadi efek "Internal → vendor AMI" di atas tidak perlu jalan lagi.
    previousProvider.current = picked.category === "SERVICE" ? (picked.serviceProvider ?? "") : "";
    set("description", picked.name);
    set("sku", picked.sku ?? "");
    set("category", picked.category);
    set("licenseTerm", picked.licenseTerm ?? "");
    set("serviceProvider", picked.serviceProvider ?? "");
    set("hardwareType", picked.hardwareType ?? "");
    set("vendorId", picked.vendorId ?? (picked.serviceProvider === "LOCAL_AMI" ? (options.amiVendorId ?? "") : ""));
  };

  return (
    <section aria-label={`Item ${index + 1}`}>
      <div className="flex items-center justify-between gap-3 px-5 pt-4 sm:px-6">
        <h3 className="text-sm font-semibold tracking-wider text-muted-foreground uppercase">Item {index + 1}</h3>
        <div className="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Geser item ${index + 1} ke atas`} title="Geser ke atas" disabled={!onMoveUp} onClick={onMoveUp}>
            <ArrowUp />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Geser item ${index + 1} ke bawah`} title="Geser ke bawah" disabled={!onMoveDown} onClick={onMoveDown}>
            <ArrowDown />
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            <Trash2 aria-hidden /> Hapus item
          </Button>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-5 pt-3 pb-5 sm:px-6">
        <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <ItemNameField index={index} catalog={options.catalog} onPick={fillFromCatalog} />
          <TextInputField name={`${base}.sku`} label="SKU" placeholder="Opsional" autoComplete="off" />
        </div>
        <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
          <ItemTypeFields prefix={`${base}.`} hardwareTypes={options.hardwareTypes} />
          <VendorField index={index} options={options} />
        </div>
        <div className="grid gap-4 sm:grid-cols-[6rem_minmax(0,1fr)_minmax(0,1fr)]">
          <TextInputField name={`${base}.quantity`} label="Qty" required inputMode="numeric" />
          <MoneyField name={`${base}.unitPrice`} label="Harga jual / unit" required />
          <MoneyField name={`${base}.unitCost`} label="Harga beli / unit (COGS)" hint="Dari vendor; opsional" />
        </div>
        <p className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
          <span>
            Total <span className="font-semibold text-foreground tabular-nums">{formatRupiah(total)}</span>
          </span>
          <span>
            COGS <span className="font-semibold text-foreground tabular-nums">{formatRupiah(cogs)}</span>
          </span>
          <span>
            GP{" "}
            <span className={cn("font-semibold tabular-nums", total - cogs < 0 ? "text-danger" : "text-foreground")}>
              {formatRupiah(total - cogs)} ({formatPercent(grossProfitPercent(total - cogs, total))})
            </span>
          </span>
        </p>

        <ItemPaymentFields index={index} total={total} cogs={cogs} />
      </div>
    </section>
  );
}

/**
 * Termin cicilan satu item: tanggal (opsional, wajib di dialog Win = `required`) + nominal + COGS (opsional, 2026-12-04) + keterangan; bila ada termin, totalnya
 * wajib = nilai item. COGS termin kosong = dibagi otomatis sebanding nominal (`termCogsSplit`).
 */
function Installments({ index, total, cogs, required }: { index: number; total: number; cogs: number; required: boolean }) {
  const form = useTypedForm();
  const name = `items.${index}.installments` as const;
  const { fields, append, remove, replace } = useFieldArray({ control: form.control, name });
  const rows = useWatch({ control: form.control, name }) ?? [];
  const sum = rows.reduce((acc, row) => acc + (Number(row?.amount) || 0), 0);
  const difference = total - sum;
  const error = useNestedError(name);
  const showCogs = cogs > 0 || rows.some((row) => row?.cogs !== null && row?.cogs !== undefined && row?.cogs !== "");
  const cogsSplit = termCogsSplit(cogs, rows.map((row) => ({ amount: row?.amount, cogs: row?.cogs })));
  const cogsSum = cogsSplit.reduce((acc, value) => acc + value, 0);
  const customCogs = rows.some((row) => row?.cogs !== null && row?.cogs !== undefined && row?.cogs !== "");

  /** Vendor minta bayar penuh di muka → seluruh COGS di termin 1, termin lain 0. */
  const cogsUpfront = () => rows.forEach((_, i) => form.setValue(`${name}.${i}.cogs`, i === 0 ? cogs : 0, { shouldDirty: true }));
  const cogsAuto = () => rows.forEach((_, i) => form.setValue(`${name}.${i}.cogs`, null, { shouldDirty: true }));

  /** Bagi nilai item rata ke termin yang ada (sisa pembulatan di termin terakhir); tanggal & keterangan tetap. */
  const splitEvenly = () => {
    const count = Math.max(rows.length, 1);
    const part = Math.floor(total / count);
    replace(
      Array.from({ length: count }, (_, i) => ({
        dueDate: (rows[i]?.dueDate as string) ?? "",
        cogs: (rows[i]?.cogs as number | null | undefined) ?? null,
        note: (rows[i]?.note as string) ?? "",
        amount: (i === count - 1 ? total - part * (count - 1) : part) as unknown as number,
      })),
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {error && <p className="text-sm font-semibold text-danger">{error}</p>}
      {fields.map((field, termIndex) => (
        <div
          key={field.id}
          className={cn(
            "grid gap-3 sm:items-start",
            // Dialog Win lebih sempit dari halaman form → selalu dua kolom.
            required
              ? "border-b border-border pb-3 sm:grid-cols-2"
              : showCogs
                ? "sm:grid-cols-2 xl:grid-cols-[minmax(0,10.5rem)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto]"
                : "sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_minmax(0,1.4fr)_auto]",
          )}
        >
          <DateInputField name={`${name}.${termIndex}.dueDate`} label={`Termin ${termIndex + 1}`} required={required} hint={required ? undefined : "Tanggal opsional"} />
          <MoneyField name={`${name}.${termIndex}.amount`} label="Nominal" required />
          {showCogs && (
            <MoneyField
              name={`${name}.${termIndex}.cogs`}
              label="COGS termin"
              placeholder={`Otomatis ${formatRupiah(cogsSplit[termIndex] ?? 0)}`}
              hint={rows[termIndex]?.cogs === null || rows[termIndex]?.cogs === undefined || rows[termIndex]?.cogs === "" ? "Kosong = dibagi otomatis" : undefined}
            />
          )}
          <TextInputField name={`${name}.${termIndex}.note`} label="Keterangan" placeholder="mis. DP 30% / setelah instalasi" />
          <div className="flex items-end sm:h-full sm:pt-7">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Hapus termin ${termIndex + 1}`} disabled={fields.length === 1} onClick={() => remove(termIndex)}>
              <Trash2 />
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={fields.length >= MAX_INSTALLMENTS} onClick={() => append(emptyInstallment())}>
            <Plus aria-hidden /> Tambah Termin
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={total <= 0} onClick={splitEvenly}>
            <Divide aria-hidden /> Bagi rata
          </Button>
          {cogs > 0 && (
            <Button type="button" variant="outline" size="sm" onClick={cogsUpfront} title="Vendor minta bayar penuh di muka">
              <Wallet aria-hidden /> COGS penuh di termin 1
            </Button>
          )}
          {customCogs && (
            <Button type="button" variant="ghost" size="sm" onClick={cogsAuto}>
              <Undo2 aria-hidden /> COGS otomatis
            </Button>
          )}
        </div>
        <p className="text-sm">
          <span className="text-muted-foreground">Total cicilan </span>
          <span className="font-semibold tabular-nums">{formatRupiah(sum)}</span>
          {difference === 0 ? (
            <span className="ml-2 text-muted-foreground">sesuai nilai item</span>
          ) : (
            <span className="ml-2 font-semibold text-danger tabular-nums">
              {difference > 0 ? "kurang" : "lebih"} {formatRupiah(Math.abs(difference))}
            </span>
          )}
          {showCogs && (
            <span className="block text-right">
              <span className="text-muted-foreground">Total COGS termin </span>
              <span className="font-semibold tabular-nums">{formatRupiah(cogsSum)}</span>
              {cogsSum === cogs ? (
                <span className="ml-2 text-muted-foreground">sesuai COGS item</span>
              ) : (
                <span className="ml-2 font-semibold text-danger tabular-nums">
                  {cogsSum < cogs ? "kurang" : "lebih"} {formatRupiah(Math.abs(cogs - cogsSum))}
                </span>
              )}
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

/** Rangkuman jadwal pembayaran semua item (urut tanggal), langsung mengikuti isian item. */
function ScheduleSection() {
  const form = useTypedForm();
  const items = useWatch({ control: form.control, name: "items" }) ?? [];
  const { entries, unscheduled } = paymentSchedule(
    items.map((item) => ({
      description: item?.description ?? "",
      quantity: item?.quantity,
      unitPrice: item?.unitPrice,
      paymentMode: (item?.paymentMode || null) as SalesPaymentMode | null,
      fullDueDate: (item?.fullDueDate as string) || null,
      installments: ((item?.installments ?? []) as { dueDate: unknown; amount: unknown; note?: unknown }[]).map((term) => ({
        dueDate: (term.dueDate as string) || null,
        amount: term.amount,
        note: (term.note as string) || null,
      })),
    })),
  );
  const scheduled = entries.reduce((sum, entry) => sum + entry.amount, 0);

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <div className="border-b border-border p-5 sm:px-6">
        <h2 className="text-[21px] font-semibold">Termin Pembayaran</h2>
        <p className="text-sm text-muted-foreground">Diatur per item, wajib lengkap sebelum Win. Daftar ini otomatis mengikuti isian item.</p>
      </div>
      {entries.length === 0 ? (
        <p className="p-5 text-sm text-muted-foreground sm:px-6">Belum ada termin.</p>
      ) : (
        <ul className="divide-y divide-border">
          {entries.map((entry, index) => (
            <li key={`${entry.dueDate}-${entry.itemLabel}-${index}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 sm:px-6">
              <span className="w-32 font-medium tabular-nums">{entry.dueDate ? formatDate(`${entry.dueDate}T00:00:00Z`, "short") : "Tanpa tanggal"}</span>
              <span className="min-w-0 flex-1">
                {entry.itemLabel}
                <span className="text-sm text-muted-foreground">
                  {" "}
                  · {SALES_PAYMENT_MODE_LABEL[entry.mode]}
                  {entry.note ? ` · ${entry.note}` : ""}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{formatRupiah(entry.amount)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap justify-end gap-x-6 gap-y-1 border-t border-border p-5 text-sm sm:px-6">
        <span>
          <span className="text-muted-foreground">Terjadwal </span>
          <span className="font-semibold tabular-nums">{formatRupiah(scheduled)}</span>
        </span>
        {unscheduled > 0 && (
          <span>
            <span className="text-muted-foreground">Belum dijadwalkan </span>
            <span className="font-semibold tabular-nums">{formatRupiah(unscheduled)}</span>
          </span>
        )}
      </div>
    </section>
  );
}
