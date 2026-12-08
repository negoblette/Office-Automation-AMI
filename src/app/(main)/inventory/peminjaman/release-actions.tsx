"use client";

// Penyelesaian sebagian peminjaman yang Perlu Tindak Lanjut (2026-12-08, Operational): isi hasil tindak lanjut per unit,
// selesaikan unit yang sudah kembali (verifikasi pengembalian sebagian), dan jadwalkan pengambilan sisa unit. Setiap
// dialog memakai daftar centang + "Pilih semua"; unit yang tidak memenuhi syarat tampil redup dengan alasannya. Semua
// syarat dicek ulang di server (services/demo-loan-release.ts).
import { ClipboardPen, PackageCheck, Truck } from "lucide-react";
import { Controller, useFormContext } from "react-hook-form";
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
 * Isi hasil tindak lanjut per unit: centang unit rusak / tidak lengkap (mis. dua unit yang baru diambil dari customer),
 * pilih hasilnya, tulis catatan. Peminjaman tetap Perlu Tindak Lanjut; unitnya lalu bisa diselesaikan.
 */
export function UnitFollowUpDialog({ loanId, units }: { loanId: string; units: UnitChoice[] }) {
  return (
    <FormDialog
      wide
      trigger={
        <Button size="lg" variant="outline">
          <ClipboardPen aria-hidden /> Isi Hasil Tindak Lanjut
        </Button>
      }
      title="Isi hasil tindak lanjut per unit"
      description="Centang unit yang sudah ditindaklanjuti, pilih hasilnya, lalu tulis catatannya. Hasil yang berbeda diisi bergantian. Setelah itu unitnya bisa diselesaikan lewat Selesaikan Unit yang Sudah Kembali."
      schema={unitFollowUpSchema}
      defaults={{ itemIds: [], result: "" as never, note: "" }}
      submitLabel="Simpan Hasil"
      successMessage="Hasil tindak lanjut tersimpan"
      action={(values) => resolveLoanUnitsAction(loanId, values)}
    >
      <UnitChecklist units={units} legend="Unit rusak / tidak lengkap" selectAllLabel="Pilih semua" />
      <FollowUpResultField name="result" />
      <TextareaField
        name="note"
        label="Catatan tindak lanjut"
        required
        rows={3}
        maxLength={300}
        placeholder="mis. 2 unit sudah diambil kurir 10 Des, lengkap dengan adaptor"
      />
    </FormDialog>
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
      description="Centang unit yang sudah ada di AMI supaya bebas lebih dulu (mis. dikembalikan ke distributor), tanpa menunggu unit lain. Unit diverifikasi engineer dulu; setelah disetujui unit bisa dipinjam / dikembalikan, sementara unit lain tetap ditindaklanjuti. Bila semua unit sudah bebas, peminjaman Selesai."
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
      <TextareaField name="note" label="Catatan" rows={2} maxLength={500} placeholder="mis. Akan dikembalikan ke distributor 10 Des" hint="Opsional. Terlihat oleh approver." />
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
      description="Untuk unit yang masih di peminjam. HAF memakai nomor yang sama tetapi hanya memuat unit yang dicentang — cetak lalu bawa kurir. Setelah unit tiba, isi hasil tindak lanjutnya."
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
        hint="Tertulis sebagai Date di HAF."
      />
      <SelectInputField name="courierId" label="Kurir AMI" required options={couriers} placeholder="Pilih karyawan…" hint="Tertulis di kolom Received By pada HAF." />
    </FormDialog>
  );
}
