import { Contact, Handshake, Plus, Target, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatCard } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDate, formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { MONTH_LONG, SALES_STAGE_LABEL } from "@/lib/sales";
import { activityFormOptions, listActivities } from "@/lib/services/sales-activity";
import { listOpportunities, summarizeOpportunities } from "@/lib/services/sales-opportunity";
import { pipelineByStage, salesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { ActivityList } from "./aktivitas/activity-ui";
import { PipelineStageChart } from "./sales-charts";

export const metadata: Metadata = { title: "Portal Sales" };

/** Target progress (bulan & tahun berjalan) beserta Win-nya. */
function TargetCard({ title, won, target, achievement }: { title: string; won: number; target: number | null; achievement: number | null }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-5 shadow-card">
      <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{title}</p>
      <p className="text-2xl font-bold tabular-nums">{achievement === null ? "—" : `${achievement}%`}</p>
      <ProgressBar value={achievement ?? 0} tone={achievement !== null && achievement >= 100 ? "success" : "info"} label={title} />
      <p className="text-sm text-muted-foreground tabular-nums">
        Win {formatRupiah(won)} dari target {target === null ? "belum diatur" : formatRupiah(target)}
      </p>
    </div>
  );
}

/**
 * Dashboard Portal Sales (2026-12-01): pencapaian target bulan & tahun berjalan, ringkasan & pipeline per stage,
 * aktivitas hari ini, dan closing terdekat. Staf melihat datanya sendiri; Kepala Divisi Sales & Admin seluruh tim.
 */
export default async function SalesDashboardPage() {
  const user = await requireSalesPortal();
  const today = toJakartaIsoDate();
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const [rows, activities, activityOptions, stages, monthReport, yearReport] = await Promise.all([
    listOpportunities(prisma, user),
    listActivities(prisma, user),
    activityFormOptions(prisma, user),
    pipelineByStage(prisma, user),
    salesReport(prisma, user, year, { kind: "month", month }),
    salesReport(prisma, user, year, { kind: "year" }),
  ]);
  // Kartu target: Win dibandingkan dengan target (tim: hanya Win sales yang punya target).
  const targetScope = (report: typeof monthReport) =>
    report.seesAll
      ? { won: report.total.targetedWonAmount, target: report.total.target, achievement: report.total.achievement }
      : { won: report.rows[0]?.wonAmount ?? 0, target: report.rows[0]?.target ?? null, achievement: report.rows[0]?.achievement ?? null };
  const monthScope = targetScope(monthReport);
  const yearScope = targetScope(yearReport);
  // Rencana yang terlambat atau dijadwalkan hari ini (sudah urut: terlambat paling atas).
  const todayActivities = activities.filter((a) => a.status === "PLANNED" && a.date <= today).slice(0, 8);
  const summary = summarizeOpportunities(rows, year);
  const upcoming = rows
    .filter((row) => row.status === "PENDING")
    .sort((a, b) => a.expectedCloseDate.localeCompare(b.expectedCloseDate))
    .slice(0, 6);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Portal Sales"
        description={`Selamat datang, ${user.name}. Pipeline opportunity, aktivitas, dan target penjualan Anda ada di sini.`}
        breadcrumbs={[{ label: "Portal Sales" }, { label: "Dashboard" }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "lg" })}>
              Ke Dashboard Umum
            </Link>
            <Link href="/sales/contact" className={buttonVariants({ variant: "outline", size: "lg" })}>
              <Contact aria-hidden /> Contact
            </Link>
            <Link href="/sales/opportunity/baru" className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden /> Opportunity
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Pipeline (Pending)" value={formatRupiah(summary.pendingAmount)} icon={Handshake} footer={`${summary.pendingCount} opportunity berjalan`} />
        <StatCard label="Forecast tertimbang" value={formatRupiah(summary.weightedAmount)} icon={Target} footer="Nilai × win rate stage" />
        <StatCard
          label={`Win ${year}`}
          value={formatRupiah(summary.wonAmount)}
          icon={Trophy}
          tone="success"
          footer={summary.winRate === null ? `${summary.wonCount} Win` : `${summary.wonCount} Win · keberhasilan ${summary.winRate}%`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="grid content-start gap-4">
          <TargetCard title={`Target ${MONTH_LONG[month - 1]} ${year}`} won={monthScope.won} target={monthScope.target} achievement={monthScope.achievement} />
          <TargetCard title={`Target tahun ${year}`} won={yearScope.won} target={yearScope.target} achievement={yearScope.achievement} />
          <Link href="/sales/laporan" className="text-sm font-semibold text-brand hover:underline">
            Lihat laporan penjualan
          </Link>
        </div>
        <PipelineStageChart data={stages} />
      </div>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold">Aktivitas hari ini & terlambat</h2>
          <Link href="/sales/aktivitas" className="text-sm font-semibold text-brand hover:underline">
            Semua aktivitas
          </Link>
        </div>
        <ActivityList rows={todayActivities} options={activityOptions} emptyText="Tidak ada rencana aktivitas hari ini." />
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold">Closing terdekat</h2>
          <Link href="/sales/opportunity" className="text-sm font-semibold text-brand hover:underline">
            Semua opportunity
          </Link>
        </div>
        {upcoming.length === 0 ? (
          <EmptyState look="card" icon={Handshake} title="Belum ada opportunity berjalan" description="Tambahkan lewat tombol Opportunity di atas." />
        ) : (
          <ul className="divide-y divide-border rounded-2xl bg-card shadow-card">
            {upcoming.map((row) => {
              const overdue = row.expectedCloseDate < today;
              return (
                <li key={row.id}>
                  <Link href={`/sales/opportunity/${row.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-panel">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{row.title}</span>
                      <span className="text-sm text-muted-foreground">
                        {SALES_STAGE_LABEL[row.stage]} {row.probability}%
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold tabular-nums">{formatRupiah(row.amount)}</span>
                      <span className={cn("text-xs", overdue ? "font-semibold text-danger" : "text-muted-foreground")}>
                        {overdue ? "Lewat perkiraan " : "Perkiraan "}
                        {formatDate(`${row.expectedCloseDate}T00:00:00Z`, "short")}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
