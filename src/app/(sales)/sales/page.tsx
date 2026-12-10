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
import { SALES_STAGE_LABEL } from "@/lib/sales";
import { listSalesOwners, seesAllSales } from "@/lib/services/portal";
import { activityFormOptions, listActivities } from "@/lib/services/sales-activity";
import { listOpportunities, summarizeOpportunities } from "@/lib/services/sales-opportunity";
import { pipelineByStage, salesReport } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { ActivityList } from "./aktivitas/activity-ui";
import { PipelineStageChart } from "./sales-charts";

export const metadata: Metadata = { title: "Portal Sales" };

/** Target progress (kuartal & tahun berjalan) beserta revenue-nya. */
function TargetCard({ title, revenue, target, achievement }: { title: string; revenue: number; target: number | null; achievement: number | null }) {
  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-5 shadow-card">
      <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{title}</p>
      <p className="text-2xl font-bold tabular-nums">{achievement === null ? "—" : `${achievement}%`}</p>
      <ProgressBar value={achievement ?? 0} tone={achievement !== null && achievement >= 100 ? "success" : "info"} label={title} />
      <p className="text-sm text-muted-foreground tabular-nums">
        Revenue {formatRupiah(revenue)} dari target {target === null ? "belum diatur" : formatRupiah(target)}
      </p>
    </div>
  );
}

/** Pilihan "Semua sales / Punya saya" (2026-12-10) untuk yang melihat data semua sales. */
function ScopeSwitch({ mine }: { mine: boolean }) {
  return (
    <nav aria-label="Data yang ditampilkan" className="inline-flex w-fit rounded-lg bg-muted p-1">
      {[
        { label: "Semua sales", href: "/sales", active: !mine },
        { label: "Punya saya", href: "/sales?lihat=saya", active: mine },
      ].map((item) => (
        <Link
          key={item.label}
          href={item.href}
          aria-current={item.active ? "page" : undefined}
          className={cn("rounded-md px-4 py-1.5 text-sm font-medium", item.active ? "bg-background shadow-sm" : "text-muted-foreground")}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Dashboard Portal Sales (2026-12-01): pencapaian target kuartal & tahun berjalan, ringkasan & pipeline per stage,
 * aktivitas hari ini, dan closing terdekat. Staf melihat datanya sendiri; Kepala Divisi Sales & Admin seluruh tim.
 * `?lihat=saya` (2026-12-10): yang melihat seluruh tim bisa menampilkan datanya sendiri saja (hanya bila ia akun Sales).
 */
export default async function SalesDashboardPage({ searchParams }: { searchParams: Promise<{ lihat?: string }> }) {
  const user = await requireSalesPortal();
  const [{ lihat }, seeAll, owners] = await Promise.all([searchParams, seesAllSales(prisma, user), listSalesOwners(prisma)]);
  const canSwitch = seeAll && owners.some((owner) => owner.id === user.id);
  const mine = canSwitch && lihat === "saya";
  const reportIds = mine ? [user.id] : [];
  const today = toJakartaIsoDate();
  const year = Number(today.slice(0, 4));
  const quarter = Math.ceil(Number(today.slice(5, 7)) / 3);
  const [allRows, allActivities, activityOptions, stages, quarterReport, yearReport] = await Promise.all([
    listOpportunities(prisma, user),
    listActivities(prisma, user),
    activityFormOptions(prisma, user),
    pipelineByStage(prisma, user, { onlyMine: mine }),
    salesReport(prisma, user, year, { kind: "quarter", quarter }, reportIds),
    salesReport(prisma, user, year, { kind: "year" }, reportIds),
  ]);
  const rows = mine ? allRows.filter((row) => row.ownerId === user.id) : allRows;
  const activities = mine ? allActivities.filter((activity) => activity.ownerId === user.id) : allActivities;
  // Kartu target: revenue dibandingkan dengan target (tim: hanya revenue sales yang punya target), sama dengan Laporan.
  const targetScope = (report: typeof quarterReport) =>
    report.rows.length > 1
      ? { revenue: report.total.targetedRevenue, target: report.total.target, achievement: report.total.achievement }
      : { revenue: report.rows[0]?.revenue ?? 0, target: report.rows[0]?.target ?? null, achievement: report.rows[0]?.achievement ?? null };
  const quarterScope = targetScope(quarterReport);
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

      {canSwitch && <ScopeSwitch mine={mine} />}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Pipeline (Pending)" value={formatRupiah(summary.pendingAmount)} icon={Handshake} footer={`${summary.pendingCount} opportunity berjalan`} />
        <StatCard label="Forecast tertimbang" value={formatRupiah(summary.weightedAmount)} icon={Target} footer="Nilai × win rate stage" />
        <StatCard
          label={`Nilai PO Win ${year}`}
          value={formatRupiah(summary.wonAmount)}
          icon={Trophy}
          tone="success"
          footer={summary.winRate === null ? `${summary.wonCount} Win` : `${summary.wonCount} Win · ${summary.winRate}% Win`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="grid content-start gap-4">
          <TargetCard title={`Target Q${quarter} ${year}`} revenue={quarterScope.revenue} target={quarterScope.target} achievement={quarterScope.achievement} />
          <TargetCard title={`Target tahun ${year}`} revenue={yearScope.revenue} target={yearScope.target} achievement={yearScope.achievement} />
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
