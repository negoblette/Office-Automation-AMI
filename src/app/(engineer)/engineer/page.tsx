import { AlarmClock, BellOff, HardHat, UserPlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { JobEventList } from "@/components/engineer/job-events";
import { PageHeader } from "@/components/shared/page-header";
import { QuerySelect } from "@/components/shared/query-select";
import { STAT_GRID, StatCard } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { daysAgoLabel, ENGINEER_JOB_TYPE_LABEL } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import { getEngineerDashboard, STALE_DAYS, type TrackedJob } from "@/lib/services/engineer-dashboard";
import { cn } from "@/lib/utils";
import { FailureChart, MonthlyChart, PositionChart, WorkloadChart } from "./engineer-charts";
import { JobTracker } from "./job-tracker";
import { AssignDialog } from "./pekerjaan/[id]/job-controls";

export const metadata: Metadata = { title: "Dashboard Engineer" };

/** Permintaan Sales yang belum ada engineer-nya, bisa langsung ditunjuk dari sini. */
function WaitingList({ jobs, engineers }: { jobs: TrackedJob[]; engineers: { id: string; name: string }[] }) {
  const options = engineers.map((engineer) => ({ value: engineer.id, label: engineer.name }));
  return (
    <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
      <h2 className="text-[19px] font-semibold">Menunggu ditunjuk</h2>
      <ul className="mt-2 divide-y divide-border">
        {jobs.map((job) => (
          <li key={job.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 py-3.5 last:pb-0">
            <div className="min-w-56 flex-1">
              <Link href={`/engineer/pekerjaan/${job.id}`} className="font-semibold hover:underline">
                {ENGINEER_JOB_TYPE_LABEL[job.type]} · {job.title}
              </Link>
              <p className="line-clamp-2 text-sm break-words text-ink-2">{job.need}</p>
              <p className={cn("text-xs text-muted-foreground", job.late && "font-semibold text-danger")}>
                {[
                  `Diminta ${job.requestedByName}, ${daysAgoLabel(job.ageDays)}`,
                  job.targetDate && `Target ${formatDate(`${job.targetDate}T00:00:00Z`, "short")}${job.late ? ` (lewat ${job.lateDays} hari)` : ""}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            </div>
            <AssignDialog jobId={job.id} engineers={options} assignedIds={[]} picId={null} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const ratio = ({ passed, total }: { passed: number; total: number }) => (total === 0 ? "—" : `${passed}/${total}`);

/**
 * Dashboard Portal Engineer (2026-12-11). Kepala Divisi Engineer & Admin: semua pekerjaan, beban tiap engineer, posisi
 * pekerjaan, dan rekap per tahun. Engineer lain: pekerjaannya sendiri.
 */
export default async function EngineerDashboardPage({ searchParams }: { searchParams: Promise<{ tahun?: string }> }) {
  const user = await requireEngineerPortal();
  const { tahun } = await searchParams;
  const data = await getEngineerDashboard(prisma, user, Number(tahun) || undefined);
  const { summary, year } = data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Dashboard Engineer"
        breadcrumbs={[{ label: "Portal Engineer" }, { label: "Dashboard" }]}
        actions={
          <Link href="/engineer/pekerjaan" className={buttonVariants({ variant: "outline", size: "lg" })}>
            Semua pekerjaan
          </Link>
        }
      />

      <div className={cn(STAT_GRID, data.isLead ? "lg:grid-cols-4" : "sm:grid-cols-3")}>
        {data.isLead && (
          <StatCard
            label="Menunggu ditunjuk"
            value={data.waiting.length}
            icon={UserPlus}
            tone={data.waiting.length ? "warning" : "neutral"}
            footer={data.waiting.length ? `Terlama ${daysAgoLabel(data.waiting[0].ageDays)}` : "Tidak ada antrian"}
          />
        )}
        <StatCard label="Berjalan" value={data.running.length} icon={HardHat} footer="Pekerjaan" />
        <StatCard label="Lewat target" value={data.lateCount} icon={AlarmClock} tone={data.lateCount ? "danger" : "neutral"} footer={`Dari ${data.running.length} berjalan`} />
        <StatCard label="Tanpa kabar" value={data.staleCount} icon={BellOff} tone={data.staleCount ? "warning" : "neutral"} footer={`Tidak diisi ${STALE_DAYS} hari atau lebih`} />
      </div>

      {data.isLead && data.waiting.length > 0 && <WaitingList jobs={data.waiting} engineers={data.engineers} />}

      {data.isLead && (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <WorkloadChart rows={data.workload} year={year} />
          <PositionChart groups={data.positions} />
        </div>
      )}

      <JobTracker jobs={data.running} showEngineers={data.isLead} />

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-[21px] leading-tight font-extrabold tracking-[-0.025em] text-ink">Rekap {year}</h2>
          {data.years.length > 1 && (
            <QuerySelect label="Tahun" param="tahun" value={String(year)} options={data.years.map((value) => ({ value: String(value), label: String(value) }))} />
          )}
        </div>
        <div className={cn(STAT_GRID, "lg:grid-cols-4")}>
          <StatCard label="Selesai" value={summary.finishedCount} footer={`${summary.cancelledCount} dibatalkan`} />
          <StatCard
            label="Rata-rata presales"
            value={summary.averageDays.presales ?? "—"}
            unit={summary.averageDays.presales === null ? undefined : "hari"}
            footer={`Implementation ${summary.averageDays.implementation === null ? "—" : `${summary.averageDays.implementation} hari`}`}
          />
          <StatCard label="Tender lolos teknis" value={ratio(summary.tender)} footer={`${summary.tender.total - summary.tender.passed} gagal`} />
          <StatCard label="PoC berhasil" value={ratio(summary.poc)} footer={`${summary.poc.total - summary.poc.passed} tidak berhasil`} />
        </div>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <MonthlyChart months={summary.months} year={year} />
          <FailureChart rows={summary.failures} year={year} />
        </div>
      </section>

      {data.recent.length > 0 && (
        <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
          <h2 className="mb-3 text-[19px] font-semibold">Aktivitas terbaru</h2>
          <JobEventList events={data.recent.map(({ jobId, jobTitle, ...event }) => ({ ...event, job: { id: jobId, title: jobTitle } }))} />
        </section>
      )}
    </div>
  );
}
