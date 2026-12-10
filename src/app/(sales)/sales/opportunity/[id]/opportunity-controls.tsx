"use client";

import { Check, Loader2, RotateCcw, Trash2, Trophy, XCircle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Controller, useFormContext } from "react-hook-form";
import { AutocompleteInput } from "@/components/form/autocomplete-input";
import { DateInputField, TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { fieldDescriptionId, FormField } from "@/components/form/form-field";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import type { SalesOpportunityStatus, SalesStage } from "@/generated/prisma/enums";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { LOST_REASON_SUGGESTIONS, SALES_STAGE_LABEL, SALES_STAGE_PROBABILITY, SALES_STAGES } from "@/lib/sales";
import type { OpportunityDetail } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { opportunityStatusSchema } from "@/lib/validators/sales";
import { ItemPaymentFields } from "../opportunity-form";
import { changeOpportunityStageAction, deleteOpportunityAction, setOpportunityStatusAction } from "../actions";

/**
 * Stage pipeline: klik stage untuk memindahkan opportunity (hanya selama Pending). Stage yang sudah dilewati diberi
 * tanda centang; win rate tampil di bawah setiap stage.
 */
export function StageStepper({ opportunityId, stage, status }: { opportunityId: string; stage: SalesStage; status: SalesOpportunityStatus }) {
  const router = useRouter();
  const { notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  const currentIndex = SALES_STAGES.indexOf(stage);
  const editable = status === "PENDING";

  return (
    <ol className="grid grid-cols-1 gap-2 sm:grid-cols-5" aria-label="Stage opportunity">
      {SALES_STAGES.map((item, index) => {
        const done = index < currentIndex || (status === "WON" && index <= currentIndex);
        const current = index === currentIndex;
        return (
          <li key={item}>
            <button
              type="button"
              disabled={!editable || pending || current}
              aria-current={current ? "step" : undefined}
              onClick={() =>
                startTransition(async () => {
                  const result = await changeOpportunityStageAction(opportunityId, item);
                  if (result.ok) {
                    notify(`Stage dipindah ke ${SALES_STAGE_LABEL[item]}`);
                    router.refresh();
                  } else notify(result.error, "danger");
                })
              }
              className={cn(
                "flex w-full flex-col items-start gap-0.5 rounded-xl border px-3 py-2.5 text-left transition-colors",
                current && status === "PENDING" && "border-brand bg-info-soft",
                current && status === "WON" && "border-success bg-success-soft",
                current && status === "LOST" && "border-danger bg-danger-soft",
                !current && done && "border-border bg-panel",
                !current && !done && "border-dashed border-border",
                editable && !current && "cursor-pointer hover:border-brand hover:bg-info-soft/60",
                !editable && "cursor-default",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-semibold">
                {done && <Check className="size-3.5 text-success" aria-hidden />}
                {SALES_STAGE_LABEL[item]}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">Win rate {SALES_STAGE_PROBABILITY[item]}%</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function LostReasonField() {
  const { control, formState } = useFormContext();
  const error = (formState.errors as Record<string, { message?: string } | undefined>).lostReason?.message;
  return (
    <FormField label="Alasan Lost" htmlFor="lostReason" required error={error}>
      <Controller
        control={control}
        name="lostReason"
        render={({ field }) => (
          <AutocompleteInput
            id="lostReason"
            value={(field.value as string) ?? ""}
            onChange={field.onChange}
            onBlur={field.onBlur}
            inputRef={field.ref}
            suggestions={LOST_REASON_SUGGESTIONS}
            placeholder="Pilih atau ketik alasan…"
            emptyText="Tidak ada di saran — tetap bisa dipakai"
            aria-required
            aria-invalid={error ? true : undefined}
            aria-describedby={fieldDescriptionId("lostReason")}
          />
        )}
      />
    </FormField>
  );
}

type WinItem = Pick<OpportunityDetail["items"][number], "id" | "description" | "quantity" | "unitPrice" | "unitCost" | "paymentMode" | "total" | "cogs" | "terms">;

/**
 * Tombol Win (2026-12-10): termin pembayaran setiap item wajib diisi di dialog ini (terisi otomatis dari yang sudah ada).
 * Opportunity tanpa item diarahkan mengisi item dulu. Server mengecek ulang (`requireWinPayments`).
 */
function WinButton({ opportunityId, items, today }: { opportunityId: string; items: WinItem[]; today: string }) {
  const router = useRouter();
  const { confirm } = useFeedback();
  const button = (onClick?: () => void) => (
    <Button size="lg" className="bg-success text-white hover:bg-success/90" onClick={onClick}>
      <Trophy aria-hidden /> Win
    </Button>
  );
  if (!items.length) {
    return button(async () => {
      const ok = await confirm({
        title: "Item belum diisi",
        description: "Termin pembayaran wajib diisi sebelum Win. Tambahkan item dan terminnya dulu di halaman Ubah.",
        confirmLabel: "Isi item",
      });
      if (ok) router.push(`/sales/opportunity/${opportunityId}/ubah`);
    });
  }
  return (
    <FormDialog
      wide
      trigger={button()}
      title="Tandai Win"
      description="Isi termin pembayaran setiap item. Setelah Win, terminnya muncul di Pending Invoice."
      schema={opportunityStatusSchema}
      defaults={{
        status: "WON",
        closedDate: today,
        note: "",
        items: items.map((item) => ({
          id: item.id,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          unitCost: item.unitCost,
          paymentMode: item.paymentMode ?? "",
          fullDueDate: item.paymentMode === "FULL" ? (item.terms[0]?.dueDate ?? "") : "",
          installments:
            item.paymentMode === "INSTALLMENT" ? item.terms.map((term) => ({ dueDate: term.dueDate ?? "", amount: term.amount, cogs: term.cogsAmount, note: term.note ?? "" })) : [],
        })),
      }}
      submitLabel="Tandai Win"
      successMessage="Opportunity ditandai Win"
      action={(values) => setOpportunityStatusAction(opportunityId, values)}
    >
      <DateInputField name="closedDate" label="Tanggal closing" required max={today} />
      <section className="flex flex-col gap-4" aria-label="Termin pembayaran">
        <h3 className="text-base font-semibold">Termin Pembayaran</h3>
        {items.map((item, index) => (
          <div key={item.id} className="flex flex-col gap-2">
            <p className="flex flex-wrap justify-between gap-x-4 text-sm">
              <span className="font-semibold">
                {index + 1}. {item.description}
              </span>
              <span className="font-semibold tabular-nums">{formatRupiah(item.total)}</span>
            </p>
            <ItemPaymentFields index={index} total={item.total} cogs={item.cogs ?? 0} required />
          </div>
        ))}
      </section>
      <TextareaField name="note" label="Catatan (opsional)" rows={2} placeholder="mis. PO diterima" />
    </FormDialog>
  );
}

/** Tombol status: Win / Lost selama Pending; Buka lagi bila sudah Win/Lost. */
export function StatusActions({ opportunityId, status, items }: { opportunityId: string; status: SalesOpportunityStatus; items: WinItem[] }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  const today = toJakartaIsoDate();

  if (status !== "PENDING") {
    return (
      <Button
        variant="outline"
        size="lg"
        disabled={pending}
        onClick={async () => {
          const ok = await confirm({ title: "Buka lagi opportunity ini?", description: "Status kembali Pending, tanggal closing & alasan Lost dikosongkan.", confirmLabel: "Buka lagi" });
          if (!ok) return;
          startTransition(async () => {
            const result = await setOpportunityStatusAction(opportunityId, { status: "PENDING" });
            if (result.ok) {
              notify("Opportunity dibuka lagi");
              router.refresh();
            } else notify(result.error, "danger");
          });
        }}
      >
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Buka lagi
      </Button>
    );
  }

  return (
    <>
      <WinButton opportunityId={opportunityId} items={items} today={today} />
      <FormDialog
        trigger={
          <Button variant="outline" size="lg">
            <XCircle aria-hidden /> Lost
          </Button>
        }
        title="Tandai Lost"
        description="Alasan Lost dipakai untuk evaluasi di laporan."
        schema={opportunityStatusSchema}
        defaults={{ status: "LOST", closedDate: today, lostReason: "" }}
        submitLabel="Tandai Lost"
        successMessage="Opportunity ditandai Lost"
        action={(values) => setOpportunityStatusAction(opportunityId, values)}
      >
        <DateInputField name="closedDate" label="Tanggal closing" required max={today} />
        <LostReasonField />
      </FormDialog>
    </>
  );
}

export function DeleteOpportunityButton({ opportunityId, label }: { opportunityId: string; label: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, notify } = useFeedback();
  return (
    <Button
      variant="ghost"
      size="lg"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({ title: `Hapus opportunity "${label}"?`, confirmLabel: "Hapus", tone: "danger" });
        if (!ok) return;
        startTransition(async () => {
          const result = await deleteOpportunityAction(opportunityId);
          if (result.ok) {
            notify("Opportunity dihapus");
            router.push("/sales/opportunity");
          } else notify(result.error, "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <Trash2 aria-hidden />} Hapus
    </Button>
  );
}
