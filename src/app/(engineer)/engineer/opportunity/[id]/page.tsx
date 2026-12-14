import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobEventList } from "@/components/engineer/job-events";
import { GoodsFacts, JobTimer } from "@/components/engineer/job-goods";
import { JobLoans } from "@/components/engineer/job-loans";
import { JobSteps, StepTrack } from "@/components/engineer/job-steps";
import { OrderItemsTable } from "@/components/shared/order-goods-detail";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { daysAgoLabel, ENGINEER_JOB_TYPE_LABEL, engineerJobBadge, isOpenJob } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import { OPPORTUNITY_STATUS_LABEL, OPPORTUNITY_STATUS_VARIANT, SALES_PROCESS_LABEL, SALES_STAGE_LABEL } from "@/lib/sales";
import { type EngineerOpportunityDetail, getEngineerOpportunity } from "@/lib/services/engineer-opportunity";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Pekerjaan per Opportunity" };

const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const date = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

function Info({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium break-words text-foreground">{children}</dd>
    </div>
  );
}

type DetailJob = EngineerOpportunityDetail["detailJobs"][number];

/** Satu pekerjaan di jalur opportunity: posisinya, hasil, unit demo, dan barang. Isi langkah bisa dibuka di tempat. */
function JobCard({ job, orderedItems }: { job: DetailJob; orderedItems: EngineerOpportunityDetail["orderedItems"] }) {
  const badge = engineerJobBadge(job.type, job.status, job.result);
  const open = isOpenJob(job.status);
  const position = job.status === "REQUESTED" ? "Menunggu ditunjuk" : (job.currentStepLabel ?? "Tinggal diselesaikan");
  return (
    <li className={cn("relative border-l-2 pb-7 pl-5 last:pb-0", open ? "border-brand" : "border-border")}>
      <span className={cn("absolute top-1.5 -left-[7px] size-3 rounded-full ring-4 ring-card", open ? "bg-brand" : "bg-edge")} aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span className="text-[17px] font-semibold">{ENGINEER_JOB_TYPE_LABEL[job.type]}</span>
            <span className="font-mono text-xs text-muted-foreground">{job.number}</span>
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
            {open && job.goods && <StatusBadge variant={job.goods.variant}>{job.goods.label}</StatusBadge>}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {[
              job.engineers.map((engineer) => engineer.name).join(", ") || "Engineer belum ditunjuk",
              `Diminta ${formatDate(job.createdAt, "short")} oleh ${job.requestedByName}`,
              job.targetDate && `Target ${date(job.targetDate)}`,
              job.completedAt && `Ditutup ${formatDate(job.completedAt, "short")}`,
              job.cancelledAt && `Dibatalkan ${formatDate(job.cancelledAt, "short")}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <Link href={`/engineer/pekerjaan/${job.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Buka pekerjaan
        </Link>
      </div>

      <p className="mt-2 line-clamp-2 text-sm break-words text-ink-2">{job.need}</p>

      {job.status !== "CANCELLED" && (
        <div className="mt-3 flex max-w-xl flex-col gap-1.5">
          <StepTrack steps={job.steps} currentStepId={job.currentStepId} />
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
            {open && <span className="font-semibold">{position}</span>}
            <span className="text-muted-foreground tabular-nums">
              {job.closedSteps}/{job.steps.length} langkah
            </span>
            {open && job.late && <span className="font-semibold text-danger">Lewat target</span>}
            {open && job.stale && <span className="font-semibold text-warning">Tanpa kabar, terakhir diisi {daysAgoLabel(job.idleDays)}</span>}
            {open && <JobTimer dueDate={job.dueDate} dueLeft={job.dueLeft} />}
          </p>
        </div>
      )}

      {job.status === "DONE" && job.conclusion && (
        <p className="mt-3 text-sm break-words whitespace-pre-line">
          <span className={cn("font-semibold", job.result === "FAILED" && "text-danger")}>{job.outcome ?? "Kesimpulan"}: </span>
          {job.conclusion}
        </p>
      )}
      {job.status === "CANCELLED" && <p className="mt-3 text-sm break-words">Dibatalkan: {job.cancelReason ?? "—"}</p>}

      {job.loans.length > 0 && (
        <div className="mt-4">
          <p className="text-sm font-semibold">Unit Demo</p>
          <JobLoans loans={job.loans} className="mt-1" />
        </div>
      )}

      {job.goods && (
        <div className="mt-4 flex flex-col gap-3">
          <p className="text-sm font-semibold">Barang</p>
          <GoodsFacts job={job} />
          <OrderItemsTable ordered={orderedItems} receipts={job.goods.receipts} />
        </div>
      )}

      {job.status !== "REQUESTED" && (
        <details className="group mt-3">
          <summary className="w-fit cursor-pointer text-sm font-semibold text-brand hover:underline">
            <span className="group-open:hidden">Lihat isi langkah</span>
            <span className="hidden group-open:inline">Tutup isi langkah</span>
          </summary>
          <div className="mt-3">
            <JobSteps steps={job.steps} currentStepId={job.currentStepId} />
          </div>
        </details>
      )}
    </li>
  );
}

/**
 * Semua pekerjaan engineer satu opportunity (2026-12-14): data opportunity tanpa harga, jalur pekerjaannya, dan riwayat gabungan
 * (pekerjaan, barang pesanan, perubahan stage Sales).
 */
export default async function EngineerOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireEngineerPortal();
  const { id } = await params;
  const data = await getEngineerOpportunity(prisma, user, id);
  if (!data) notFound();
  const stageLabel = data.status === "PENDING" ? SALES_STAGE_LABEL[data.stage] : OPPORTUNITY_STATUS_LABEL[data.status];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={data.title}
        breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Per Opportunity", href: "/engineer/opportunity" }, { label: data.number }]}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className="font-mono">{data.number}</span>
            <StatusBadge variant={OPPORTUNITY_STATUS_VARIANT[data.status]}>{stageLabel}</StatusBadge>
          </span>
        }
      />

      <section className={CARD}>
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
          <Info label="Posisi sekarang" className="sm:col-span-2">
            {data.current ? (
              <>
                {data.current.typeLabel} · {data.current.label}
                {(data.behindDays > 0 || data.stale) && (
                  <span className="block text-xs">
                    {data.behindDays > 0 && <span className="font-semibold text-danger">Terlambat {data.behindDays} hari </span>}
                    {data.stale && <span className="font-semibold text-warning">Tanpa kabar</span>}
                  </span>
                )}
              </>
            ) : (
              "Semua pekerjaan sudah ditutup"
            )}
          </Info>
          <Info label="Terakhir diisi">{daysAgoLabel(data.idleDays)}</Info>
          <Info label="Engineer">{data.engineers.join(", ") || "Belum ditunjuk"}</Info>
          <Info label="Customer">{data.customerName}</Info>
          <Info label="Contact">
            {data.contact ? (
              <>
                {[data.contact.fullName, data.contact.position].filter(Boolean).join(" – ")}
                {(data.contact.phone || data.contact.email) && (
                  <span className="block font-normal text-muted-foreground">{[data.contact.phone, data.contact.email].filter(Boolean).join(" · ")}</span>
                )}
              </>
            ) : (
              "—"
            )}
          </Info>
          <Info label="Sales">{data.salesName}</Info>
          <Info label={data.closedDate ? "Closing" : "Perkiraan closing"}>{date(data.closedDate ?? data.expectedCloseDate)}</Info>
          <Info label="Sales process">{data.salesProcess ? SALES_PROCESS_LABEL[data.salesProcess] : "—"}</Info>
        </dl>
      </section>

      <section className={CARD}>
        <h2 className="text-[19px] font-semibold">Pekerjaan</h2>
        <ol className="mt-5 ml-1.5 flex flex-col">
          {data.detailJobs.map((job) => (
            <JobCard key={job.id} job={job} orderedItems={data.orderedItems} />
          ))}
        </ol>
      </section>

      <section className={CARD}>
        <h2 className="text-[19px] font-semibold">Riwayat</h2>
        <div className="mt-4">
          <JobEventList events={data.history} />
        </div>
      </section>
    </div>
  );
}
