import { Goal, Percent, Trophy, XCircle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { QuerySelect } from "@/components/shared/query-select";
import { StatCard } from "@/components/shared/stat-card";
import { TableScroll } from "@/components/shared/table-scroll";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { MONTH_LONG } from "@/lib/sales";
import { type ReportRow, reportYears, salesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { MonthlyWinChart } from "../sales-charts";

export const metadata: Metadata = { title: "Laporan Penjualan" };

const TH = "px-3 py-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase";
const percent = (value: number | null) => (value === null ? "—" : `${value}%`);

function Achievement({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="flex min-w-28 flex-col gap-1">
      <span className={cn("font-semibold tabular-nums", value >= 100 && "text-success")}>{value}%</span>
      <ProgressBar value={value} tone={value >= 100 ? "success" : "info"} label="Pencapaian target" className="h-1.5" />
    </div>
  );
}

function Row({ row, label, strong, href }: { row: Omit<ReportRow, "id" | "name" | "targetDerived"> & { targetDerived?: boolean }; label: React.ReactNode; strong?: boolean; href?: string }) {
  return (
    <tr className={cn(strong && "bg-muted/40 font-semibold")}>
      <th scope="row" className="px-4 py-3 text-left font-semibold whitespace-nowrap">
        {href ? (
          <Link href={href} className="hover:underline">
            {label}
          </Link>
        ) : (
          label
        )}
      </th>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
        {row.target === null ? "—" : formatRupiah(row.target)}
        {row.targetDerived && <span className="block text-xs font-normal text-muted-foreground">turunan</span>}
      </td>
      <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">{formatRupiah(row.wonAmount)}</td>
      <td className="px-3 py-3">
        <Achievement value={row.achievement} />
      </td>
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

/**
 * Laporan hasil penjualan (Tahap 5): per sales per bulan/tahun — target, Win, pencapaian, Win/Lost & persentase
 * keberhasilan, opportunity baru, aktivitas selesai, pipeline saat ini. Kepala Divisi Sales & Admin melihat semua + total tim.
 */
export default async function SalesReportPage({ searchParams }: { searchParams: Promise<{ tahun?: string; bulan?: string; sales?: string }> }) {
  const user = await requireSalesPortal();
  const params = await searchParams;
  const today = toJakartaIsoDate();
  const currentYear = Number(today.slice(0, 4));
  const years = await reportYears(prisma, currentYear);
  const year = years.includes(Number(params.tahun)) ? Number(params.tahun) : currentYear;
  const month = Number.isInteger(Number(params.bulan)) && Number(params.bulan) >= 1 && Number(params.bulan) <= 12 ? Number(params.bulan) : 0;
  const report = await salesReport(prisma, user, year, month, params.sales);
  const periodLabel = month === 0 ? `Tahun ${year}` : `${MONTH_LONG[month - 1]} ${year}`;
  const scope = report.seesAll ? report.total : report.rows[0];
  const focusName = report.rows.find((r) => r.id === report.focusUserId)?.name;
  const query = (extra: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries({ tahun: String(year), bulan: month ? String(month) : undefined, ...extra })) if (value) next.set(key, value);
    return `/sales/laporan?${next.toString()}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Laporan Penjualan"
        description={report.seesAll ? "Hasil penjualan setiap sales dan total tim." : "Hasil penjualan Anda."}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Laporan" }]}
      />

      <div className="flex flex-wrap items-end gap-3">
        <QuerySelect label="Tahun" param="tahun" value={String(year)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        <QuerySelect
          label="Periode"
          param="bulan"
          value={month ? String(month) : undefined}
          emptyLabel="Setahun penuh"
          options={MONTH_LONG.map((label, index) => ({ value: String(index + 1), label }))}
        />
        {report.seesAll && (
          <QuerySelect label="Grafik sales" param="sales" value={report.focusUserId ?? undefined} emptyLabel="Seluruh tim" options={report.rows.map((r) => ({ value: r.id, label: r.name }))} />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label={`Win · ${periodLabel}`} value={formatRupiah(scope.wonAmount)} icon={Trophy} tone="success" footer={`${scope.wonCount} opportunity Win`} />
        <StatCard label="Target" value={scope.target === null ? "Belum ada" : formatRupiah(scope.target)} icon={Goal} footer={scope.target === null ? "Atur di menu Target" : `Pencapaian ${percent(scope.achievement)}`} />
        <StatCard label="Keberhasilan" value={percent(scope.winRate)} icon={Percent} footer={`${scope.wonCount} Win dari ${scope.wonCount + scope.lostCount} closing`} />
        <StatCard label="Lost" value={scope.lostCount} unit="opportunity" icon={XCircle} tone="neutral" footer={`${scope.activitiesDone} aktivitas selesai`} />
      </div>

      <TableScroll as="section" label={`Laporan per sales ${periodLabel}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[1080px] text-sm">
          <caption className="px-4 pt-4 pb-2 text-left text-[19px] font-semibold">Per sales · {periodLabel}</caption>
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className={cn(TH, "px-4")}>Sales</th>
              <th className={cn(TH, "text-right")}>Target</th>
              <th className={cn(TH, "text-right")}>Win</th>
              <th className={TH}>Pencapaian</th>
              <th className={cn(TH, "text-right")}>Win</th>
              <th className={cn(TH, "text-right")}>Lost</th>
              <th className={cn(TH, "text-right")}>Keberhasilan</th>
              <th className={cn(TH, "text-right")}>Opp baru</th>
              <th className={cn(TH, "text-right")}>Aktivitas</th>
              <th className={cn(TH, "text-right")}>Pipeline saat ini</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {report.rows.map((row) => (
              <Row key={row.id} row={row} label={row.name} href={report.seesAll ? query({ sales: row.id }) : undefined} />
            ))}
            {report.seesAll && report.rows.length > 1 && <Row row={report.total} label="Total tim" strong />}
          </tbody>
        </table>
      </TableScroll>
      <p className="-mt-3 text-sm text-muted-foreground">
        Win = nilai & jumlah opportunity Win menurut tanggal closing. Keberhasilan = Win ÷ (Win + Lost) di periode ini. Target &quot;turunan&quot; = dari target
        tahunan ÷ 12 atau jumlah target bulanan. Pencapaian tim hanya menghitung Win sales yang punya target.
      </p>

      <MonthlyWinChart data={report.monthly} year={year} title={focusName ? `Win vs target · ${focusName}` : report.seesAll ? "Win vs target · seluruh tim" : "Win vs target"} />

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
