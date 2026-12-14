"use client";

import { ChevronDown } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { JobGoods, JobTimer } from "@/components/engineer/job-goods";
import { JobLoans } from "@/components/engineer/job-loans";
import { JobSteps, StepTrack } from "@/components/engineer/job-steps";
import { FilterPills } from "@/components/shared/filter-pills";
import { StatusBadge } from "@/components/shared/status-badge";
import { daysAgoLabel, ENGINEER_JOB_TYPE_LABEL } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import type { TrackedJob } from "@/lib/services/engineer-dashboard";
import { cn } from "@/lib/utils";

const ALL = "semua";

const LEGEND = [
  { label: "Selesai", className: "bg-brand" },
  { label: "Sedang dikerjakan", className: "bg-brand-mid" },
  { label: "Dilewati", className: "bg-edge" },
  { label: "Belum", className: "bg-line" },
];

/** Semua pekerjaan berjalan dengan posisi langkahnya; baris dibuka = isi tiap langkah (tanggal, pengisi, catatan, file). */
export function JobTracker({ jobs, showEngineers }: { jobs: TrackedJob[]; showEngineers: boolean }) {
  const [engineer, setEngineer] = useState(ALL);
  const people = [...new Map(jobs.flatMap((job) => job.engineers.map((item) => [item.id, item.name] as const)))].sort((a, b) => a[1].localeCompare(b[1], "id"));
  // Engineer terpilih tidak lagi memegang pekerjaan → kembali ke Semua.
  const active = people.some(([id]) => id === engineer) ? engineer : ALL;
  const held = (id: string) => jobs.filter((job) => job.engineers.some((item) => item.id === id));
  const rows = active === ALL ? jobs : held(active);

  return (
    <section className="rounded-2xl bg-card p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Pekerjaan berjalan</h2>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2">
          {LEGEND.map((item) => (
            <li key={item.label} className="flex items-center gap-2">
              <span className={cn("size-3 rounded-[3px]", item.className)} aria-hidden /> {item.label}
            </li>
          ))}
        </ul>
      </div>

      {showEngineers && people.length > 1 && (
        <FilterPills
          label="Engineer"
          className="mt-4"
          value={active}
          onChange={setEngineer}
          options={[{ value: ALL, label: "Semua", count: jobs.length }, ...people.map(([id, name]) => ({ value: id, label: name, count: held(id).length }))]}
        />
      )}

      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">Tidak ada pekerjaan yang berjalan.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {rows.map((job) => (
            <li key={job.id}>
              <details className="group rounded-xl border border-border">
                <summary className="grid cursor-pointer list-none gap-x-6 gap-y-3 rounded-xl px-4 py-3.5 hover:bg-panel lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,1fr)_auto] lg:items-center">
                  <span className="min-w-0">
                    <span className="block font-semibold break-words">
                      {ENGINEER_JOB_TYPE_LABEL[job.type]} · {job.title}
                    </span>
                    <span className="block text-sm text-muted-foreground">
                      {[showEngineers && job.engineers.map((item) => item.name).join(", "), `Sales ${job.salesName}`].filter(Boolean).join(" · ")}
                    </span>
                    {job.goods && (
                      <StatusBadge variant={job.goods.variant} className="mt-1.5">
                        {job.goods.label}
                      </StatusBadge>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-col gap-1.5">
                    <StepTrack steps={job.steps} currentStepId={job.currentStepId} />
                    <span className="text-sm">
                      {job.currentStepLabel ?? "Tinggal diselesaikan"}
                      <span className="text-muted-foreground tabular-nums">
                        {" "}
                        · {job.closedSteps}/{job.steps.length} langkah
                      </span>
                    </span>
                  </span>
                  <span className="text-sm">
                    <span className={cn("block", job.late && "font-semibold text-danger")}>
                      {job.targetDate ? `Target ${formatDate(`${job.targetDate}T00:00:00Z`, "short")}` : "Tanpa target"}
                      {job.late && `, lewat ${job.lateDays} hari`}
                    </span>
                    <JobTimer dueDate={job.dueDate} dueLeft={job.dueLeft} className="block" />
                    <span className={cn("block text-muted-foreground", job.stale && "font-semibold text-warning")}>Terakhir diisi {daysAgoLabel(job.idleDays)}</span>
                  </span>
                  <ChevronDown className="hidden size-4 text-ink-3 transition-transform group-open:rotate-180 lg:block" aria-hidden />
                </summary>
                <div className="flex flex-col gap-4 border-t border-border px-4 py-4 text-sm">
                  <div>
                    <p className="font-semibold">Kebutuhan</p>
                    <p className="mt-0.5 break-words whitespace-pre-line text-ink-2">{job.need}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      <span className="font-mono">{job.number}</span> · diminta {job.requestedByName}, {daysAgoLabel(job.ageDays)}
                    </p>
                  </div>
                  {job.goods && (
                    <div>
                      <p className="font-semibold">Barang</p>
                      <JobGoods job={job} className="mt-2" />
                    </div>
                  )}
                  <JobSteps steps={job.steps} currentStepId={job.currentStepId} />
                  {job.loans.length > 0 && (
                    <div>
                      <p className="font-semibold">Unit Demo</p>
                      <JobLoans loans={job.loans} className="mt-1" />
                    </div>
                  )}
                  <div className="flex flex-wrap justify-end gap-x-5 gap-y-2">
                    <Link href={`/engineer/opportunity/${job.opportunity.id}`} className="text-sm font-semibold text-brand hover:underline">
                      Semua pekerjaan opportunity ini
                    </Link>
                    <Link href={`/engineer/pekerjaan/${job.id}`} className="text-sm font-semibold text-brand hover:underline">
                      Buka pekerjaan
                    </Link>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
