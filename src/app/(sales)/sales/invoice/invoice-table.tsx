"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DateInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { formatDate, formatRupiah } from "@/lib/format";
import { EMPTY_INVOICE_FILTER, filterInvoiceUnits, type InvoiceFilter } from "@/lib/sales-invoice-filter";
import type { InvoiceUnitRow } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { invoiceUnitSchema } from "@/lib/validators/sales";
import { setInvoiceUnitAction } from "../opportunity/actions";
import { InvoiceFilterBar } from "./invoice-filter-bar";

const TH = "px-3 py-3 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

/** "Non Hardware · Subscription · Termin 2/3" — nama tagihan = jenis barang (2026-12-10). */
const unitLabel = (unit: InvoiceUnitRow) => `${unit.typeLabel} · ${unit.termLabel}`;

/** Kotak centang "sudah di-invoice" satu tagihan: belum → dialog tanggal invoice; sudah → konfirmasi batalkan. */
function InvoiceCheckbox({ unit, today }: { unit: InvoiceUnitRow; today: string }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  const box = (checked: boolean, onClick?: () => void) => (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={`${checked ? "Batalkan tanda invoice" : "Tandai sudah di-invoice"} ${unit.number} ${unitLabel(unit)}`}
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

  if (unit.invoicedAt) {
    return box(true, async () => {
      const ok = await confirm({
        title: "Batalkan tanda invoice?",
        description: `${unit.number} · ${unitLabel(unit)} (${formatRupiah(unit.amount)}) kembali ke Pending Invoice dan tidak dihitung sebagai revenue.`,
        confirmLabel: "Batalkan tanda",
        tone: "danger",
      });
      if (!ok) return;
      startTransition(async () => {
        const result = await setInvoiceUnitAction({ kind: unit.kind, id: unit.id, invoiced: false });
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
      description={`${unit.number} · ${unit.title} — ${unitLabel(unit)} · ${formatRupiah(unit.amount)}. Setelah ditandai, tagihan ini masuk revenue di tanggal invoice.`}
      schema={invoiceUnitSchema}
      defaults={{ kind: unit.kind, id: unit.id, invoiced: true, invoiceDate: today }}
      submitLabel="Tandai Sudah Invoice"
      successMessage="Ditandai sudah di-invoice"
      action={(values) => setInvoiceUnitAction(values)}
    >
      <DateInputField name="invoiceDate" label="Tanggal invoice" required max={today} />
    </FormDialog>
  );
}

/**
 * Daftar tagihan opportunity Win (per termin; item tanpa termin = satu tagihan): tab Belum di-invoice (urut jatuh tempo,
 * yang sudah lewat/hari ini ditandai) / Sudah di-invoice (terbaru dulu). Filter (2026-12-10) berlaku untuk kedua tab.
 */
export function InvoiceTable({ units, showOwner, today }: { units: InvoiceUnitRow[]; showOwner: boolean; today: string }) {
  const [tab, setTab] = useState<"PENDING" | "DONE">("PENDING");
  const [filter, setFilter] = useState<InvoiceFilter>(EMPTY_INVOICE_FILTER);
  const filtered = useMemo(() => filterInvoiceUnits(units, filter, today), [units, filter, today]);
  const isFiltered = filtered.length !== units.length;
  const visible = filtered
    .filter((unit) => (tab === "PENDING" ? !unit.invoicedAt : Boolean(unit.invoicedAt)))
    .sort((a, b) =>
      tab === "PENDING"
        ? (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.number.localeCompare(b.number)
        : (b.invoicedAt ?? "").localeCompare(a.invoicedAt ?? "") || a.number.localeCompare(b.number),
    );
  const count = (done: boolean) => filtered.filter((unit) => Boolean(unit.invoicedAt) === done).length;

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <InvoiceFilterBar units={units} showOwner={showOwner} filter={filter} onChange={setFilter} />
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-3 pb-2">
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
        <p className="text-sm text-muted-foreground">
          {isFiltered ? (
            <>
              Hasil filter: {visible.length} tagihan · <span className="font-semibold text-foreground tabular-nums">{formatRupiah(visible.reduce((sum, unit) => sum + unit.amount, 0))}</span>
            </>
          ) : (
            "Centang setiap termin setelah invoice-nya dibuat — termin itu lalu dihitung sebagai revenue."
          )}
        </p>
      </div>
      {visible.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-muted-foreground">{isFiltered ? "Tidak ada tagihan yang cocok dengan filter." : tab === "PENDING" ? "Tidak ada tagihan yang menunggu invoice." : "Belum ada tagihan yang ditandai sudah di-invoice."}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className={cn(TH, "w-14 px-4")}>
                  <span className="sr-only">Sudah invoice</span>
                </th>
                <th className={TH}>No SO</th>
                <th className={TH}>Opportunity</th>
                <th className={TH}>Tagihan</th>
                {showOwner && <th className={TH}>Sales</th>}
                {tab === "DONE" && <th className={TH}>Tanggal invoice</th>}
                <th className={cn(TH, "text-right")}>Nilai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {visible.map((unit) => {
                const overdue = !unit.invoicedAt && unit.dueDate !== null && unit.dueDate <= today;
                return (
                  <tr key={`${unit.kind}:${unit.id}`}>
                    <td className="px-4 py-3">
                      <InvoiceCheckbox unit={unit} today={today} />
                    </td>
                    <td className="px-3 py-3 font-medium">{unit.salesOrderNo ?? <span className="font-normal text-muted-foreground">Belum ada</span>}</td>
                    <td className="px-3 py-3">
                      <Link href={`/sales/opportunity/${unit.opportunityId}`} className="font-semibold hover:underline">
                        {unit.title}
                      </Link>
                      <span className="block font-mono text-xs text-muted-foreground">
                        {unit.number}
                      </span>
                    </td>
                    <td className="px-3 py-3" title={unit.itemName}>
                      {unit.typeLabel}
                      <span className="block text-xs text-muted-foreground">{[unit.termLabel, unit.note].filter(Boolean).join(" · ")}</span>
                      {/* Jatuh tempo tidak lagi jadi kolom (diganti No SO, 2026-12-10), tapi tetap terlihat di sini. */}
                      <span className={cn("block text-xs", overdue ? "font-semibold text-danger" : "text-muted-foreground")}>
                        {unit.dueDate ? `Jatuh tempo ${shortDate(unit.dueDate)}${overdue ? (unit.dueDate === today ? " (hari ini)" : " (sudah lewat)") : ""}` : "Tanpa tanggal"}
                      </span>
                    </td>
                    {showOwner && <td className="px-3 py-3 whitespace-nowrap">{unit.ownerName}</td>}
                    {tab === "DONE" && (
                      <td className="px-3 py-3 whitespace-nowrap">
                        {unit.invoicedAt ? shortDate(unit.invoicedAt) : "—"}
                        {unit.invoicedByName && <span className="block text-xs text-muted-foreground">{unit.invoicedByName}</span>}
                      </td>
                    )}
                    <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(unit.amount)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
