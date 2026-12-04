import { Copy, Pencil, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { TableScroll } from "@/components/shared/table-scroll";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime, formatRupiah } from "@/lib/format";
import {
  itemCategoryLabel,
  OPPORTUNITY_STATUS_LABEL,
  OPPORTUNITY_STATUS_VARIANT,
  PAYMENT_MODE_UNSET_LABEL,
  paymentSchedule,
  SALES_PAYMENT_MODE_LABEL,
  SALES_STAGE_LABEL,
} from "@/lib/sales";
import { activityFormOptions, listActivities } from "@/lib/services/sales-activity";
import { getOpportunity } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { ActivityDialog, ActivityList } from "../../aktivitas/activity-ui";
import { DeleteOpportunityButton, StageStepper, StatusActions } from "./opportunity-controls";

export const metadata: Metadata = { title: "Detail Opportunity" };

const isoDate = (iso: string) => formatDate(`${iso}T00:00:00Z`);

function Info({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}

const TH = "px-4 py-3 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase";

export default async function OpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireSalesPortal();
  const { id } = await params;
  const opportunity = await getOpportunity(prisma, user, id);
  if (!opportunity) notFound();
  const schedule = paymentSchedule(
    opportunity.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      paymentMode: item.paymentMode,
      fullDueDate: item.paymentMode === "FULL" ? (item.terms[0]?.dueDate ?? null) : null,
      installments: item.paymentMode === "INSTALLMENT" ? item.terms : [],
    })),
  );
  const scheduled = schedule.entries.reduce((sum, entry) => sum + entry.amount, 0);
  const grossProfit = opportunity.amount - opportunity.cogs;
  const margin = opportunity.amount > 0 ? Math.round((grossProfit / opportunity.amount) * 1000) / 10 : null;
  const [activities, activityOptions] = await Promise.all([listActivities(prisma, user, { opportunityId: opportunity.id }), activityFormOptions(prisma, user)]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={opportunity.title}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{opportunity.number}</span>
            <span aria-hidden>·</span>
            {opportunity.customer.name}
            <StatusBadge variant={OPPORTUNITY_STATUS_VARIANT[opportunity.status]}>{OPPORTUNITY_STATUS_LABEL[opportunity.status]}</StatusBadge>
          </span>
        }
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Opportunity", href: "/sales/opportunity" }, { label: opportunity.number }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <StatusActions opportunityId={opportunity.id} status={opportunity.status} />
            <Link href={`/sales/opportunity/${opportunity.id}/ubah`} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Pencil aria-hidden /> Ubah
            </Link>
            <Link href={`/sales/opportunity/baru?dari=${opportunity.id}`} className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Copy aria-hidden /> Duplikat
            </Link>
            <DeleteOpportunityButton opportunityId={opportunity.id} label={opportunity.title} />
          </div>
        }
      />

      <section className="flex flex-col gap-5 rounded-2xl bg-card p-5 shadow-card sm:p-6">
        <div className="grid gap-x-6 gap-y-4 sm:grid-cols-3 2xl:grid-cols-5">
          <div>
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Nilai opportunity</p>
            <p className="text-xl font-bold tabular-nums">{formatRupiah(opportunity.amount)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">COGS</p>
            <p className="text-xl font-bold tabular-nums">{formatRupiah(opportunity.cogs)}</p>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Gross profit</p>
            <p className={cn("text-xl font-bold tabular-nums", grossProfit < 0 && "text-danger")}>{formatRupiah(grossProfit)}</p>
            {margin !== null && <p className="text-xs text-muted-foreground">Margin {margin.toLocaleString("id-ID")}%</p>}
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Win rate</p>
            <p
              className={cn(
                "text-xl font-bold tabular-nums",
                opportunity.status === "WON" && "text-success",
                opportunity.status === "LOST" && "text-danger",
              )}
            >
              {opportunity.probability}%
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Forecast tertimbang</p>
            <p className="text-xl font-bold tabular-nums">{formatRupiah(opportunity.weighted)}</p>
          </div>
        </div>
        <StageStepper opportunityId={opportunity.id} stage={opportunity.stage} status={opportunity.status} />
        {opportunity.status !== "PENDING" && (
          <p className="text-sm text-muted-foreground">Stage terkunci karena opportunity sudah {OPPORTUNITY_STATUS_LABEL[opportunity.status]}. Tekan Buka lagi untuk mengubahnya.</p>
        )}
      </section>

      <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Customer">{opportunity.customer.name}</Info>
          <Info label="Contact">
            {!opportunity.contact ? (
              "—"
            ) : opportunity.contact.deletedAt ? (
              `${opportunity.contact.fullName} (contact sudah dihapus)`
            ) : (
              <Link href={`/sales/contact/${opportunity.contact.id}`} className="hover:underline">
                {opportunity.contact.fullName}
              </Link>
            )}
          </Info>
          <Info label="Sales pemilik">{opportunity.ownerName}</Info>
          <Info label="Perkiraan closing">{isoDate(opportunity.expectedCloseDate)}</Info>
          <Info label="Tanggal closing">{opportunity.closedDate ? isoDate(opportunity.closedDate) : "—"}</Info>
          <Info label="Nomor SO">{opportunity.salesOrderNo ?? "—"}</Info>
          <Info label="Invoice">
            {opportunity.status !== "WON" ? (
              "—"
            ) : opportunity.invoicedAt ? (
              `Sudah di-invoice ${isoDate(opportunity.invoicedAt)}`
            ) : (
              <Link href="/sales/invoice" className="text-warning hover:underline">
                Belum di-invoice (Pending Invoice)
              </Link>
            )}
          </Info>
          <Info label="Dibuat">
            {formatDateTime(opportunity.createdAt)} oleh {opportunity.createdByName}
          </Info>
          {opportunity.lostReason && (
            <Info label="Alasan Lost" className="sm:col-span-2 lg:col-span-3">
              {opportunity.lostReason}
            </Info>
          )}
          {opportunity.notes && (
            <Info label="Catatan" className="sm:col-span-2 lg:col-span-3">
              <span className="whitespace-pre-line">{opportunity.notes}</span>
            </Info>
          )}
        </dl>
      </section>

      <TableScroll as="section" label="Item opportunity" className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[960px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">Item</caption>
          {opportunity.items.length === 0 ? (
            <tbody>
              <tr>
                <td className="px-4 pb-4 text-muted-foreground">Belum ada item.</td>
              </tr>
            </tbody>
          ) : (
            <>
              <thead className="bg-muted/60">
                <tr>
                  <th className={TH}>Item</th>
                  <th className={TH}>Jenis</th>
                  <th className={TH}>Vendor</th>
                  <th className={cn(TH, "text-right")}>Qty</th>
                  <th className={cn(TH, "text-right")}>Harga jual</th>
                  <th className={cn(TH, "text-right")}>Total</th>
                  <th className={cn(TH, "text-right")}>Harga beli</th>
                  <th className={cn(TH, "text-right")}>COGS</th>
                  <th className={TH}>Pembayaran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {opportunity.items.map((item) => (
                  <tr key={item.id} className="align-top">
                    <td className="px-4 py-3 font-medium">
                      {item.description}
                      {item.sku && <span className="block font-mono text-xs font-normal text-muted-foreground">SKU {item.sku}</span>}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{itemCategoryLabel(item)}</td>
                    <td className="px-4 py-3">{item.vendor?.name ?? "—"}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{item.quantity.toLocaleString("id-ID")}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(item.unitPrice)}</td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(item.total)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{item.unitCost === null ? "—" : formatRupiah(item.unitCost)}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{item.cogs === null ? "—" : formatRupiah(item.cogs)}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {item.paymentMode ? SALES_PAYMENT_MODE_LABEL[item.paymentMode] : PAYMENT_MODE_UNSET_LABEL}
                      {item.paymentMode === "INSTALLMENT" && <span className="text-muted-foreground"> · {item.terms.length}×</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-semibold">
                  <th scope="row" colSpan={5} className="px-4 py-3 text-right">
                    Total
                  </th>
                  <td className="px-4 py-3 text-right text-base font-bold whitespace-nowrap tabular-nums">{formatRupiah(opportunity.amount)}</td>
                  <td />
                  <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(opportunity.cogs)}</td>
                  <td />
                </tr>
              </tfoot>
            </>
          )}
        </table>
      </TableScroll>

      <TableScroll as="section" label="Termin pembayaran" className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">Termin Pembayaran</caption>
          {schedule.entries.length === 0 && opportunity.legacyTerms.length === 0 ? (
            <tbody>
              <tr>
                <td className="px-4 pb-4 text-muted-foreground">Belum ada termin.</td>
              </tr>
            </tbody>
          ) : (
            <>
              <thead className="bg-muted/60">
                <tr>
                  <th className={TH}>Tanggal</th>
                  <th className={TH}>Item</th>
                  <th className={TH}>Keterangan</th>
                  <th className={cn(TH, "text-right")}>Nominal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {schedule.entries.map((entry, index) => (
                  <tr key={`${entry.dueDate}-${index}`}>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{entry.dueDate ? isoDate(entry.dueDate) : "Tanpa tanggal"}</td>
                    <td className="px-4 py-3">{entry.itemLabel}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {SALES_PAYMENT_MODE_LABEL[entry.mode]}
                      {entry.note ? ` · ${entry.note}` : ""}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(entry.amount)}</td>
                  </tr>
                ))}
                {opportunity.legacyTerms.map((term) => (
                  <tr key={term.id}>
                    <td className="px-4 py-3 font-medium whitespace-nowrap">{term.dueDate ? isoDate(term.dueDate) : "Tanpa tanggal"}</td>
                    <td className="px-4 py-3 text-muted-foreground">Seluruh opportunity (termin lama)</td>
                    <td className="px-4 py-3 text-muted-foreground">{term.note ?? "—"}</td>
                    <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(term.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border">
                  <th scope="row" colSpan={3} className="px-4 py-3 text-right font-semibold">
                    Terjadwal
                    {schedule.unscheduled > 0 && opportunity.legacyTerms.length === 0 && <span className="block text-xs font-normal text-muted-foreground">Belum dijadwalkan: {formatRupiah(schedule.unscheduled)}</span>}
                  </th>
                  <td className="px-4 py-3 text-right text-base font-bold whitespace-nowrap tabular-nums">
                    {formatRupiah(scheduled + opportunity.legacyTerms.reduce((sum, term) => sum + term.amount, 0))}
                  </td>
                </tr>
              </tfoot>
            </>
          )}
        </table>
      </TableScroll>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold">Aktivitas</h2>
          <ActivityDialog
            options={activityOptions}
            prefill={{ customerId: opportunity.customerId, contactId: opportunity.contact && !opportunity.contact.deletedAt ? opportunity.contact.id : undefined, opportunityId: opportunity.id }}
            defaultOwnerId={activityOptions.owners?.some((o) => o.value === user.id) ? user.id : undefined}
            trigger={
              <Button variant="outline" size="sm">
                <Plus aria-hidden /> Tambah Aktivitas
              </Button>
            }
          />
        </div>
        <ActivityList rows={activities} options={activityOptions} emptyText="Belum ada aktivitas untuk opportunity ini." />
      </section>

      <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
        <h2 className="mb-3 text-[19px] font-semibold">Riwayat Stage & Status</h2>
        <ol className="flex flex-col gap-3">
          {opportunity.history.map((entry) => (
            <li key={entry.id} className="flex flex-col gap-0.5 border-l-2 border-border pl-4">
              <p className="text-sm font-semibold">
                {entry.status === "PENDING" ? SALES_STAGE_LABEL[entry.stage] : OPPORTUNITY_STATUS_LABEL[entry.status]}
                <span className="ml-2 font-normal text-muted-foreground tabular-nums">{formatRupiah(entry.amount)}</span>
              </p>
              {entry.note && <p className="text-sm text-ink-2">{entry.note}</p>}
              <p className="text-xs text-muted-foreground">
                {formatDateTime(entry.createdAt)} · {entry.changedByName}
              </p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
