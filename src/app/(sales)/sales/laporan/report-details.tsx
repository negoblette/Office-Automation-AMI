"use client";

import { ListTree } from "lucide-react";
import Link from "next/link";
import { StatusBadge } from "@/components/shared/status-badge";
import { TableScroll } from "@/components/shared/table-scroll";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatDate, formatRupiah } from "@/lib/format";
import { formatPercent, grossProfitPercent } from "@/lib/sales";
import type { SalesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";

export type RevenueItem = SalesReport["revenueItems"][number];
export type ClosedDeal = SalesReport["closedDeals"][number];

const TH = "px-3 py-2.5 text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

/** "Rp 400 (40%)" — GP ÷ total. */
export function GrossProfit({ total, cogs }: { total: number; cogs: number }) {
  const grossProfit = total - cogs;
  return (
    <span className={cn(grossProfit < 0 && "text-danger")}>
      {formatRupiah(grossProfit)} <span className={cn("text-xs", grossProfit >= 0 && "text-muted-foreground")}>({formatPercent(grossProfitPercent(grossProfit, total))})</span>
    </span>
  );
}

/** Asal angka revenue: setiap tagihan yang sudah di-invoice di periode; baris Total = angka revenue di laporan. */
function RevenueTable({ items, showOwner }: { items: RevenueItem[]; showOwner: boolean }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">Belum ada tagihan yang di-invoice di periode ini.</p>;
  const revenue = items.reduce((sum, item) => sum + item.revenue, 0);
  const cogs = items.reduce((sum, item) => sum + item.cogs, 0);
  return (
    <TableScroll label="Rincian revenue" className="rounded-xl border border-border">
      <table className="w-full min-w-[760px] text-sm">
        <thead className="bg-muted/60 text-left">
          <tr>
            <th className={TH}>Tanggal invoice</th>
            <th className={TH}>No SO</th>
            <th className={TH}>Opportunity</th>
            <th className={TH}>Tagihan</th>
            {showOwner && <th className={TH}>Sales</th>}
            <th className={cn(TH, "text-right")}>Revenue</th>
            <th className={cn(TH, "text-right")}>Gross profit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {items.map((item) => (
            <tr key={item.key}>
              <td className="px-3 py-2.5 whitespace-nowrap">{shortDate(item.date)}</td>
              <td className="px-3 py-2.5">{item.salesOrderNo ?? "—"}</td>
              <td className="px-3 py-2.5">
                <Link href={`/sales/opportunity/${item.opportunityId}`} className="font-semibold hover:underline">
                  {item.title}
                </Link>
                <span className="block font-mono text-xs text-muted-foreground">{item.number}</span>
              </td>
              <td className="px-3 py-2.5">
                {item.itemName}
                <span className="block text-xs text-muted-foreground">
                  {item.typeLabel} · {item.termLabel}
                </span>
              </td>
              {showOwner && <td className="px-3 py-2.5 whitespace-nowrap">{item.ownerName}</td>}
              <td className="px-3 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(item.revenue)}</td>
              <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                <GrossProfit total={item.revenue} cogs={item.cogs} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-border bg-muted/40 font-semibold">
            <th scope="row" colSpan={showOwner ? 5 : 4} className="px-3 py-2.5 text-right">
              Total ({items.length} tagihan)
            </th>
            <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">{formatRupiah(revenue)}</td>
            <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
              <GrossProfit total={revenue} cogs={cogs} />
            </td>
          </tr>
        </tfoot>
      </table>
    </TableScroll>
  );
}

/** Rincian barang satu penjualan. */
export function DealItems({ deal }: { deal: ClosedDeal }) {
  if (!deal.items.length) return <p className="text-sm text-muted-foreground">Opportunity ini tidak punya item.</p>;
  return (
    <TableScroll label={`Rincian barang ${deal.number}`} shade={false}>
      <table className="w-full min-w-[640px] text-sm">
        <thead className="text-left">
          <tr>
            <th className={TH}>Barang / jasa</th>
            <th className={TH}>Jenis</th>
            <th className={TH}>Vendor</th>
            <th className={cn(TH, "text-right")}>Qty</th>
            <th className={cn(TH, "text-right")}>Total</th>
            <th className={cn(TH, "text-right")}>COGS</th>
            <th className={cn(TH, "text-right")}>Gross profit</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {deal.items.map((item) => (
            <tr key={item.id}>
              <td className="px-3 py-2">{item.name}</td>
              <td className="px-3 py-2">{item.typeLabel}</td>
              <td className="px-3 py-2">{item.vendor ?? "—"}</td>
              <td className="px-3 py-2 text-right tabular-nums">{item.quantity.toLocaleString("id-ID")}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatRupiah(item.total)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">{formatRupiah(item.cogs)}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums">
                <GrossProfit total={item.total} cogs={item.cogs} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** Klik kartu Revenue → daftar tagihan asal angkanya. Anak = kartunya; seluruh kartu bisa diklik. */
export function RevenueCardDialog({ items, showOwner, periodLabel, children }: { items: RevenueItem[]; showOwner: boolean; periodLabel: string; children: React.ReactNode }) {
  return (
    <Dialog>
      <div className="relative grid">
        {children}
        <DialogTrigger
          render={
            <button
              type="button"
              aria-label="Lihat rincian revenue"
              className="absolute inset-0 cursor-pointer rounded-2xl outline-none hover:ring-2 hover:ring-brand/40 focus-visible:ring-2 focus-visible:ring-brand"
            />
          }
        />
      </div>
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Rincian Revenue · {periodLabel}</DialogTitle>
          <DialogDescription>Semua tagihan yang sudah di-invoice di periode ini, menurut tanggal invoice.</DialogDescription>
        </DialogHeader>
        <RevenueTable items={items} showOwner={showOwner} />
      </DialogContent>
    </Dialog>
  );
}

/** Tombol Detail di baris sales (mis. Kepala Divisi membuka penjualan salah satu sales): asal revenue + semua Win / Lost beserta barangnya. */
export function SalesDetailDialog({ name, periodLabel, revenueItems, deals }: { name: string; periodLabel: string; revenueItems: RevenueItem[]; deals: ClosedDeal[] }) {
  return (
    <Dialog>
      <DialogTrigger
        render={
          <Button variant="outline" size="sm" aria-label={`Detail penjualan ${name}`}>
            <ListTree aria-hidden /> Detail
          </Button>
        }
      />
      <DialogContent className="sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>
            Penjualan {name} · {periodLabel}
          </DialogTitle>
          <DialogDescription>Klik nama opportunity untuk membuka halaman lengkapnya.</DialogDescription>
        </DialogHeader>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-base font-semibold">Revenue (sudah di-invoice)</h3>
          <RevenueTable items={revenueItems} showOwner={false} />
        </section>
        <section className="flex min-w-0 flex-col gap-2">
          <h3 className="text-base font-semibold">Win / Lost ({deals.length})</h3>
          {deals.length === 0 ? (
            <p className="text-sm text-muted-foreground">Tidak ada opportunity Win / Lost di periode ini.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {deals.map((deal) => (
                <li key={deal.id} className="min-w-0 rounded-xl border border-border">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 px-3 py-3">
                    <div className="min-w-0">
                      <Link href={`/sales/opportunity/${deal.id}`} className="font-semibold hover:underline">
                        {deal.title}
                      </Link>
                      <p className="text-xs text-muted-foreground">
                        {[deal.number, `SO ${deal.salesOrderNo ?? "—"}`, `Closing ${shortDate(deal.closedDate)}`].join(" · ")}
                      </p>
                      {deal.lostReason && <p className="text-xs text-muted-foreground">Alasan Lost: {deal.lostReason}</p>}
                    </div>
                    <div className="flex items-center gap-3">
                      {deal.invoiceProgress && deal.invoiceProgress.total > 0 && (
                        <span className="text-xs text-muted-foreground">
                          Invoice {deal.invoiceProgress.done}/{deal.invoiceProgress.total}
                        </span>
                      )}
                      <StatusBadge variant={deal.status === "WON" ? "success" : "danger"}>{deal.status === "WON" ? "Win" : "Lost"}</StatusBadge>
                      <span className="font-semibold tabular-nums">{formatRupiah(deal.amount)}</span>
                    </div>
                  </div>
                  <div className="border-t border-border px-0 py-1">
                    <DealItems deal={deal} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
