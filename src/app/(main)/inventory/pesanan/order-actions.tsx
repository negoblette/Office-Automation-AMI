"use client";

import { Loader2, Trash2, Truck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { DateInputField, TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/actions";
import { formatDate, toJakartaIsoDate } from "@/lib/format";
import { inventoryDeleteSchema } from "@/lib/validators/demo-loan";
import { orderSentSchema } from "@/lib/validators/order-goods";
import { cancelOrderSentAction, deleteOrderReceiptAction, markOrderSentAction, setOrderCompleteAction } from "./actions";

/** Operational: barang sudah dikirim ke customer → timer Implementation mulai. */
export function SentDialog({ jobId, title, arrivedDate }: { jobId: string; title: string; arrivedDate: string | null }) {
  const today = toJakartaIsoDate();
  return (
    <FormDialog
      trigger={
        <Button>
          <Truck aria-hidden /> Sudah Dikirim
        </Button>
      }
      title={`Barang ${title} sudah dikirim?`}
      description="Timer Implementation mulai dihitung dari tanggal kirim."
      schema={orderSentSchema}
      defaults={{ sentDate: today, note: "" }}
      submitLabel="Simpan"
      action={(values) => markOrderSentAction(jobId, values)}
    >
      <DateInputField name="sentDate" label="Tanggal kirim" required min={arrivedDate ?? undefined} max={today} />
      <TextareaField name="note" label="Catatan (opsional)" rows={2} maxLength={500} placeholder="mis. Dikirim kurir AMI, diterima PIC customer" />
    </FormDialog>
  );
}

/** Tombol dengan konfirmasi sebelum dijalankan. */
function ConfirmButton({ label, title, description, done, run }: { label: string; title: string; description: string; done: string; run: () => Promise<ActionResult<unknown>> }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={async () => {
        if (!(await confirm({ title, description, confirmLabel: label }))) return;
        startTransition(async () => {
          const result = await run();
          if (result.ok) notify(done);
          else notify(result.error, "danger");
          router.refresh();
        });
      }}
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />} {label}
    </Button>
  );
}

export function CancelSentButton({ jobId }: { jobId: string }) {
  return (
    <ConfirmButton
      label="Batalkan pengiriman"
      title="Batalkan pengiriman ini?"
      description="Timer Implementation berhenti sampai barang ditandai dikirim lagi."
      done="Pengiriman dibatalkan"
      run={() => cancelOrderSentAction(jobId)}
    />
  );
}

export function CompleteToggle({ opportunityId, complete }: { opportunityId: string; complete: boolean }) {
  return complete ? (
    <ConfirmButton
      label="Tandai belum lengkap"
      title="Tandai pesanan belum lengkap?"
      description="Engineer kembali melihat barangnya belum lengkap datang."
      done="Pesanan ditandai belum lengkap"
      run={() => setOrderCompleteAction(opportunityId, false)}
    />
  ) : (
    <ConfirmButton
      label="Tandai lengkap"
      title="Semua barang pesanan sudah datang?"
      description="Engineer diberi tahu supaya bisa mulai staging dan mengatur jadwal kirim."
      done="Pesanan ditandai lengkap"
      run={() => setOrderCompleteAction(opportunityId, true)}
    />
  );
}

/** Admin: hapus penerimaan yang salah catat. */
export function DeleteOrderReceiptDialog({ receiptId, hafNumber, receivedDate }: { receiptId: string; hafNumber: string; receivedDate: string }) {
  return (
    <FormDialog
      trigger={
        <Button size="sm" variant="ghost" className="text-red-ink hover:text-red-ink" aria-label={`Hapus penerimaan ${hafNumber}`}>
          <Trash2 aria-hidden /> Hapus
        </Button>
      }
      title="Hapus penerimaan ini?"
      description={`Penerimaan ${formatDate(`${receivedDate}T00:00:00Z`)} hilang dari daftar dan nomor HAF ${hafNumber} bebas dipakai lagi.`}
      schema={inventoryDeleteSchema}
      defaults={{ reason: "" }}
      submitLabel="Hapus penerimaan"
      successMessage="Penerimaan dihapus"
      action={(values) => deleteOrderReceiptAction(receiptId, values)}
    >
      <TextareaField name="reason" label="Alasan menghapus" required rows={3} maxLength={300} />
    </FormDialog>
  );
}
