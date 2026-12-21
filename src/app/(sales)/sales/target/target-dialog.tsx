"use client";

import { Pencil } from "lucide-react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { FormDialog } from "@/components/form/form-dialog";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { RupiahInput } from "@/components/form/rupiah-input";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { quarterLabel } from "@/lib/sales";
import type { YearTargets } from "@/lib/services/sales-report";
import { salesTargetSchema } from "@/lib/validators/sales";
import { saveTargetsAction } from "./actions";

function MoneyField({ name, label }: { name: string; label: string }) {
  const { control, formState } = useFormContext();
  const error = name.split(".").reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], formState.errors) as { message?: string } | undefined;
  return (
    <FormField label={label} htmlFor={name} error={error?.message}>
      <Controller
        control={control}
        name={name}
        render={({ field }) => (
          <RupiahInput
            id={name}
            value={field.value as number | null}
            onChange={field.onChange}
            onBlur={field.onBlur}
            aria-invalid={error ? true : undefined}
            aria-describedby={fieldDescriptionId(name)}
          />
        )}
      />
    </FormField>
  );
}

function QuarterlySum({ yearlyName, quartersName }: { yearlyName: string; quartersName: string }) {
  const { control } = useFormContext();
  const quarters = (useWatch({ control, name: quartersName }) as (number | null)[] | undefined) ?? [];
  const yearly = useWatch({ control, name: yearlyName }) as number | null;
  const sum = quarters.reduce<number>((total, value) => total + (Number(value) || 0), 0);
  if (!sum) return <p className="text-sm text-muted-foreground">Kuartal kosong = target tahunan ÷ 4.</p>;
  return (
    <p className="text-sm text-muted-foreground">
      Total kuartal <span className="font-semibold text-foreground tabular-nums">{formatRupiah(sum)}</span>
      {yearly ? (Number(yearly) === sum ? " (sama dengan tahunan)" : ` (beda dengan tahunan ${formatRupiah(Number(yearly))})`) : " (jadi target tahunan)"}
    </p>
  );
}

/** Isian target satu jenis (Revenue / Gross Profit): tahunan + 4 kuartal. */
function TargetFields({ title, yearlyName, quartersName, year }: { title: string; yearlyName: string; quartersName: string; year: number }) {
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-3 text-base font-semibold">{title}</legend>
      <MoneyField name={yearlyName} label={`${title} tahunan`} />
      <div className="grid gap-3 sm:grid-cols-2">
        {[1, 2, 3, 4].map((quarter) => (
          <MoneyField key={quarter} name={`${quartersName}.${quarter - 1}`} label={`${quarterLabel(quarter)} ${year}`} />
        ))}
      </div>
      <QuarterlySum yearlyName={yearlyName} quartersName={quartersName} />
    </fieldset>
  );
}

/** Atur target revenue & GP (2026-12-21) setahun satu sales: tahunan dan/atau per kuartal; kosong = tidak ada target periode itu. */
export function TargetDialog({ userId, name, year, targets, gpTargets }: { userId: string; name: string; year: number; targets: YearTargets; gpTargets: YearTargets }) {
  return (
    <FormDialog
      wide
      trigger={
        <Button variant="outline" size="sm">
          <Pencil aria-hidden /> Atur
        </Button>
      }
      title={`Target ${name} · ${year}`}
      description="Isi tahunan, per kuartal, atau keduanya."
      schema={salesTargetSchema}
      defaults={{ yearly: targets.yearly, quarters: targets.quarters, gpYearly: gpTargets.yearly, gpQuarters: gpTargets.quarters }}
      submitLabel="Simpan Target"
      successMessage="Target tersimpan"
      action={(values) => saveTargetsAction(userId, year, values)}
    >
      <TargetFields title="Target Revenue" yearlyName="yearly" quartersName="quarters" year={year} />
      <TargetFields title="Target GP" yearlyName="gpYearly" quartersName="gpQuarters" year={year} />
    </FormDialog>
  );
}
