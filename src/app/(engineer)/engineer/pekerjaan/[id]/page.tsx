import { Boxes } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RowActions } from "@/app/(main)/approval/approval-tables";
import { CancelJobDialog } from "@/components/engineer/cancel-job-dialog";
import { JobEventList } from "@/components/engineer/job-events";
import { GoodsFacts } from "@/components/engineer/job-goods";
import { JobLoans } from "@/components/engineer/job-loans";
import { JobSteps } from "@/components/engineer/job-steps";
import { ApprovalStepper } from "@/components/shared/approval-stepper";
import { OrderItemsTable, OrderReceiptList } from "@/components/shared/order-goods-detail";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import {
  canBorrowUnits,
  closesJob,
  completionBlocker,
  ENGINEER_JOB_TYPE_LABEL,
  engineerJobBadge,
  hasJobResult,
  isBlankStep,
  isOpenJob,
  isWorkableJob,
  POC_HANDOVER_CODE,
} from "@/lib/engineer";
import { formatDate, formatDateTime } from "@/lib/format";
import { OPPORTUNITY_STATUS_LABEL, opportunityTitle, SALES_STAGE_LABEL } from "@/lib/sales";
import { getApprovalForEntity, getApprovalTimeline } from "@/lib/services/approval-queries";
import { jobEvents } from "@/lib/services/engineer-dashboard";
import { getEngineerJob } from "@/lib/services/engineer-job";
import { leadsEngineers, listEngineers } from "@/lib/services/portal";
import { FEATURES, inventoryEnabled } from "@/lib/features";
import { cn } from "@/lib/utils";
import { cancelJobFromEngineerAction } from "../../actions";
import { AssignDialog, CompleteDialog, FailDialog, ReopenButton, RestoreButton, ScheduleDialog, SkipButton, StepDialog } from "./job-controls";

export const metadata: Metadata = { title: "Detail Pekerjaan" };

const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";

function Info({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}

export default async function EngineerJobPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireEngineerPortal();
  const { id } = await params;
  const job = await getEngineerJob(prisma, user, id);
  if (!job) notFound();
  const { opportunity } = job;
  const isLead = await leadsEngineers(prisma, user);
  const open = isOpenJob(job.status);
  const workable = isWorkableJob(job.status);
  const typeLabel = ENGINEER_JOB_TYPE_LABEL[job.type];
  const badge = engineerJobBadge(job.type, job.status, job.result);
  const blocker = completionBlocker(job.steps);
  // Selesaikan / Gagal hanya PIC, Kepala Divisi Engineer, atau Admin (2026-12-21); anggota tim lain tetap mengisi langkah.
  const canClose = workable && closesJob(user.id, { picId: job.picId, engineerIds: job.engineers.map((engineer) => engineer.id) }, isLead);
  // Pinjam unit demo dari sini ditahan (2026-12-18, `FEATURES.engineerDemoLoan`): urusan Sales lewat menu Inventaris.
  const canBorrow = FEATURES.engineerDemoLoan && inventoryEnabled(user) && canBorrowUnits(job.status, job.steps);
  const { goods } = job;
  // Implementation: barang fisiknya sudah tampil di bagian Barang, sisanya lisensi & jasa.
  const otherItems = goods ? opportunity.items.filter((item) => !item.physical) : opportunity.items;
  const canSchedule = workable && goods !== null && goods.arrival.status !== "PENDING" && [goods.delivery, goods.installation].some((step) => step.status === "PENDING");
  // Engineer yang sudah ditunjuk tetap ada di pilihan walau akunnya sudah bukan divisi Engineer.
  const engineerOptions =
    isLead && open
      ? [...new Map([...(await listEngineers(prisma)), ...job.engineers].map((engineer) => [engineer.id, { value: engineer.id, label: engineer.name }])).values()]
      : [];
  // Pemeriksaan sebelum Selesai (2026-12-14): tombol Setujui / Kembalikan untuk pemeriksanya, alurnya untuk semua yang melihat.
  const [reviewRow, review] = await Promise.all([
    job.status === "REVIEW" ? getApprovalForEntity(prisma, "ENGINEER_JOB", job.id, user) : null,
    ["REVIEW", "IN_PROGRESS", "DONE"].includes(job.status) ? getApprovalTimeline(prisma, "ENGINEER_JOB", job.id) : null,
  ]);
  // Rincian PoC asal Handover: hanya langkah yang dikerjakan (selesai / gagal), file tampil bila ada.
  const handoverSource = job.handoverSource && {
    ...job.handoverSource,
    steps: job.handoverSource.steps.filter((step) => step.status === "DONE" || step.status === "FAILED"),
  };
  const returned = job.status === "IN_PROGRESS" ? review?.steps.find((step) => step.status === "REJECTED") : undefined;
  const reviewedBy = job.status === "DONE" ? review?.steps.findLast((step) => step.status === "APPROVED") : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`${typeLabel}: ${opportunityTitle(opportunity.customerName, opportunity.name)}`}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{job.number}</span>
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
          </span>
        }
        breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Pekerjaan", href: "/engineer/pekerjaan" }, { label: job.number }]}
        actions={
          <>
            {reviewRow && <RowActions row={reviewRow} />}
            {canClose && !blocker && <CompleteDialog jobId={job.id} type={job.type} steps={job.steps} conclusion={job.conclusion} />}
            {canClose && hasJobResult(job.type) && <FailDialog jobId={job.id} type={job.type} steps={job.steps} reason={job.conclusion} />}
            {isLead && open && (
              <AssignDialog jobId={job.id} engineers={engineerOptions} assignedIds={job.engineers.map((engineer) => engineer.id)} picId={job.picId} />
            )}
            {isLead && open && <CancelJobDialog jobId={job.id} label={typeLabel} action={cancelJobFromEngineerAction} />}
            {isLead && job.status === "DONE" && opportunity.status !== "LOST" && <ReopenButton jobId={job.id} />}
          </>
        }
      />

      {job.status === "DONE" && (
        <section className={CARD}>
          <h2 className={cn("text-[19px] font-semibold", job.result === "FAILED" && "text-danger")}>{job.outcome ?? "Kesimpulan"}</h2>
          <p className="mt-2 text-sm break-words whitespace-pre-line">{job.conclusion}</p>
          {job.completedAt && (
            <p className="mt-2 text-xs text-muted-foreground">
              Ditutup {formatDateTime(job.completedAt)} oleh {job.completedByName}
              {reviewedBy?.actedBy && ` · diperiksa ${reviewedBy.actedBy}`}
            </p>
          )}
        </section>
      )}
      {job.status === "REVIEW" && (
        <section className={CARD}>
          <h2 className={cn("text-[19px] font-semibold", job.result === "FAILED" && "text-danger")}>{job.outcome ? `Diajukan: ${job.outcome}` : "Diajukan selesai"}</h2>
          <p className="mt-2 text-sm break-words whitespace-pre-line">{job.conclusion}</p>
          {job.submittedAt && (
            <p className="mt-2 text-xs text-muted-foreground">
              Diajukan {formatDateTime(job.submittedAt)} oleh {job.completedByName}. Sales diberi tahu setelah diperiksa.
            </p>
          )}
          {review && review.steps.length > 0 && <ApprovalStepper steps={review.steps} requestStatus="PENDING" className="mt-4" />}
        </section>
      )}
      {returned && (
        <section role="status" className="rounded-2xl bg-danger-soft px-5 py-4 text-sm">
          <p className="font-semibold text-danger">
            Dikembalikan {returned.actedBy}
            {returned.actedAt && ` · ${formatDateTime(returned.actedAt)}`}
          </p>
          <p className="mt-1 break-words whitespace-pre-line text-ink">{returned.note}</p>
          <p className="mt-1 text-xs text-ink-2">Perbaiki sesuai catatan, lalu Selesaikan lagi.</p>
        </section>
      )}
      {job.status === "CANCELLED" && (
        <section className={CARD}>
          <h2 className="text-[19px] font-semibold">Dibatalkan</h2>
          <p className="mt-2 text-sm break-words">{job.cancelReason}</p>
        </section>
      )}

      <section className={CARD}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          <Info label="Kebutuhan" className="sm:col-span-2 lg:col-span-3">
            <span className="whitespace-pre-line">{job.need}</span>
          </Info>
          <Info label="PIC">{job.picName ?? "Belum ditunjuk"}</Info>
          <Info label="Tim">{job.engineers.map((engineer) => engineer.name).join(", ") || "Belum ditunjuk"}</Info>
          <Info label="Target">
            <span className={cn(job.late && "text-danger")}>
              {job.targetDate ? formatDate(`${job.targetDate}T00:00:00Z`) : "—"}
              {job.late && " (lewat target)"}
            </span>
          </Info>
          <Info label="Diminta">
            {formatDateTime(job.createdAt)} oleh {job.requestedByName}
          </Info>
          <Info label="Customer">{opportunity.customerName}</Info>
          <Info label="Contact">
            {opportunity.contact ? (
              <>
                {[opportunity.contact.fullName, opportunity.contact.position].filter(Boolean).join(" – ")}
                {(opportunity.contact.phone || opportunity.contact.email) && (
                  <span className="block font-normal text-muted-foreground">{[opportunity.contact.phone, opportunity.contact.email].filter(Boolean).join(" · ")}</span>
                )}
              </>
            ) : (
              "—"
            )}
          </Info>
          <Info label="Sales">{opportunity.ownerName}</Info>
          <Info label="Opportunity">
            <Link href={`/engineer/opportunity/${opportunity.id}`} className="font-mono text-brand underline-offset-4 hover:underline">
              {opportunity.number}
            </Link>
            <span className="block font-normal text-muted-foreground">Lihat semua pekerjaan engineer di opportunity ini</span>
          </Info>
          <Info label="Stage Sales">{opportunity.status === "PENDING" ? SALES_STAGE_LABEL[opportunity.stage] : OPPORTUNITY_STATUS_LABEL[opportunity.status]}</Info>
        </dl>
      </section>

      {goods && (
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-[19px] font-semibold">Barang</h2>
              <StatusBadge variant={goods.variant}>{goods.label}</StatusBadge>
            </div>
            {canSchedule && <ScheduleDialog jobId={job.id} goods={goods} />}
          </div>
          <GoodsFacts job={job} className="mt-4" />
          <OrderItemsTable ordered={opportunity.items.filter((item) => item.physical)} receipts={goods.receipts} className="mt-4" />
          {goods.receipts.length > 0 && (
            <>
              <h3 className="mt-6 mb-3 font-semibold">Penerimaan</h3>
              <OrderReceiptList detailed receipts={goods.receipts} />
            </>
          )}
          {job.goodsHistory.length > 0 && (
            <>
              <h3 className="mt-6 mb-3 font-semibold">Riwayat barang</h3>
              <JobEventList events={job.goodsHistory} />
            </>
          )}
        </section>
      )}

      <section className={CARD}>
        <h2 className="text-[19px] font-semibold">Langkah</h2>
        {job.status === "REQUESTED" && <p className="mt-1 text-sm text-muted-foreground">Bisa diisi setelah engineer ditunjuk.</p>}
        {workable && blocker && <p className="mt-1 text-sm text-muted-foreground">Belum bisa diselesaikan. {blocker}</p>}
        <div className="mt-4">
          <JobSteps
            steps={job.steps}
            currentStepId={job.currentStepId}
            action={
              workable
                ? (step) => (
                    <div className="flex items-center gap-1">
                      {isBlankStep(step) && <SkipButton jobId={job.id} steps={[step]} name={step.fullLabel} />}
                      {step.operational ? (
                        step.status === "SKIPPED" && <RestoreButton jobId={job.id} step={step} />
                      ) : step.automatic ? null : (
                        <StepDialog jobId={job.id} step={step} />
                      )}
                    </div>
                  )
                : undefined
            }
            groupAction={
              workable
                ? (group, steps) => {
                    const blank = steps.filter(isBlankStep);
                    return blank.length > 1 && <SkipButton jobId={job.id} steps={blank} label={`Lewati ${group}`} name={group} />;
                  }
                : undefined
            }
            detail={(step) =>
              step.code === POC_HANDOVER_CODE &&
              handoverSource && (
                <div className="mt-2 rounded-xl border border-border px-4 py-3.5">
                  <p className="mb-3 text-sm font-semibold">
                    Rincian {ENGINEER_JOB_TYPE_LABEL[handoverSource.type]} <span className="font-mono">{handoverSource.number}</span>
                  </p>
                  <JobSteps steps={handoverSource.steps} currentStepId={null} />
                </div>
              )
            }
          />
        </div>
      </section>

      {(canBorrow || job.loans.length > 0) && (
        <section className={CARD}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[19px] font-semibold">Unit Demo</h2>
            {canBorrow && (
              <Link href={`/engineer/pekerjaan/${job.id}/pinjam-unit`} className={buttonVariants({ variant: "outline" })}>
                <Boxes aria-hidden /> Pinjam Unit Demo
              </Link>
            )}
          </div>
          {job.loans.length > 0 ? <JobLoans loans={job.loans} className="mt-3" /> : <p className="mt-2 text-sm text-muted-foreground">Belum ada unit yang dipinjam.</p>}
        </section>
      )}

      {otherItems.length > 0 && (
        <section className={CARD}>
          <h2 className="mb-3 text-[19px] font-semibold">{goods ? "Lisensi / Jasa" : "Barang / Jasa"}</h2>
          <ul className="flex flex-col divide-y divide-border text-sm">
            {otherItems.map((item) => (
              <li key={item.id} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="font-medium break-words">{item.description}</span>
                  <span className="block text-xs text-muted-foreground">{[item.categoryLabel, item.sku && `SKU ${item.sku}`].filter(Boolean).join(" · ")}</span>
                </span>
                <span className="tabular-nums">Qty {item.quantity.toLocaleString("id-ID")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={CARD}>
        <h2 className="mb-3 text-[19px] font-semibold">Riwayat</h2>
        <JobEventList events={jobEvents(job)} />
      </section>
    </div>
  );
}
