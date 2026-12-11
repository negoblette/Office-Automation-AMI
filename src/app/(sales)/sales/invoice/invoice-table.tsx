"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { DateInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { useFeedback } from "@/components/shared/feedback";
import { formatDate, formatRupiah } from "@/lib/format";
import { EMPTY_INVOICE_FILTER, filterInvoiceUnits, groupInvoiceUnits, type InvoiceFilter } from "@/lib/sales-invoice-filter";
import type { InvoiceUnitRow } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { invoiceUnitSchema } from "@/lib/validators/sales";
import { setInvoiceUnitAction } from "../opportunity/actions";
import type { FilterOption } from "../filter-chips";
import { InvoiceFilterBar } from "./invoice-filter-bar";

const TH = "px-3 py-3 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

/** "Non Hardware · Subscription · Termin 2/3" — nama tagihan = jenis barang (2026-12-10). */
const unitLabel = (unit: InvoiceUnitRow) => `${unit.typeLabel} · ${unit.termLabel}`;

/** Lebar kolom yang sama untuk judul kolom dan semua kotak project, supaya kolomnya sejajar. */
function InvoiceColumns() {
  return (
    <colgroup>
      <col className="w-14" />
      <col className="w-44" />
      <col />
      <col className="w-44" />
    </colgroup>
  );
}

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
        description: `${unit.number} · ${unitLabel(unit)} · ${formatRupiah(unit.amount)} tidak lagi dihitung sebagai revenue.`,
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
      description={`${unit.title} · ${unitLabel(unit)} · ${formatRupiah(unit.amount)}`}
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
 * yang sudah lewat/hari ini ditandai) / Sudah di-invoice (terbaru dulu). Dikelompokkan per opportunity / project (2026-12-11),
 * satu kotak terpisah per project: judul berisi nama, nomor, sales, No SO (tab Sudah, selalu tampil), jumlah & subtotal tagihan;
 * kolom pertama Jatuh tempo (tab Belum) / Tanggal invoice (tab Sudah).
 */
export function InvoiceTable({ units, owners, today }: { units: InvoiceUnitRow[]; owners?: FilterOption[]; today: string }) {
  const showOwner = Boolean(owners);
  const [tab, setTab] = useState<"PENDING" | "DONE">("PENDING");
  const [filter, setFilter] = useState<InvoiceFilter>(EMPTY_INVOICE_FILTER);
  const filtered = useMemo(() => filterInvoiceUnits(units, filter), [units, filter]);
  const done = tab === "DONE";
  const inTab = (unit: InvoiceUnitRow) => Boolean(unit.invoicedAt) === done;
  const visible = filtered
    .filter(inTab)
    .sort((a, b) =>
      tab === "PENDING"
        ? (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.number.localeCompare(b.number)
        : (b.invoicedAt ?? "").localeCompare(a.invoicedAt ?? "") || a.number.localeCompare(b.number),
    );
  const groups = groupInvoiceUnits(visible);
  const isFiltered = visible.length !== units.filter(inTab).length;
  const count = (invoiced: boolean) => filtered.filter((unit) => Boolean(unit.invoicedAt) === invoiced).length;

  return (
    <section className="rounded-2xl bg-card shadow-card">
      <InvoiceFilterBar units={units} owners={owners} filter={filter} onChange={setFilter} />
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
              {visible.length} tagihan · <span className="font-semibold text-foreground tabular-nums">{formatRupiah(visible.reduce((sum, unit) => sum + unit.amount, 0))}</span>
            </>
          ) : (
            !done && "Centang bila invoice sudah dibuat."
          )}
        </p>
      </div>
      {visible.length === 0 ? (
        <p className="px-4 pb-5 text-sm text-muted-foreground">{isFiltered ? "Tidak ada tagihan yang cocok." : "Belum ada tagihan."}</p>
      ) : (
        <div className="overflow-x-auto px-4 pb-4">
          <div className="flex min-w-[640px] flex-col gap-3">
            {/* Judul kolom sekali di atas; tiap project punya kotak sendiri dengan lebar kolom yang sama (2026-12-11). */}
            <table className="w-full table-fixed text-sm" aria-hidden>
              <InvoiceColumns />
              <thead>
                <tr>
                  <th className={cn(TH, "px-4 pb-0")} />
                  <th className={cn(TH, "pb-0")}>{done ? "Tanggal invoice" : "Jatuh tempo"}</th>
                  <th className={cn(TH, "pb-0")}>Tagihan</th>
                  <th className={cn(TH, "pb-0 text-right")}>Nilai</th>
                </tr>
              </thead>
            </table>
            {groups.map((group) => {
              const head = group.units[0];
              return (
                <section key={group.opportunityId} aria-label={head.title} className="overflow-hidden rounded-xl border border-border">
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border bg-panel/70 py-2.5 pr-3 pl-4">
                    <div className="min-w-0">
                      <Link href={`/sales/opportunity/${group.opportunityId}`} className="font-semibold hover:underline">
                        {head.title}
                      </Link>
                      <span className="block text-xs text-muted-foreground">
                        <span className="font-mono">{head.number}</span>
                        {showOwner && ` · ${head.ownerName}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {done && (
                        <span className="rounded-md bg-card px-2 py-1 text-xs shadow-[inset_0_0_0_1px_var(--edge)]">
                          No SO <span className="font-semibold">{head.salesOrderNo ?? "—"}</span>
                        </span>
                      )}
                      <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {group.units.length} tagihan · <span className="text-sm font-semibold text-foreground">{formatRupiah(group.total)}</span>
                      </span>
                    </div>
                  </div>
                  <table className="w-full table-fixed text-sm">
                    <InvoiceColumns />
                    <thead className="sr-only">
                      <tr>
                        <th>Sudah invoice</th>
                        <th>{done ? "Tanggal invoice" : "Jatuh tempo"}</th>
                        <th>Tagihan</th>
                        <th>Nilai</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {group.units.map((unit) => {
                        const overdue = !unit.invoicedAt && unit.dueDate !== null && unit.dueDate <= today;
                        return (
                          <tr key={`${unit.kind}:${unit.id}`}>
                            <td className="px-4 py-3">
                              <InvoiceCheckbox unit={unit} today={today} />
                            </td>
                            {done ? (
                              <td className="px-3 py-3">
                                {unit.invoicedAt ? shortDate(unit.invoicedAt) : "—"}
                                {unit.invoicedByName && <span className="block truncate text-xs text-muted-foreground">{unit.invoicedByName}</span>}
                              </td>
                            ) : (
                              <td className={cn("px-3 py-3 whitespace-nowrap", overdue && "font-semibold text-danger")}>
                                {unit.dueDate ? shortDate(unit.dueDate) : <span className="text-muted-foreground">—</span>}
                                {overdue && <span className="block text-xs font-normal">{unit.dueDate === today ? "Hari ini" : "Sudah lewat"}</span>}
                              </td>
                            )}
                            <td className="px-3 py-3" title={unit.itemName}>
                              {unit.typeLabel}
                              <span className="block text-xs text-muted-foreground">{[unit.termLabel, unit.note].filter(Boolean).join(" · ")}</span>
                            </td>
                            <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(unit.amount)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
