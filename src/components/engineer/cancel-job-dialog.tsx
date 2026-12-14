"use client";

import { TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { cancelEngineerJobSchema } from "@/lib/validators/engineer";

/** Batalkan pekerjaan engineer (Sales di detail opportunity, Kepala Divisi Engineer di Portal Engineer). */
export function CancelJobDialog({
  jobId,
  label,
  action,
  size = "lg",
}: {
  jobId: string;
  /** Nama pekerjaan, mis. "PoC". */
  label: string;
  action: (jobId: string, values: unknown) => Promise<ActionResult<undefined>>;
  size?: "sm" | "lg";
}) {
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size={size}>
          Batalkan
        </Button>
      }
      title={`Batalkan ${label}?`}
      description="Pekerjaan yang dibatalkan tidak bisa dibuka lagi."
      schema={cancelEngineerJobSchema}
      defaults={{ reason: "" }}
      submitLabel={`Batalkan ${label}`}
      successMessage={`${label} dibatalkan`}
      action={(values) => action(jobId, values)}
    >
      <TextareaField name="reason" label="Alasan" required rows={2} maxLength={300} />
    </FormDialog>
  );
}
