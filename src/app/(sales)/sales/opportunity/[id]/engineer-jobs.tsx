import { ChevronDown } from "lucide-react";
import { CancelJobDialog } from "@/components/engineer/cancel-job-dialog";
import { JobGoods, JobTimer } from "@/components/engineer/job-goods";
import { JobSteps } from "@/components/engineer/job-steps";
import { StatusBadge } from "@/components/shared/status-badge";
import type { SalesOpportunityStatus, SalesStage } from "@/generated/prisma/enums";
import {
  blockedJobTypes,
  ENGINEER_JOB_TYPE_LABEL,
  ENGINEER_START_STAGE,
  engineerJobBadge,
  implementationWaitMessage,
  isOpenJob,
  requestableJobTypes,
  teamText,
} from "@/lib/engineer";
import { formatDate, formatDateTime } from "@/lib/format";
import { SALES_STAGE_LABEL } from "@/lib/sales";
import type { EngineerJobView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";
import { cancelEngineerJobAction } from "../actions";
import { RequestEngineerDialog } from "./request-engineer-dialog";

/**
 * Pekerjaan engineer di detail opportunity (2026-12-11): Sales meminta bantuan, memantau langkahnya, dan membaca hasilnya.
 * Presales diminta selama Pending, Implementation setelah Win. Tender / PoC yang gagal tampil sebagai pesan di atas daftar
 * selama opportunity masih Pending dan jenis itu belum diminta lagi; Sales sendiri yang memutuskan Lost.
 */
export function EngineerJobs({
  opportunityId,
  stage,
  status,
  jobs,
}: {
  opportunityId: string;
  stage: SalesStage;
  status: SalesOpportunityStatus;
  jobs: EngineerJobView[];
}) {
  const running = jobs.filter((job) => isOpenJob(job.status));
  const blocked = blockedJobTypes(running.map((job) => job.type));
  const requestable = requestableJobTypes(stage, status);
  const available = requestable.filter((type) => !blocked.has(type));
  // Implementation menunggu PoC / Tender yang masih berjalan (2026-12-21): sebutkan yang ditunggu, kecuali Implementation-nya sudah berjalan.
  const implementationWait =
    requestable.includes("IMPLEMENTATION") && !running.some((job) => job.type === "IMPLEMENTATION") ? implementationWaitMessage(running) : null;
  // `jobs` urut dari yang paling lama diminta.
  const failures = status === "PENDING" ? jobs.filter((job, index) => job.result === "FAILED" && !jobs.slice(index + 1).some((later) => later.type === job.type)) : [];

  return (
    <section id="pekerjaan-engineer" className="scroll-mt-24 rounded-2xl bg-card p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-[19px] font-semibold">Pekerjaan Engineer</h2>
        {available.length > 0 && <RequestEngineerDialog opportunityId={opportunityId} types={available} />}
      </div>
      {implementationWait && <p className="mt-1 text-sm text-muted-foreground">{implementationWait}.</p>}

      {failures.map((job) => (
        <div key={job.id} role="status" className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-sm">
          <p className="font-semibold text-danger">
            {ENGINEER_JOB_TYPE_LABEL[job.type]}: {job.outcome}
          </p>
          <p className="mt-1 break-words whitespace-pre-line text-ink">{job.conclusion}</p>
          <p className="mt-1 text-xs text-ink-2">
            {job.completedByName}
            {job.completedAt && ` · ${formatDateTime(job.completedAt)}`} · Tandai Lost bila opportunity ini tidak dilanjutkan.
          </p>
        </div>
      ))}

      {jobs.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">
          {status === "PENDING" && requestable.length === 0 ? `Bisa diminta mulai stage ${SALES_STAGE_LABEL[ENGINEER_START_STAGE]}.` : "Belum ada pekerjaan engineer."}
        </p>
      ) : (
        <ul className="mt-4 flex flex-col gap-3">
          {jobs.map((job) => {
            const typeLabel = ENGINEER_JOB_TYPE_LABEL[job.type];
            const badge = engineerJobBadge(job.type, job.status, job.result);
            return (
              <li key={job.id}>
                <details className="group rounded-xl border border-border">
                  <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-3 hover:bg-panel">
                    <span className="font-semibold">{typeLabel}</span>
                    <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                    {job.goods && isOpenJob(job.status) && <StatusBadge variant={job.goods.variant}>{job.goods.label}</StatusBadge>}
                    <span className={cn("min-w-0 flex-1 text-sm text-muted-foreground", job.late && "text-danger")}>
                      {[
                        teamText(job.engineers),
                        job.result === "FAILED" ? job.outcome : job.status !== "CANCELLED" && `${job.closedSteps}/${job.steps.length} langkah`,
                        job.currentStepLabel,
                        job.targetDate && `Target ${formatDate(`${job.targetDate}T00:00:00Z`, "short")}${job.late ? " (lewat)" : ""}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {isOpenJob(job.status) && <JobTimer dueDate={job.dueDate} dueLeft={job.dueLeft} className="block" />}
                    </span>
                    <ChevronDown className="size-4 shrink-0 text-ink-3 transition-transform group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="flex flex-col gap-4 border-t border-border px-4 py-4 text-sm">
                    {job.conclusion && (
                      <div>
                        <p className="font-semibold">{job.result === "FAILED" ? "Alasan" : "Kesimpulan"}</p>
                        <p className="mt-0.5 break-words whitespace-pre-line">{job.conclusion}</p>
                      </div>
                    )}
                    {job.cancelReason && (
                      <div>
                        <p className="font-semibold">Alasan dibatalkan</p>
                        <p className="mt-0.5 break-words">{job.cancelReason}</p>
                      </div>
                    )}
                    <div>
                      <p className="font-semibold">Kebutuhan</p>
                      <p className="mt-0.5 break-words whitespace-pre-line text-ink-2">{job.need}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        <span className="font-mono">{job.number}</span> · diminta {job.requestedByName}
                      </p>
                    </div>
                    {job.goods && (
                      <div>
                        <p className="font-semibold">Barang</p>
                        <JobGoods job={job} className="mt-2" />
                      </div>
                    )}
                    <JobSteps steps={job.steps} currentStepId={job.currentStepId} />
                    {isOpenJob(job.status) && (
                      <div className="flex justify-end">
                        <CancelJobDialog jobId={job.id} label={typeLabel} action={cancelEngineerJobAction} size="sm" />
                      </div>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
