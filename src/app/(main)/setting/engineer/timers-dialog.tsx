"use client";

import { Pencil } from "lucide-react";
import { TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import { type EngineerTimers, engineerTimersSchema } from "@/lib/validators/engineer";
import { saveEngineerTimersAction } from "./actions";

export function TimersDialog({ timers }: { timers: EngineerTimers }) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="lg">
          <Pencil aria-hidden /> Ubah
        </Button>
      }
      title="Ubah Timer Implementation"
      description="Berlaku untuk pengiriman berikutnya. Batas yang sudah berjalan tidak berubah."
      schema={engineerTimersSchema}
      defaults={timers}
      submitLabel="Simpan"
      action={saveEngineerTimersAction}
    >
      <TextInputField name="implementationDays" label="Jumlah hari" required type="number" inputMode="numeric" min={1} max={365} step={1} />
    </FormDialog>
  );
}
