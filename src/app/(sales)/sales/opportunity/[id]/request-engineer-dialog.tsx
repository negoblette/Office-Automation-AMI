"use client";

import { HardHat } from "lucide-react";
import { DateInputField, SelectInputField, TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import type { EngineerJobType } from "@/generated/prisma/enums";
import { ENGINEER_JOB_TYPE_LABEL } from "@/lib/engineer";
import { toJakartaIsoDate } from "@/lib/format";
import { requestEngineerJobSchema } from "@/lib/validators/engineer";
import { requestEngineerJobAction } from "../actions";

/**
 * Minta bantuan engineer (2026-12-11). `types` = jenis yang bisa diminta dan belum berjalan untuk opportunity ini; setelah Win
 * hanya Implementation, jadi jenisnya tidak perlu dipilih.
 */
export function RequestEngineerDialog({ opportunityId, types }: { opportunityId: string; types: EngineerJobType[] }) {
  const implementation = types.includes("IMPLEMENTATION");
  const title = implementation ? "Minta Implementation" : "Minta Bantuan Engineer";
  return (
    <FormDialog
      trigger={
        <Button variant="outline">
          <HardHat aria-hidden /> {title}
        </Button>
      }
      title={title}
      schema={requestEngineerJobSchema}
      defaults={{ type: implementation ? "IMPLEMENTATION" : ("" as EngineerJobType), need: "", targetDate: "" }}
      submitLabel="Kirim Permintaan"
      successMessage="Permintaan terkirim"
      action={(values) => requestEngineerJobAction(opportunityId, values)}
    >
      {!implementation && <SelectInputField name="type" label="Jenis pekerjaan" required options={types.map((value) => ({ value, label: ENGINEER_JOB_TYPE_LABEL[value] }))} />}
      <TextareaField
        name="need"
        label="Kebutuhan"
        required
        rows={4}
        maxLength={1000}
        placeholder={
          implementation ? "mis. Pasang 2 firewall di kantor pusat & cabang, di luar jam kerja" : "mis. Firewall untuk 200 user di 2 lokasi, customer ingin mencoba VPN dulu"
        }
        hint="Engineer tidak melihat harga opportunity ini."
      />
      <DateInputField name="targetDate" label="Target tanggal (opsional)" min={toJakartaIsoDate()} />
    </FormDialog>
  );
}
