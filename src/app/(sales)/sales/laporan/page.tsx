import { Coins, Goal, Percent, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatCard } from "@/components/shared/stat-card";
import { TableScroll } from "@/components/shared/table-scroll";
import { buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { formatCompactRupiah, formatPercent, grossProfitPercent, MONTH_LONG, SALES_PROCESS_LABEL, sharePercent } from "@/lib/sales";
import { type ReportPeriod, type ReportRow, reportYears, salesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { TargetCharts } from "../sales-charts";
import { RevenueCardDialog, SalesDetailDialog } from "./report-details";
import { ClosedDealsTable, ReportFilter } from "./report-filters";
import { ReportTabs } from "./report-tabs";

export const metadata: Metadata = { title: "Laporan Penjualan" };

const TH = "px-2 py-3 last:pr-4 text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const NUM = "px-2 py-3 last:pr-4 text-right whitespace-nowrap tabular-nums";
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

type Column = string | { label: string; title?: string; left?: boolean };

/**
 * Tabel laporan: judul, kolom pertama rata kiri, sisanya angka rata kanan. `empty` diisi = belum ada data.
 * `widths` = lebar tetap per kolom, supaya tabel yang bertumpuk (mis. tab Revenue & COGS) kolom angkanya sejajar.
 */
function ReportTable({
  title,
  note,
  columns,
  empty,
  widths,
  className,
  children,
}: {
  title: string;
  note?: string;
  columns: Column[];
  empty?: string | false;
  widths?: string[];
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <TableScroll as="section" label={title} className="rounded-2xl bg-card shadow-card">
      <table className={cn("w-full text-sm", widths && !empty && "table-fixed", className)}>
        <caption className="px-4 pt-4 pb-3 text-left text-[19px] font-semibold">
          {title}
          {note && <span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>}
        </caption>
        {widths && !empty && (
          <colgroup>
            {widths.map((width, index) => (
              <col key={index} style={{ width }} />
            ))}
          </colgroup>
        )}
        {empty ? (
          <tbody>
            <tr>
              <td className="px-4 pb-4 text-muted-foreground">{empty}</td>
            </tr>
          </tbody>
        ) : (
          <>
            <thead className="bg-muted/60 text-left">
              <tr>
                {columns.map((column, index) => {
                  const { label, title: hint, left } = typeof column === "string" ? { label: column, title: undefined, left: false } : column;
                  return (
                    <th key={label} title={hint} className={cn(TH, index === 0 ? "px-4" : !left && "text-right")}>
                      {label}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">{children}</tbody>
          </>
        )}
      </table>
    </TableScroll>
  );
}

function RowHead({ muted, children }: { muted?: boolean; children: React.ReactNode }) {
  return (
    <th scope="row" className={cn("px-4 py-3 text-left font-semibold", muted && "font-normal text-muted-foreground")}>
      {children}
    </th>
  );
}

function Achievement({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-24 flex-col gap-1">
      <span className={cn("font-semibold tabular-nums", value >= 100 && "text-success")}>{value}%</span>
      <ProgressBar value={value} tone={value >= 100 ? "success" : "info"} label="Pencapaian revenue" className="h-1.5" />
    </div>
  );
}

function SalesRow({ row, label, strong, detail }: { row: Omit<ReportRow, "id" | "name">; label: string; strong?: boolean; detail?: React.ReactNode }) {
  return (
    <tr className={cn(strong && "bg-muted/40 font-semibold")}>
      <RowHead>
        <span className="flex items-center justify-between gap-2 whitespace-nowrap">
          <span>
            {label}
            {/* Target di bawah nama (permintaan user 2026-12-21). */}
            <span className="block text-xs font-normal text-muted-foreground tabular-nums" title={row.targetDerived ? "Dihitung otomatis dari target tahunan / kuartal" : undefined}>
              Target {row.target === null ? "—" : formatRupiah(row.target)}
            </span>
          </span>
          {detail}
        </span>
      </RowHead>
      <td className={NUM}>{formatRupiah(row.revenue)}</td>
      <td className="px-2 py-3">
        <Achievement value={row.achievement} />
      </td>
      <td className={NUM}>{formatRupiah(row.wonAmount)}</td>
      <td className={NUM}>{row.wonCount}</td>
      <td className={NUM}>{row.lostCount}</td>
      <td className={NUM}>{percent(row.winRate)}</td>
      <td className={NUM}>{row.newCount}</td>
      <td className={NUM}>
        {formatRupiah(row.pendingAmount)}
        <span className="block text-xs font-normal text-muted-foreground">Forecast {formatCompactRupiah(row.weightedAmount)}</span>
      </td>
    </tr>
  );
}

const PROFIT_COLUMNS: Column[] = ["Revenue", "COGS", "Gross profit", { label: "% GP", title: "Gross profit ÷ revenue" }];
/** Lebar kolom yang sama untuk tabel Per Sales & Per Tahun di tab Revenue & COGS. */
const PROFIT_WIDTHS = ["32%", "19%", "19%", "19%", "11%"];
const SHARE_WIDTHS = ["44%", "31%", "25%"];
const BRAND_WIDTHS = ["24%", "17%", "17%", "17%", "10%", "15%"];
const SHARE_COLUMN = { label: "% Distribution", title: "Bagian dari total" };
const NO_REVENUE = "Belum ada revenue di periode ini.";

/** % Distribution (2026-12-21): sumbangan baris ini terhadap total, angka + bar. */
function ShareCell({ part, total }: { part: number; total: number }) {
  const share = sharePercent(part, total);
  return (
    <td className={NUM}>
      <span className="flex flex-col items-end gap-1">
        {formatPercent(share)}
        {share !== null && <ProgressBar value={share} label="% Distribution" className="h-1.5 max-w-24" />}
      </span>
    </td>
  );
}

function ProfitCells({ row }: { row: { revenue: number; cogs: number; grossProfit: number } }) {
  return (
    <>
      <td className={NUM}>{formatRupiah(row.revenue)}</td>
      <td className={NUM}>{formatRupiah(row.cogs)}</td>
      <td className={cn(NUM, row.grossProfit < 0 && "text-danger")}>{formatRupiah(row.grossProfit)}</td>
      <td className={cn(NUM, row.grossProfit < 0 && "text-danger")}>{formatPercent(grossProfitPercent(row.grossProfit, row.revenue))}</td>
    </>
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
 * Laporan hasil penjualan (Tahap 5): periode bulan / kuartal / tahun, pilih beberapa sales sekaligus.
 * Revisi 2026-12-10: pencapaian = revenue ÷ target; kartu Target → Revenue (klik = rincian) → Pencapaian Revenue → Nilai PO Win;
 * tombol Detail per sales. Isi dibagi empat tab (Ringkasan, Revenue & COGS, Win & Lost, Pending Invoice) dengan teks penjelasan seminimal mungkin.
 * Baris kartu kedua (2026-12-21): Target GP → Gross Profit → Pencapaian GP → % GP.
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
  const totalLabel = report.selectedIds.length ? "Total dipilih" : "Total tim";

  const summary = (
    <>
      <ReportTable
        title="Per Sales"
        className="min-w-[940px]"
        columns={[
          "Sales",
          { label: "Revenue", title: "Tagihan yang sudah di-invoice" },
          { label: "% Revenue", title: "Pencapaian: revenue ÷ target. Total hanya menghitung sales yang punya target.", left: true },
          { label: "Nilai PO Win", title: "Nilai kontrak menurut tanggal closing" },
          "Win",
          "Lost",
          { label: "% Win", title: "Win ÷ (Win + Lost)" },
          { label: "Oppy", title: "Opportunity baru di periode ini" },
          { label: "Pipeline", title: "Opportunity yang masih Pending saat ini" },
        ]}
      >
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
        {multi && <SalesRow row={report.total} label={totalLabel} strong />}
      </ReportTable>

      <TargetCharts series={report.quarterly} year={year} />
    </>
  );

  const profit = (
    <>
      <ReportTable title="Per Sales" className="min-w-[720px]" widths={PROFIT_WIDTHS} columns={["Sales", ...PROFIT_COLUMNS]}>
        {report.rows.map((row) => (
          <tr key={row.id}>
            <RowHead>{row.name}</RowHead>
            <ProfitCells row={row} />
          </tr>
        ))}
        {multi && (
          <tr className="bg-muted/40 font-semibold">
            <RowHead>{totalLabel}</RowHead>
            <ProfitCells row={report.total} />
          </tr>
        )}
      </ReportTable>

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ReportTable title="Per Customer" widths={SHARE_WIDTHS} columns={["Customer", "Revenue", SHARE_COLUMN]} empty={report.customerRevenue.length === 0 && NO_REVENUE}>
          {report.customerRevenue.map((entry) => (
            <tr key={entry.name}>
              <RowHead>{entry.name}</RowHead>
              <td className={NUM}>{formatRupiah(entry.revenue)}</td>
              <ShareCell part={entry.revenue} total={report.total.revenue} />
            </tr>
          ))}
          <tr className="bg-muted/40 font-semibold">
            <RowHead>Total</RowHead>
            <td className={NUM}>{formatRupiah(report.total.revenue)}</td>
            <ShareCell part={report.total.revenue} total={report.total.revenue} />
          </tr>
        </ReportTable>
        <ReportTable title="Per Vendor" widths={SHARE_WIDTHS} columns={["Vendor", "COGS", SHARE_COLUMN]} empty={report.vendorCogs.length === 0 && "Belum ada COGS di periode ini."}>
          {report.vendorCogs.map((entry) => (
            <tr key={entry.name ?? "none"}>
              <RowHead muted={entry.name === null}>{entry.name ?? "Tanpa vendor"}</RowHead>
              <td className={NUM}>{formatRupiah(entry.cogs)}</td>
              <ShareCell part={entry.cogs} total={report.total.cogs} />
            </tr>
          ))}
          <tr className="bg-muted/40 font-semibold">
            <RowHead>Total</RowHead>
            <td className={NUM}>{formatRupiah(report.total.cogs)}</td>
            <ShareCell part={report.total.cogs} total={report.total.cogs} />
          </tr>
        </ReportTable>
      </div>

      <ReportTable
        title="Per Brand"
        className="min-w-[860px]"
        widths={BRAND_WIDTHS}
        columns={["Brand", ...PROFIT_COLUMNS, { label: "% Distribution", title: "Revenue ÷ total revenue" }]}
        empty={report.brands.length === 0 && NO_REVENUE}
      >
        {report.brands.map((entry) => (
          <tr key={entry.name ?? "none"}>
            <RowHead muted={entry.name === null}>{entry.name ?? "Tanpa brand"}</RowHead>
            <ProfitCells row={entry} />
            <ShareCell part={entry.revenue} total={report.total.revenue} />
          </tr>
        ))}
        <tr className="bg-muted/40 font-semibold">
          <RowHead>Total</RowHead>
          <ProfitCells row={report.total} />
          <ShareCell part={report.total.revenue} total={report.total.revenue} />
        </tr>
      </ReportTable>

      <ReportTable title="Per Tahun" note="semua periode" className="min-w-[720px]" widths={PROFIT_WIDTHS} columns={["Tahun", ...PROFIT_COLUMNS]} empty={report.revenueByYear.length === 0 && "Belum ada revenue."}>
        {report.revenueByYear.map((entry) => (
          <tr key={entry.year}>
            <RowHead>{entry.year}</RowHead>
            <ProfitCells row={entry} />
          </tr>
        ))}
      </ReportTable>
    </>
  );

  // Keadaan saat ini: ikut filter sales, tidak ikut filter periode.
  const pending =
    report.pendingInvoice.count === 0 ? (
      <p className="rounded-2xl bg-card p-5 text-sm text-muted-foreground shadow-card">Tidak ada tagihan yang belum di-invoice.</p>
    ) : (
      <>
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card p-5 shadow-card">
          <div>
            <p className="text-sm text-muted-foreground">Belum di-invoice · semua periode · {report.pendingInvoice.count} tagihan</p>
            <p className="text-2xl font-bold tabular-nums">{formatRupiah(report.pendingInvoice.amount)}</p>
          </div>
          <Link href="/sales/invoice" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Buka Pending Invoice
          </Link>
        </div>
        <div className="grid items-start gap-6 lg:grid-cols-2">
          {report.pendingInvoice.years.map((entry) => (
            <ReportTable key={entry.year ?? "none"} title={entry.year === null ? "Tanpa tanggal" : `Jatuh tempo ${entry.year}`} widths={["40%", "22%", "38%"]} columns={["Bulan", "Tagihan", "Nilai"]}>
              {entry.months.map((month) => (
                <tr key={month.month}>
                  <RowHead>{MONTH_LONG[month.month - 1]}</RowHead>
                  <td className={NUM}>{month.count}</td>
                  <td className={NUM}>{formatRupiah(month.amount)}</td>
                </tr>
              ))}
              <tr className="bg-muted/40 font-semibold">
                <RowHead>Total</RowHead>
                <td className={NUM}>{entry.count}</td>
                <td className={NUM}>{formatRupiah(entry.amount)}</td>
              </tr>
            </ReportTable>
          ))}
        </div>
      </>
    );

  const closed = (
    <>
      <ClosedDealsTable deals={report.closedDeals} />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <ReportTable title="Per Sales Process" columns={["Sales process", "Nilai PO Win", "Win", "Lost"]} empty={report.byProcess.length === 0 && "Belum ada Win / Lost."}>
          {report.byProcess.map((entry) => (
            <tr key={entry.process ?? "none"}>
              <RowHead muted={entry.process === null}>{entry.process ? SALES_PROCESS_LABEL[entry.process] : "Belum diisi"}</RowHead>
              <td className={NUM}>{formatRupiah(entry.wonAmount)}</td>
              <td className={NUM}>{entry.wonCount}</td>
              <td className={NUM}>{entry.lostCount}</td>
            </tr>
          ))}
        </ReportTable>
        <ReportTable title="Alasan Lost" columns={["Alasan", "Jumlah"]} empty={report.lostReasons.length === 0 && "Belum ada Lost."}>
          {report.lostReasons.map((item) => (
            <tr key={item.reason}>
              <td className="px-4 py-3">{item.reason}</td>
              <td className={NUM}>{item.count}</td>
            </tr>
          ))}
        </ReportTable>
      </div>
    </>
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Laporan Penjualan" breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Laporan" }]} />

      <ReportFilter
        years={years}
        year={year}
        kind={period.kind === "year" ? "tahun" : period.kind === "quarter" ? "kuartal" : "bulan"}
        quarter={period.kind === "quarter" ? period.quarter : Math.ceil(Number(today.slice(5, 7)) / 3)}
        month={period.kind === "month" ? period.month : Number(today.slice(5, 7))}
        people={report.seesAll ? report.people : []}
        selected={report.selectedIds}
        summary={[periodLabel, selectedNames ?? (report.seesAll ? "Semua sales" : null)].filter(Boolean).join(" · ")}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard compact label="Target Revenue" value={scope.target === null ? "Belum ada" : formatRupiah(scope.target)} icon={Goal} />
        <RevenueCardDialog items={report.revenueItems} showOwner={multi} periodLabel={periodLabel}>
          <StatCard compact label="Revenue" value={formatRupiah(scope.revenue)} icon={Coins} footer={<span className="font-semibold text-brand">Lihat rincian</span>} />
        </RevenueCardDialog>
        <StatCard compact label="Pencapaian Revenue" value={percent(scope.achievement)} icon={Percent} />
        <StatCard compact label="Nilai PO Win" value={formatRupiah(scope.wonAmount)} icon={Trophy} tone="success" footer={`${scope.wonCount} Win · ${scope.lostCount} Lost`} />
        <StatCard compact label="Target GP" value={scope.gpTarget === null ? "Belum ada" : formatRupiah(scope.gpTarget)} icon={Goal} />
        <StatCard compact label="Gross Profit" value={<span className={cn(scope.grossProfit < 0 && "text-danger")}>{formatRupiah(scope.grossProfit)}</span>} icon={Coins} />
        <StatCard compact label="Pencapaian GP" value={percent(scope.gpAchievement)} icon={Percent} />
        <StatCard compact label="% GP" value={formatPercent(grossProfitPercent(scope.grossProfit, scope.revenue))} icon={Percent} footer="Gross profit ÷ revenue" />
      </div>

      <ReportTabs
        tabs={[
          { label: "Ringkasan", content: summary },
          { label: "Revenue & COGS", content: profit },
          { label: "Win & Lost", content: closed },
          { label: "Pending Invoice", content: pending },
        ]}
      />
    </div>
  );
}
