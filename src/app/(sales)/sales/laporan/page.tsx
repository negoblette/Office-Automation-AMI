import { Coins, Goal, Percent, Trophy } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatCard } from "@/components/shared/stat-card";
import { TableScroll } from "@/components/shared/table-scroll";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { formatPercent, MONTH_LONG, SALES_PROCESS_LABEL } from "@/lib/sales";
import { type ReportPeriod, type ReportRow, reportYears, salesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { QuarterlyRevenueChart } from "../sales-charts";
import { RevenueCardDialog, SalesDetailDialog } from "./report-details";
import { ClosedDealsTable, ReportFilter } from "./report-filters";

export const metadata: Metadata = { title: "Laporan Penjualan" };

const TH = "px-3 py-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

function Achievement({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-28 flex-col gap-1">
      <span className={cn("font-semibold tabular-nums", value >= 100 && "text-success")}>{value}%</span>
      <ProgressBar value={value} tone={value >= 100 ? "success" : "info"} label="Pencapaian revenue" className="h-1.5" />
    </div>
  );
}

type RowData = Omit<ReportRow, "id" | "name">;

function SalesRow({ row, label, strong, detail }: { row: RowData; label: string; strong?: boolean; detail?: React.ReactNode }) {
  return (
    <tr className={cn(strong && "bg-muted/40 font-semibold")}>
      <th scope="row" className="px-4 py-3 text-left font-semibold whitespace-nowrap">
        <span className="flex items-center justify-between gap-3">
          {label}
          {detail}
        </span>
      </th>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
        {row.target === null ? "—" : formatRupiah(row.target)}
        {row.targetDerived && <span className="block text-xs font-normal text-muted-foreground">turunan</span>}
      </td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(row.revenue)}</td>
      <td className="px-3 py-3">
        <Achievement value={row.achievement} />
      </td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(row.wonAmount)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.wonCount}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.lostCount}</td>
      <td className="px-3 py-3 text-right tabular-nums">{percent(row.winRate)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.newCount}</td>
      <td className="px-3 py-3 text-right tabular-nums">{row.activitiesDone}</td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
        {formatRupiah(row.pendingAmount)}
        <span className="block text-xs font-normal text-muted-foreground">forecast {formatRupiah(row.weightedAmount)}</span>
      </td>
    </tr>
  );
}

function ProfitRow({ row, label, strong }: { row: Pick<RowData, "revenue" | "cogs" | "grossProfit" | "margin">; label: string; strong?: boolean }) {
  return (
    <tr className={cn(strong && "bg-muted/40 font-semibold")}>
      <th scope="row" className="px-4 py-3 text-left font-semibold whitespace-nowrap">
        {label}
      </th>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(row.revenue)}</td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(row.cogs)}</td>
      <td className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", row.grossProfit < 0 && "text-danger")}>{formatRupiah(row.grossProfit)}</td>
      <td className="px-3 py-3 text-right tabular-nums">{formatPercent(row.margin)}</td>
    </tr>
  );
}

/** `?periode=tahun|kuartal|bulan&q=1-4&bulan=1-12` → periode laporan (nilai tidak dikenal = setahun). */
function parsePeriod(params: { periode?: string; q?: string; bulan?: string }, today: string): ReportPeriod {
  const month = Number(params.bulan);
  const quarter = Number(params.q);
  if (params.periode === "bulan") return { kind: "month", month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : Number(today.slice(5, 7)) };
  if (params.periode === "kuartal") return { kind: "quarter", quarter: Number.isInteger(quarter) && quarter >= 1 && quarter <= 4 ? quarter : Math.ceil(Number(today.slice(5, 7)) / 3) };
  return { kind: "year" };
}

/**
 * Laporan hasil penjualan (Tahap 5, revisi 2026-12-02): periode bulan / kuartal / tahun, pilih beberapa sales sekaligus;
 * target & pencapaian, Win/Lost & % Win, revenue/COGS/gross profit, daftar Win/Lost, COGS per vendor, grafik per kuartal.
 * Revisi 2026-12-10: pencapaian = revenue ÷ target; kartu Target → Revenue (klik = rincian) → Pencapaian Revenue → Nilai PO Win;
 * tombol Detail per sales.
 * Kepala Divisi Sales & Admin melihat semua sales; staf hanya dirinya.
 */
export default async function SalesReportPage({
  searchParams,
}: {
  searchParams: Promise<{ tahun?: string; periode?: string; q?: string; bulan?: string; sales?: string }>;
}) {
  const user = await requireSalesPortal();
  const params = await searchParams;
  const today = toJakartaIsoDate();
  const currentYear = Number(today.slice(0, 4));
  const years = await reportYears(prisma, currentYear);
  const year = years.includes(Number(params.tahun)) ? Number(params.tahun) : currentYear;
  const period = parsePeriod(params, today);
  const report = await salesReport(prisma, user, year, period, params.sales?.split(",").filter(Boolean) ?? []);
  const periodLabel = period.kind === "year" ? `Tahun ${year}` : period.kind === "quarter" ? `Q${period.quarter} ${year}` : `${MONTH_LONG[period.month - 1]} ${year}`;
  const multi = report.rows.length > 1;
  const scope = multi ? report.total : (report.rows[0] ?? report.total);
  const selectedNames = report.selectedIds.length ? report.rows.map((r) => r.name).join(", ") : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Laporan Penjualan"
        description={report.seesAll ? "Hasil penjualan setiap sales dan total tim." : "Hasil penjualan Anda."}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Laporan" }]}
      />

      <ReportFilter
        years={years}
        year={year}
        kind={period.kind === "year" ? "tahun" : period.kind === "quarter" ? "kuartal" : "bulan"}
        quarter={period.kind === "quarter" ? period.quarter : Math.ceil(Number(today.slice(5, 7)) / 3)}
        month={period.kind === "month" ? period.month : Number(today.slice(5, 7))}
        people={report.seesAll ? report.people : []}
        selected={report.selectedIds}
        summary={`${periodLabel} · ${selectedNames ?? (report.seesAll ? "Semua sales" : "Anda")}`}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Target" value={scope.target === null ? "Belum ada" : formatRupiah(scope.target)} icon={Goal} footer={scope.target === null ? "Atur di menu Target" : scope.targetDerived ? "Termasuk target turunan" : periodLabel} />
        <RevenueCardDialog items={report.revenueItems} showOwner={multi} periodLabel={periodLabel}>
          <StatCard
            label={`Revenue · ${periodLabel}`}
            value={formatRupiah(scope.revenue)}
            icon={Coins}
            footer={
              <>
                GP {formatRupiah(scope.grossProfit)} ({formatPercent(scope.margin)}) · <span className="font-semibold text-brand">Lihat rincian</span>
              </>
            }
          />
        </RevenueCardDialog>
        <StatCard label="Pencapaian Revenue" value={percent(scope.achievement)} icon={Percent} footer={scope.target === null ? "Belum ada target" : "Revenue ÷ target"} />
        <StatCard label={`Nilai PO Win · ${periodLabel}`} value={formatRupiah(scope.wonAmount)} icon={Trophy} tone="success" footer={`Nilai kontrak · ${scope.wonCount} Win · ${scope.lostCount} Lost`} />
      </div>

      <TableScroll as="section" label={`Laporan per sales ${periodLabel}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[1240px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">
            Per sales · {periodLabel}
            {selectedNames && <span className="block text-sm font-normal text-muted-foreground">Sales dipilih: {selectedNames}</span>}
          </caption>
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className={cn(TH, "px-4")}>Sales</th>
              <th className={cn(TH, "text-right")}>Target</th>
              <th className={cn(TH, "text-right")}>Revenue</th>
              <th className={TH}>Revenue ÷ target</th>
              <th className={cn(TH, "text-right")}>Nilai PO Win</th>
              <th className={cn(TH, "text-right")}>Win</th>
              <th className={cn(TH, "text-right")}>Lost</th>
              <th className={cn(TH, "text-right")}>% Win</th>
              <th className={cn(TH, "text-right")}>Opp baru</th>
              <th className={cn(TH, "text-right")}>Aktivitas</th>
              <th className={cn(TH, "text-right")}>Pipeline saat ini</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.rows.map((row) => (
              <SalesRow
                key={row.id}
                row={row}
                label={row.name}
                detail={
                  <SalesDetailDialog
                    name={row.name}
                    periodLabel={periodLabel}
                    revenueItems={report.revenueItems.filter((item) => item.ownerId === row.id)}
                    deals={report.closedDeals.filter((deal) => deal.ownerId === row.id)}
                  />
                }
              />
            ))}
            {multi && <SalesRow row={report.total} label={report.selectedIds.length ? "Total dipilih" : "Total tim"} strong />}
          </tbody>
        </table>
      </TableScroll>
      <p className="-mt-3 text-sm text-muted-foreground">
        Revenue = tagihan yang sudah di-invoice di periode ini (dasar pencapaian target). Nilai PO Win = nilai kontrak opportunity Win menurut tanggal closing,
        termasuk termin yang jatuh tempo tahun berikutnya; itu bukan revenue. % Win = Win ÷ (Win + Lost) di periode ini. Target &quot;turunan&quot; = dari target
        tahunan ÷ 4, jumlah target kuartal, atau target kuartal ÷ 3 untuk laporan per bulan. Pencapaian total hanya menghitung revenue sales yang punya target.
      </p>

      <div className="grid gap-6 lg:grid-cols-2">
        <TableScroll as="section" label="Pending invoice menurut tahun jatuh tempo" className="rounded-2xl bg-card shadow-card">
          <table className="w-full min-w-[420px] text-sm">
            <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">
              Pending Invoice (Belum di-invoice)
              <span className="block text-sm font-normal text-muted-foreground">
                Semua tagihan opportunity Win yang belum di-invoice saat ini, menurut tahun jatuh temponya. Tidak mengikuti filter periode.
              </span>
            </caption>
            {report.pendingInvoice.count === 0 ? (
              <tbody>
                <tr>
                  <td className="px-4 pb-4 text-muted-foreground">Tidak ada tagihan yang menunggu invoice.</td>
                </tr>
              </tbody>
            ) : (
              <>
                <thead className="bg-muted/60 text-left">
                  <tr>
                    <th className={cn(TH, "px-4")}>Jatuh tempo</th>
                    <th className={cn(TH, "text-right")}>Nilai</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.pendingInvoice.byDueYear.map((entry) => (
                    <tr key={entry.year ?? "none"}>
                      <th scope="row" className={cn("px-4 py-3 text-left font-semibold", entry.year === null && "font-normal text-muted-foreground")}>
                        {entry.year ?? "Tanpa tanggal / belum dijadwalkan"}
                      </th>
                      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(entry.amount)}</td>
                    </tr>
                  ))}
                  <tr className="bg-muted/40 font-semibold">
                    <th scope="row" className="px-4 py-3 text-left">
                      Total ({report.pendingInvoice.count} tagihan)
                    </th>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(report.pendingInvoice.amount)}</td>
                  </tr>
                </tbody>
              </>
            )}
          </table>
        </TableScroll>

        <TableScroll as="section" label={`Win dan Lost per sales process ${periodLabel}`} className="rounded-2xl bg-card shadow-card">
          <table className="w-full min-w-[420px] text-sm">
            <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">Per Sales Process · {periodLabel}</caption>
            {report.byProcess.length === 0 ? (
              <tbody>
                <tr>
                  <td className="px-4 pb-4 text-muted-foreground">Tidak ada opportunity Win / Lost di periode ini.</td>
                </tr>
              </tbody>
            ) : (
              <>
                <thead className="bg-muted/60 text-left">
                  <tr>
                    <th className={cn(TH, "px-4")}>Sales process</th>
                    <th className={cn(TH, "text-right")}>Nilai PO Win</th>
                    <th className={cn(TH, "text-right")}>Win</th>
                    <th className={cn(TH, "text-right")}>Lost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {report.byProcess.map((entry) => (
                    <tr key={entry.process ?? "none"}>
                      <th scope="row" className={cn("px-4 py-3 text-left font-semibold", entry.process === null && "font-normal text-muted-foreground")}>
                        {entry.process ? SALES_PROCESS_LABEL[entry.process] : "Belum diisi"}
                      </th>
                      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(entry.wonAmount)}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{entry.wonCount}</td>
                      <td className="px-3 py-3 text-right tabular-nums">{entry.lostCount}</td>
                    </tr>
                  ))}
                </tbody>
              </>
            )}
          </table>
        </TableScroll>
      </div>

      <TableScroll as="section" label={`Revenue, COGS, dan gross profit ${periodLabel}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[640px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">
            Revenue, COGS & Gross Profit · {periodLabel}
            <span className="block text-sm font-normal text-muted-foreground">
              Hanya termin opportunity Win yang sudah di-invoice, diakui di tanggal invoice-nya (termin 2027 baru masuk saat di-invoice).
              COGS = qty × harga beli item, ikut dibagi per termin.
              {report.pendingInvoice.count > 0 && ` Belum di-invoice: ${report.pendingInvoice.count} tagihan (${formatRupiah(report.pendingInvoice.amount)}).`}
            </span>
          </caption>
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className={cn(TH, "px-4")}>Sales</th>
              <th className={cn(TH, "text-right")}>Revenue</th>
              <th className={cn(TH, "text-right")}>COGS</th>
              <th className={cn(TH, "text-right")}>Gross profit</th>
              <th className={cn(TH, "text-right")}>Margin</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.rows.map((row) => (
              <ProfitRow key={row.id} row={row} label={row.name} />
            ))}
            {multi && <ProfitRow row={report.total} label={report.selectedIds.length ? "Total dipilih" : "Total tim"} strong />}
          </tbody>
        </table>
      </TableScroll>

      <TableScroll as="section" label="Revenue per tahun" className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">
            Revenue per Tahun
            <span className="block text-sm font-normal text-muted-foreground">
              {selectedNames ? `Sales: ${selectedNames}. ` : ""}Kontrak multi year terbagi menurut tanggal invoice tiap termin.
            </span>
          </caption>
          {report.revenueByYear.length === 0 ? (
            <tbody>
              <tr>
                <td className="px-4 pb-4 text-muted-foreground">Belum ada revenue — tandai termin yang sudah di-invoice di menu Pending Invoice.</td>
              </tr>
            </tbody>
          ) : (
            <>
              <thead className="bg-muted/60 text-left">
                <tr>
                  <th className={cn(TH, "px-4")}>Tahun</th>
                  <th className={cn(TH, "text-right")}>Revenue</th>
                  <th className={cn(TH, "text-right")}>COGS</th>
                  <th className={cn(TH, "text-right")}>Gross profit</th>
                  <th className={cn(TH, "text-right")}>Margin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.revenueByYear.map((entry) => (
                  <tr key={entry.year} className={cn(entry.year === year && "bg-info-soft/40")}>
                    <th scope="row" className="px-4 py-3 text-left font-semibold">
                      {entry.year}
                    </th>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(entry.revenue)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(entry.cogs)}</td>
                    <td className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", entry.grossProfit < 0 && "text-danger")}>{formatRupiah(entry.grossProfit)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatPercent(entry.margin)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
        </table>
      </TableScroll>

      <ClosedDealsTable deals={report.closedDeals} periodLabel={periodLabel} />

      <TableScroll as="section" label={`COGS per vendor ${periodLabel}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[560px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">COGS per Distributor / Vendor · {periodLabel}</caption>
          {report.vendorCogs.length === 0 ? (
            <tbody>
              <tr>
                <td className="px-4 pb-4 text-muted-foreground">Belum ada item dari opportunity Win di periode ini.</td>
              </tr>
            </tbody>
          ) : (
            <>
              <thead className="bg-muted/60 text-left">
                <tr>
                  <th className={cn(TH, "px-4")}>Vendor</th>
                  <th className={cn(TH, "text-right")}>Revenue</th>
                  <th className={cn(TH, "text-right")}>COGS</th>
                  <th className={cn(TH, "text-right")}>Gross profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {report.vendorCogs.map((vendor) => (
                  <tr key={vendor.vendor}>
                    <th scope="row" className={cn("px-4 py-3 text-left font-medium", vendor.vendor === "Tanpa vendor" && "text-muted-foreground")}>
                      {vendor.vendor}
                    </th>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(vendor.revenue)}</td>
                    <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(vendor.cogs)}</td>
                    <td className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", vendor.revenue - vendor.cogs < 0 && "text-danger")}>{formatRupiah(vendor.revenue - vendor.cogs)}</td>
                  </tr>
                ))}
              </tbody>
            </>
          )}
        </table>
      </TableScroll>

      <QuarterlyRevenueChart
        data={report.quarterly}
        year={year}
        title={selectedNames ? `Revenue vs target · ${selectedNames}` : report.seesAll ? "Revenue vs target · seluruh tim" : "Revenue vs target"}
      />

      <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
        <h2 className="text-[19px] font-semibold">Alasan Lost · {periodLabel}</h2>
        {report.lostReasons.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Tidak ada opportunity Lost di periode ini.</p>
        ) : (
          <ul className="mt-3 divide-y divide-border">
            {report.lostReasons.map((item) => (
              <li key={item.reason} className="flex items-center justify-between gap-4 py-2 text-sm">
                <span>{item.reason}</span>
                <span className="font-semibold tabular-nums">{item.count}×</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
