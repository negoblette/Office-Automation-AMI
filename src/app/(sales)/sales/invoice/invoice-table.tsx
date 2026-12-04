"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DateInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { formatDate, formatRupiah, toJakartaIsoDate } from "@/lib/format";
import type { OpportunityListRow } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { opportunityInvoiceSchema } from "@/lib/validators/sales";
import { setOpportunityInvoiceAction } from "../opportunity/actions";

const TH = "px-3 py-3 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

/** Kotak centang "sudah di-invoice": belum → dialog tanggal invoice; sudah → konfirmasi batalkan. */
function InvoiceCheckbox({ row }: { row: OpportunityListRow }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  const today = toJakartaIsoDate();
  const box = (checked: boolean, onClick?: () => void) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`${checked ? "Batalkan tanda invoice" : "Tandai sudah di-invoice"} ${row.number}`}
      onClick={onClick}
      disabled={pending}
      className={cn(
        "flex size-6 cursor-pointer items-center justify-center rounded-md border-2 transition-colors",
        checked ? "border-success bg-success text-white" : "border-border bg-background hover:border-brand",
      )}
    >
      {pending ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : checked ? "✓" : null}
    </button>
  );

  if (row.invoicedAt) {
    return box(true, async () => {
      const ok = await confirm({
        title: `Batalkan tanda invoice ${row.number}?`,
        description: "Opportunity kembali ke Pending Invoice dan tidak dihitung sebagai revenue.",
        confirmLabel: "Batalkan tanda",
        tone: "danger",
      });
      if (!ok) return;
      startTransition(async () => {
        const result = await setOpportunityInvoiceAction(row.id, { invoiced: false });
        if (result.ok) {
          notify("Tanda invoice dibatalkan");
          router.refresh();
        } else notify(result.error, "danger");
      });
    });
  }

  return (
    <FormDialog
      trigger={box(false)}
      title="Tandai sudah di-invoice"
      description={`${row.number} · ${row.title} · ${formatRupiah(row.amount)}. Setelah ditandai, masuk revenue sesuai tanggal termin pembayarannya.`}
      schema={opportunityInvoiceSchema}
      defaults={{ invoiced: true, invoiceDate: today }}
      submitLabel="Tandai Sudah Invoice"
      successMessage="Ditandai sudah di-invoice"
      action={(values) => setOpportunityInvoiceAction(row.id, values)}
    >
      <DateInputField name="invoiceDate" label="Tanggal invoice" required max={today} />
    </FormDialog>
  );
}

/** Daftar opportunity Win: tab Belum di-invoice (Pending Invoice) / Sudah di-invoice. */
export function InvoiceTable({ rows, showOwner }: { rows: OpportunityListRow[]; showOwner: boolean }) {
  const [tab, setTab] = useState<"PENDING" | "DONE">("PENDING");
  const visible = rows.filter((row) => (tab === "PENDING" ? !row.invoicedAt : Boolean(row.invoicedAt)));
  const count = (done: boolean) => rows.filter((row) => Boolean(row.invoicedAt) === done).length;

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4 pb-2">
        <div role="tablist" aria-label="Status invoice" className="inline-flex rounded-lg bg-muted p-1">
          {(
            [
              ["PENDING", "Belum di-invoice", count(false)],
              ["DONE", "Sudah di-invoice", count(true)],
            ] as const
          ).map(([value, label, total]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              onClick={() => setTab(value)}
              className={cn("rounded-md px-3 py-1.5 text-sm font-medium", tab === value ? "bg-background shadow-sm" : "text-muted-foreground")}
            >
              {label} <span className="tabular-nums">({total})</span>
            </button>
          ))}
        </div>
        <p className="text-sm text-muted-foreground">Centang bila invoice sudah dibuat — opportunity itu lalu dihitung sebagai revenue.</p>
      </div>
      {visible.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-muted-foreground">{tab === "PENDING" ? "Tidak ada opportunity Win yang menunggu invoice." : "Belum ada opportunity yang ditandai sudah di-invoice."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className={cn(TH, "w-14 px-4")}>
                  <span className="sr-only">Sudah invoice</span>
                </th>
                <th className={TH}>Opportunity</th>
                {showOwner && <th className={TH}>Sales</th>}
                <th className={TH}>Tanggal closing</th>
                <th className={TH}>Nomor SO</th>
                {tab === "DONE" && <th className={TH}>Tanggal invoice</th>}
                <th className={cn(TH, "text-right")}>Nilai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <InvoiceCheckbox row={row} />
                  </td>
                  <td className="px-3 py-3">
                    <Link href={`/sales/opportunity/${row.id}`} className="font-semibold hover:underline">
                      {row.title}
                    </Link>
                    <span className="block font-mono text-xs text-muted-foreground">{row.number}</span>
                  </td>
                  {showOwner && <td className="px-3 py-3 whitespace-nowrap">{row.ownerName}</td>}
                  <td className="px-3 py-3 whitespace-nowrap">{row.closedDate ? shortDate(row.closedDate) : "—"}</td>
                  <td className="px-3 py-3">{row.salesOrderNo ?? "—"}</td>
                  {tab === "DONE" && <td className="px-3 py-3 whitespace-nowrap">{row.invoicedAt ? shortDate(row.invoicedAt) : "—"}</td>}
                  <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(row.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
