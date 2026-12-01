"use client";

import { Pencil } from "lucide-react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { FormDialog } from "@/components/form/form-dialog";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { RupiahInput } from "@/components/form/rupiah-input";
import { Button } from "@/components/ui/button";
import { formatRupiah } from "@/lib/format";
import { MONTH_SHORT } from "@/lib/sales";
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

function MonthlySum() {
  const { control } = useFormContext();
  const monthsValue = (useWatch({ control, name: "months" }) as (number | null)[] | undefined) ?? [];
  const yearly = useWatch({ control, name: "yearly" }) as number | null;
  const sum = monthsValue.reduce<number>((total, value) => total + (Number(value) || 0), 0);
  if (!sum) return <p className="text-sm text-muted-foreground">Bulan yang dikosongkan memakai target tahunan ÷ 12.</p>;
  return (
    <p className="text-sm text-muted-foreground">
      Total target bulanan <span className="font-semibold text-foreground tabular-nums">{formatRupiah(sum)}</span>
      {yearly ? (Number(yearly) === sum ? " — sama dengan target tahunan." : ` — target tahunan ${formatRupiah(Number(yearly))} tetap dipakai untuk laporan setahun.`) : " — dipakai sebagai target tahunan."}
    </p>
  );
}

/** Atur target setahun satu sales: tahunan dan/atau per bulan; kosong = tidak ada target periode itu. */
export function TargetDialog({ userId, name, year, targets }: { userId: string; name: string; year: number; targets: YearTargets }) {
  return (
    <FormDialog
      wide
      trigger={
        <Button variant="outline" size="sm">
          <Pencil aria-hidden /> Atur
        </Button>
      }
      title={`Target ${name} · ${year}`}
      description="Isi target tahunan, per bulan, atau keduanya. Pencapaian dihitung dari nilai opportunity Win menurut tanggal closing."
      schema={salesTargetSchema}
      defaults={{ yearly: targets.yearly as unknown as number, months: targets.months as unknown as number[] }}
      submitLabel="Simpan Target"
      successMessage="Target tersimpan"
      action={(values) => saveTargetsAction(userId, year, values)}
    >
      <MoneyField name="yearly" label="Target tahunan" />
      <div className="grid gap-3 sm:grid-cols-3">
        {MONTH_SHORT.map((label, index) => (
          <MoneyField key={label} name={`months.${index}`} label={`${label} ${year}`} />
        ))}
      </div>
      <MonthlySum />
    </FormDialog>
  );
}
