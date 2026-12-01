import { Contact, Handshake, Plus, Target, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDate, formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { SALES_STAGE_LABEL } from "@/lib/sales";
import { activityFormOptions, listActivities } from "@/lib/services/sales-activity";
import { listOpportunities, summarizeOpportunities } from "@/lib/services/sales-opportunity";
import { cn } from "@/lib/utils";
import { ActivityList } from "./aktivitas/activity-ui";

export const metadata: Metadata = { title: "Portal Sales" };

/**
 * Dashboard Portal Sales (2026-12-01): ringkasan pipeline & closing terdekat. Dashboard pipeline lengkap, target, dan
 * laporan hasil penjualan menyusul di Tahap 5.
 */
export default async function SalesDashboardPage() {
  const user = await requireSalesPortal();
  const today = toJakartaIsoDate();
  const year = Number(today.slice(0, 4));
  const [rows, activities, activityOptions] = await Promise.all([listOpportunities(prisma, user), listActivities(prisma, user), activityFormOptions(prisma, user)]);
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
                      <span className="block truncate font-semibold">{row.name}</span>
                      <span className="text-sm text-muted-foreground">
                        {row.customer.name} · {SALES_STAGE_LABEL[row.stage]} {row.probability}%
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
