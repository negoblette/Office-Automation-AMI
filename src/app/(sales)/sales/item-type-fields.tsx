"use client";

import { Controller, useFormContext, useWatch } from "react-hook-form";
import { AutocompleteInput } from "@/components/form/autocomplete-input";
import { SelectInputField } from "@/components/form/fields";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { SearchSelectField } from "@/components/form/search-select-field";
import { SelectField, type SelectOption } from "@/components/form/select-field";
import type { SalesItemCategory } from "@/generated/prisma/enums";
import { AMI_COMPANY_NAME, itemGroup, PRINCIPAL_WARRANTY_LABEL, SALES_ITEM_GROUP_LABEL, SALES_LICENSE_TERM_LABEL, SALES_SERVICE_PROVIDER_LABEL, type SalesItemGroup } from "@/lib/sales";

const NO_VENDOR = "__none__";

/** Pesan error field bersarang ("items.0.brand"). */
function useFieldError(name: string): string | undefined {
  const { formState } = useFormContext();
  return (name.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], formState.errors) as { message?: string } | undefined)?.message;
}

/** Brand / merek (2026-12-21): bebas diketik, dengan saran dari brand yang pernah dipakai supaya penulisannya seragam di Laporan. */
export function BrandField({ name, brands }: { name: string; brands: readonly string[] }) {
  const { control } = useFormContext();
  const error = useFieldError(name);
  return (
    <FormField label="Brand" htmlFor={name} error={error}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <AutocompleteInput
            id={name}
            value={(field.value as string) ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            suggestions={brands}
            placeholder="mis. Cisco"
            emptyText="Brand baru"
            aria-invalid={error ? true : undefined}
            aria-describedby={fieldDescriptionId(name)}
          />
        )}
      />
    </FormField>
  );
}

/**
 * Distributor / vendor item, bisa dicari. Services Internal → selalu PT Artha Mitra Interdata dan terkunci (2026-12-21); server
 * juga memaksakannya, jadi isian vendor di form tidak dipakai.
 */
export function ItemVendorField({ prefix, vendors, hint }: { prefix: string; vendors: SelectOption[]; hint?: React.ReactNode }) {
  const { control } = useFormContext();
  const name = `${prefix}vendorId`;
  const error = useFieldError(name);
  const [category, provider] = useWatch({ control, name: [`${prefix}category`, `${prefix}serviceProvider`] }) as [SalesItemCategory | undefined, string | null];
  const internal = category === "SERVICE" && provider === "LOCAL_AMI";
  return (
    <FormField label="Distributor / vendor" htmlFor={name} error={error} hint={internal ? undefined : hint}>
      {internal ? (
        <SelectField id={name} options={[{ value: "AMI", label: AMI_COMPANY_NAME }]} value="AMI" onChange={() => {}} disabled />
      ) : (
        <Controller
          control={control}
          name={name}
          render={({ field }) => (
            <SearchSelectField
              id={name}
              options={[{ value: NO_VENDOR, label: "Tanpa vendor" }, ...vendors]}
              value={(field.value as string) || NO_VENDOR}
              onChange={(value) => field.onChange(value === NO_VENDOR || !value ? "" : value)}
              placeholder="Cari vendor…"
              aria-invalid={error ? true : undefined}
              aria-describedby={fieldDescriptionId(name)}
            />
          )}
        />
      )}
    </FormField>
  );
}

const GROUP_OPTIONS = (["HARDWARE", "NON_HARDWARE", "SERVICE"] as const).map((value) => ({ value, label: SALES_ITEM_GROUP_LABEL[value] }));
const OTHER_OPTION = { value: "OTHER", label: SALES_ITEM_GROUP_LABEL.OTHER };
const NON_HARDWARE_OPTIONS = [
  { value: "LIFETIME", label: SALES_LICENSE_TERM_LABEL.LIFETIME },
  { value: "YEARLY", label: SALES_LICENSE_TERM_LABEL.YEARLY },
  { value: "WARRANTY", label: PRINCIPAL_WARRANTY_LABEL },
];
const SERVICE_OPTIONS = [
  { value: "EXTERNAL_AMI", label: SALES_SERVICE_PROVIDER_LABEL.EXTERNAL_AMI },
  { value: "LOCAL_AMI", label: SALES_SERVICE_PROVIDER_LABEL.LOCAL_AMI },
];

/**
 * Jenis item + rinciannya (2026-12-10): Hardware (jenis hardware bebas) / Non Hardware (Perpetual, Subscription, Principal
 * Warranty) / Services (External, Internal). Dipakai form opportunity (`prefix` "items.0.") & Database Item (`prefix` "").
 * "Lainnya" hanya muncul untuk item lama yang memang berjenis itu.
 */
export function ItemTypeFields({ prefix, hardwareTypes }: { prefix: string; hardwareTypes: readonly string[] }) {
  const { control, formState, setValue } = useFormContext();
  const [categoryName, licenseName, providerName, hardwareName] = ["category", "licenseTerm", "serviceProvider", "hardwareType"].map((field) => `${prefix}${field}`);
  const [category, licenseTerm] = useWatch({ control, name: [categoryName, licenseName] }) as [SalesItemCategory | undefined, string | null];
  const errorOf = (name: string) =>
    (name.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], formState.errors) as { message?: string } | undefined)?.message;
  const set = (name: string, value: string) => setValue(name, value, { shouldDirty: true, shouldValidate: formState.isSubmitted });
  const group = category ? itemGroup(category) : null;

  return (
    <>
      <FormField label="Jenis" htmlFor={categoryName} required error={errorOf(categoryName)}>
        <SelectField
          id={categoryName}
          options={group === "OTHER" ? [...GROUP_OPTIONS, OTHER_OPTION] : GROUP_OPTIONS}
          value={group}
          placeholder="Pilih jenis…"
          aria-invalid={errorOf(categoryName) ? true : undefined}
          aria-describedby={fieldDescriptionId(categoryName)}
          onChange={(value) => {
            if (!value || value === group) return;
            set(licenseName, "");
            set(categoryName, (value as SalesItemGroup) === "NON_HARDWARE" ? "LICENSE" : value);
          }}
        />
      </FormField>
      {group === "NON_HARDWARE" && (
        <FormField label="Non Hardware" htmlFor={licenseName} required error={errorOf(licenseName)}>
          <SelectField
            id={licenseName}
            options={NON_HARDWARE_OPTIONS}
            value={category === "WARRANTY" ? "WARRANTY" : licenseTerm || null}
            placeholder="Pilih jenis Non Hardware…"
            aria-invalid={errorOf(licenseName) ? true : undefined}
            aria-describedby={fieldDescriptionId(licenseName)}
            onChange={(value) => {
              set(categoryName, value === "WARRANTY" ? "WARRANTY" : "LICENSE");
              set(licenseName, value === "WARRANTY" ? "" : (value ?? ""));
            }}
          />
        </FormField>
      )}
      {group === "SERVICE" && <SelectInputField name={providerName} label="Services" required options={SERVICE_OPTIONS} placeholder="External / Internal" />}
      {group === "HARDWARE" && (
        <FormField label="Jenis hardware" htmlFor={hardwareName} error={errorOf(hardwareName)}>
          <Controller
            control={control}
            name={hardwareName}
            render={({ field }) => (
              <AutocompleteInput
                id={hardwareName}
                value={(field.value as string) ?? ""}
                onChange={field.onChange}
                onBlur={field.onBlur}
                inputRef={field.ref}
                suggestions={hardwareTypes}
                placeholder="mis. Server"
                emptyText="Belum pernah dipakai — tetap bisa disimpan"
                aria-invalid={errorOf(hardwareName) ? true : undefined}
                aria-describedby={fieldDescriptionId(hardwareName)}
              />
            )}
          />
        </FormField>
      )}
    </>
  );
}
