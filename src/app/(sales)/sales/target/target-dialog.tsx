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

function QuarterlySum() {
  const { control } = useFormContext();
  const quarters = (useWatch({ control, name: "quarters" }) as (number | null)[] | undefined) ?? [];
  const yearly = useWatch({ control, name: "yearly" }) as number | null;
  const sum = quarters.reduce<number>((total, value) => total + (Number(value) || 0), 0);
  if (!sum) return <p className="text-sm text-muted-foreground">Kuartal yang dikosongkan memakai target tahunan ÷ 4.</p>;
  return (
    <p className="text-sm text-muted-foreground">
      Total target kuartal <span className="font-semibold text-foreground tabular-nums">{formatRupiah(sum)}</span>
      {yearly ? (Number(yearly) === sum ? " — sama dengan target tahunan." : ` — target tahunan ${formatRupiah(Number(yearly))} tetap dipakai untuk laporan setahun.`) : " — dipakai sebagai target tahunan."}
    </p>
  );
}

/** Atur target setahun satu sales: tahunan dan/atau per kuartal; kosong = tidak ada target periode itu. */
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
      description="Isi target tahunan, per kuartal, atau keduanya. Pencapaian dihitung dari revenue (tagihan yang sudah di-invoice)."
      schema={salesTargetSchema}
      defaults={{ yearly: targets.yearly as unknown as number, quarters: targets.quarters as unknown as number[] }}
      submitLabel="Simpan Target"
      successMessage="Target tersimpan"
      action={(values) => saveTargetsAction(userId, year, values)}
    >
      <MoneyField name="yearly" label="Target tahunan" />
      <div className="grid gap-3 sm:grid-cols-2">
        {[1, 2, 3, 4].map((quarter) => (
          <MoneyField key={quarter} name={`quarters.${quarter - 1}`} label={`${quarterLabel(quarter)} ${year}`} />
        ))}
      </div>
      <QuarterlySum />
    </FormDialog>
  );
}
