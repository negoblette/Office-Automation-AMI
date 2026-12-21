"use client";

// Penyelesaian sebagian peminjaman yang Perlu Tindak Lanjut (2026-12-08, Operational): isi hasil tindak lanjut per unit,
// selesaikan unit yang sudah kembali (verifikasi pengembalian sebagian), dan jadwalkan pengambilan sisa unit. Setiap
// dialog memakai daftar centang + "Pilih semua"; unit yang tidak memenuhi syarat tampil redup dengan alasannya. Semua
// syarat dicek ulang di server (services/demo-loan-release.ts).
import { ClipboardPen, PackageCheck, Truck } from "lucide-react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { DateInputField, SelectInputField, TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { fieldDescriptionId } from "@/components/form/form-field";
import type { SelectOption } from "@/components/form/select-field";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import { addDaysIso, MAX_PICKUP_AHEAD_DAYS } from "@/lib/demo-loan";
import { toJakartaIsoDate } from "@/lib/format";
import { snLabel } from "@/lib/inventory";
import { cn } from "@/lib/utils";
import { loanReleaseSchema, remainingPickupSchema, unitFollowUpSchema } from "@/lib/validators/demo-loan";
import { resolveLoanUnitsAction, scheduleRemainingPickupAction, submitLoanReleaseAction } from "./actions";
import { FollowUpResultField } from "./loan-actions";

/** Satu baris pilihan unit. */
export type UnitChoice = {
  itemId: string;
  deviceName: string;
  serialNo: string | null;
  /** Keadaan unit, mis. "Tidak lengkap: masih di customer" / "Baik". */
  status: string;
  /** Alasan tidak bisa dicentang; null = bisa. */
  blocked: string | null;
};

/** Daftar centang unit (`itemIds`) + tombol pilih semua untuk unit yang bisa dipilih. */
function UnitChecklist({ units, legend, selectAllLabel }: { units: UnitChoice[]; legend: string; selectAllLabel: string }) {
  const { control } = useFormContext<{ itemIds: string[] }>();
  const available = units.filter((unit) => !unit.blocked);
  return (
    <Controller
      control={control}
      name="itemIds"
      render={({ field, fieldState }) => {
        const selected: string[] = Array.isArray(field.value) ? field.value : [];
        const toggle = (id: string, checked: boolean) => field.onChange(checked ? [...selected, id] : selected.filter((value) => value !== id));
        const allSelected = available.length > 0 && available.every((unit) => selected.includes(unit.itemId));
        return (
          <fieldset className="flex flex-col gap-2" aria-describedby={fieldState.error ? fieldDescriptionId("itemIds") : undefined}>
            <legend className="mb-1 text-[13px] font-bold text-ink-2">
              {legend} ({selected.length} dari {available.length} dipilih){" "}
              <span className="text-red-ink" aria-hidden>
                *
              </span>
            </legend>
            {available.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="self-start"
                onClick={() => field.onChange(allSelected ? [] : available.map((unit) => unit.itemId))}
              >
                {allSelected ? "Batalkan semua" : selectAllLabel}
              </Button>
            )}
            <ul className="flex flex-col divide-y divide-border rounded-[14px] shadow-[inset_0_0_0_1px_var(--edge)]">
              {units.map((unit) => (
                <li key={unit.itemId}>
                  <label
                    className={cn(
                      "flex min-h-11 items-start gap-3 px-4 py-3",
                      unit.blocked ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-muted/40",
                    )}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 size-4 accent-brand"
                      checked={selected.includes(unit.itemId)}
                      disabled={Boolean(unit.blocked)}
                      onChange={(event) => toggle(unit.itemId, event.target.checked)}
                      onBlur={field.onBlur}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold wrap-anywhere text-ink">{unit.deviceName}</span>
                      <span className="block font-mono text-xs text-ink-3">{snLabel(unit.serialNo)}</span>
                      <span className="mt-0.5 block text-xs wrap-anywhere text-ink-2">{unit.status}</span>
                      {unit.blocked && <span className="mt-0.5 block text-xs font-semibold text-amber-deep">{unit.blocked}</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {fieldState.error && (
              <p id={fieldDescriptionId("itemIds")} className="text-[12.5px] font-semibold text-red-ink">
                {fieldState.error.message}
              </p>
            )}
          </fieldset>
        );
      }}
    />
  );
}

/**
 * Isi hasil tindak lanjut per unit (diperketat 2026-12-18): setiap unit rusak / tidak lengkap punya pilihan hasil & catatannya
 * sendiri, bawaannya "Tidak diubah" — jadi unit dengan hasil berbeda tidak tertukar dan hasil unit lain tidak tertimpa.
 * Peminjaman tetap Perlu Tindak Lanjut; unitnya lalu bisa diselesaikan.
 */
export function UnitFollowUpDialog({ loanId, units }: { loanId: string; units: UnitChoice[] }) {
  const available = units.filter((unit) => !unit.blocked);
  const blocked = units.filter((unit) => unit.blocked);
  return (
    <FormDialog
      wide
      trigger={
        <Button size="lg" variant="outline">
          <ClipboardPen aria-hidden /> Isi Hasil Tindak Lanjut
        </Button>
      }
      title="Isi hasil tindak lanjut per unit"
      description="Unit yang dibiarkan Tidak diubah tidak ikut disimpan."
      schema={unitFollowUpSchema}
      defaults={{ units: available.map((unit) => ({ itemId: unit.itemId, result: "" as const, note: "" })) }}
      submitLabel="Simpan Hasil"
      successMessage="Hasil tindak lanjut tersimpan"
      action={(values) => resolveLoanUnitsAction(loanId, values)}
    >
      <UnitsError />
      <ol className="flex flex-col gap-3" aria-label="Unit rusak / tidak lengkap">
        {available.map((unit, index) => (
          <UnitResultField key={unit.itemId} index={index} unit={unit} />
        ))}
      </ol>
      {blocked.length > 0 && (
        <ul className="flex flex-col gap-2 text-sm" aria-label="Unit yang tidak bisa diisi">
          {blocked.map((unit) => (
            <li key={unit.itemId} className="rounded-[14px] px-4 py-3 opacity-60 shadow-[inset_0_0_0_1px_var(--edge)]">
              <span className="block font-semibold wrap-anywhere text-ink">{unit.deviceName}</span>
              <span className="block font-mono text-xs text-ink-3">{snLabel(unit.serialNo)}</span>
              <span className="mt-0.5 block text-xs font-semibold text-amber-deep">{unit.blocked}</span>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  );
}

/** Pesan "Pilih hasil minimal untuk 1 unit" (galat milik daftar unit, bukan satu baris). */
function UnitsError() {
  const { formState, getFieldState } = useFormContext<{ units: unknown[] }>();
  const state = getFieldState("units", formState);
  const message = state.error?.message ?? (state.error as { root?: { message?: string } } | undefined)?.root?.message;
  return message ? (
    <p id={fieldDescriptionId("units")} role="alert" className="text-[12.5px] font-semibold text-red-ink">
      {message}
    </p>
  ) : null;
}

/** Satu unit: keadaannya sekarang, pilihan hasil (bawaan Tidak diubah), dan catatan yang wajib bila hasil dipilih. */
function UnitResultField({ index, unit }: { index: number; unit: UnitChoice }) {
  const { control } = useFormContext<{ units: { result: string }[] }>();
  const result = useWatch({ control, name: `units.${index}.result` });
  return (
    <li className="rounded-[14px] p-3.5 shadow-[inset_0_0_0_1px_var(--edge)]">
      <p className="font-semibold wrap-anywhere text-ink">{unit.deviceName}</p>
      <p className="font-mono text-xs text-ink-3">{snLabel(unit.serialNo)}</p>
      <p className="mt-1 text-xs wrap-anywhere text-ink-2">{unit.status}</p>
      <FollowUpResultField name={`units.${index}.result`} allowUnchanged className="mt-3" />
      {result && (
        <TextareaField
          name={`units.${index}.note`}
          label="Catatan unit ini"
          required
          rows={2}
          maxLength={300}
          className="mt-3"
          placeholder="mis. sudah diambil kurir 10 Des, lengkap dengan adaptor"
        />
      )}
    </li>
  );
}

/**
 * Selesaikan unit yang sudah kembali: centang unit Baik / yang hasil tindak lanjutnya sudah diisi → verifikasi
 * pengembalian sebagian (approver Verifikasi Pengembalian Unit). Disetujui → unit bebas; unit terakhir → Selesai.
 */
export function ReleaseUnitsDialog({ loanId, units }: { loanId: string; units: UnitChoice[] }) {
  const { notify } = useFeedback();
  return (
    <FormDialog
      wide
      trigger={
        <Button size="lg">
          <PackageCheck aria-hidden /> Selesaikan Unit yang Sudah Kembali
        </Button>
      }
      title="Selesaikan unit yang sudah kembali"
      description="Centang unit yang sudah ada di AMI. Unit bebas setelah diverifikasi engineer."
      schema={loanReleaseSchema}
      defaults={{ itemIds: [], note: "" }}
      submitLabel="Ajukan Verifikasi"
      successMessage={null}
      onSuccess={(data: { approved: boolean; completed: boolean }) =>
        notify(
          data.completed
            ? "Semua unit sudah diselesaikan — peminjaman Selesai"
            : data.approved
              ? "Unit sudah diselesaikan dan bebas"
              : "Diajukan — menunggu verifikasi engineer",
        )
      }
      action={(values) => submitLoanReleaseAction(loanId, values)}
    >
      <UnitChecklist units={units} legend="Unit" selectAllLabel="Pilih semua yang sudah kembali" />
      <TextareaField name="note" label="Catatan" rows={2} maxLength={500} placeholder="mis. Akan dikembalikan ke distributor 10 Des" hint="Opsional." />
    </FormDialog>
  );
}

/**
 * Jadwalkan pengambilan sisa unit yang masih di peminjam: centang unit + tanggal + kurir. HAF nomor sama tetapi hanya
 * memuat unit ini; HAF pengambilan pertama otomatis tidak memuatnya lagi.
 */
export function RemainingPickupDialog({ loanId, units, couriers, checkedAt }: { loanId: string; units: UnitChoice[]; couriers: SelectOption[]; checkedAt: string | null }) {
  const { notify } = useFeedback();
  const today = toJakartaIsoDate();
  return (
    <FormDialog
      wide
      trigger={
        <Button size="lg" variant="outline">
          <Truck aria-hidden /> Jadwalkan Pengambilan Sisa Unit
        </Button>
      }
      title="Jadwalkan pengambilan sisa unit"
      description="Nomor HAF tetap sama, hanya memuat unit yang dicentang."
      schema={remainingPickupSchema}
      defaults={{ itemIds: [], pickupDate: today, courierId: "" }}
      submitLabel="Jadwalkan"
      successMessage={null}
      onSuccess={(data: { hafNumber: string }) => notify(`Pengambilan sisa unit dijadwalkan — HAF ${data.hafNumber} untuk unit ini siap dicetak`)}
      action={(values) => scheduleRemainingPickupAction(loanId, values)}
    >
      <UnitChecklist units={units} legend="Unit yang akan diambil" selectAllLabel="Pilih semua yang masih di peminjam" />
      <DateInputField
        name="pickupDate"
        label="Tanggal pengambilan"
        required
        min={checkedAt ?? undefined}
        max={addDaysIso(today, MAX_PICKUP_AHEAD_DAYS)}
      />
      <SelectInputField name="courierId" label="Kurir AMI" required options={couriers} placeholder="Pilih karyawan…" />
    </FormDialog>
  );
}
