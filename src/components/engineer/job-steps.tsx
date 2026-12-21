import { Check, Circle, CircleDot, Minus, X } from "lucide-react";
import { FileChip } from "@/components/shared/file-chip";
import type { EngineerJobStepStatus } from "@/generated/prisma/enums";
import { formatDateRange } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import type { EngineerJobStepView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";

const ICON: Record<EngineerJobStepStatus, { icon: typeof Check; className: string }> = {
  DONE: { icon: Check, className: "bg-success-soft text-success" },
  SKIPPED: { icon: Minus, className: "bg-neutral-soft text-neutral" },
  FAILED: { icon: X, className: "bg-danger-soft text-danger" },
  PENDING: { icon: Circle, className: "bg-tone-soft text-ink-3" },
};
const CURRENT = { icon: CircleDot, className: "bg-brand-soft text-brand" };

type StepAction = (step: EngineerJobStepView) => React.ReactNode;

/** Warna ruas langkah; langkah yang sedang dikerjakan memakai biru muda. */
const SEGMENT = { DONE: "bg-brand", SKIPPED: "bg-edge", FAILED: "bg-red", PENDING: "bg-line" } as const;

/** Posisi langkah dalam satu garis; nama & statusnya ada di `title` tiap ruas. */
export function StepTrack({ steps, currentStepId, className }: {
  steps: Pick<EngineerJobStepView, "id" | "fullLabel" | "status" | "statusLabel" | "progressLabel">[];
  currentStepId: string | null;
  className?: string;
}) {
  return (
    <span className={cn("flex gap-0.5", className)} aria-hidden>
      {steps.map((step) => {
        const current = step.id === currentStepId;
        return (
          <span
            key={step.id}
            title={`${step.fullLabel}: ${current ? (step.progressLabel ?? "Sedang dikerjakan") : step.statusLabel}`}
            className={cn("h-2 flex-1 first:rounded-l-full last:rounded-r-full", current ? "bg-brand-mid" : SEGMENT[step.status])}
          />
        );
      })}
    </span>
  );
}

function StepRow({ step, current, action, detail }: { step: EngineerJobStepView; current: boolean; action?: StepAction; detail?: StepAction }) {
  const { icon: Icon, className } = current ? CURRENT : ICON[step.status];
  return (
    <li className="flex flex-wrap items-start gap-x-3 gap-y-2 py-3.5 first:pt-0 last:pb-0">
      <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full", className)} aria-hidden>
        <Icon className="size-4" />
      </span>
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <p className="text-sm font-semibold">{step.label}</p>
        <p className={cn("text-xs text-muted-foreground", step.status === "FAILED" && "font-semibold text-danger")}>
          {[
            current ? (step.progressLabel ?? "Sedang dikerjakan") : step.statusLabel,
            step.status === "PENDING" && step.operational && "diisi Operational",
            step.status === "PENDING" && step.automatic && "terisi otomatis dari kesimpulan PoC",
            step.status === "PENDING" && step.plannedDate && `Rencana ${formatDate(`${step.plannedDate}T00:00:00Z`)}`,
            step.date && `${step.dateLabel} ${formatDateRange(step.date, step.endDate)}`,
            step.filledByName,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {step.note && <p className="text-sm break-words whitespace-pre-line text-ink-2">{step.note}</p>}
        {step.fileKey && step.fileName && <FileChip fileKey={step.fileKey} fileName={step.fileName} className="mt-1 self-start" />}
        {detail?.(step)}
      </div>
      {action?.(step)}
    </li>
  );
}

/**
 * Daftar langkah pekerjaan engineer beserta tanggal, catatan & file-nya. Langkah PoC di dalam Tender dikelompokkan.
 * `action` / `groupAction` = tombol per langkah / per kelompok (Portal Engineer); `detail` = isi tambahan di bawah catatan
 * (rincian PoC di langkah Handover).
 */
export function JobSteps({
  steps,
  currentStepId,
  action,
  groupAction,
  detail,
}: {
  steps: EngineerJobStepView[];
  currentStepId: string | null;
  action?: StepAction;
  groupAction?: (group: string, steps: EngineerJobStepView[]) => React.ReactNode;
  detail?: StepAction;
}) {
  const row = (step: EngineerJobStepView) => <StepRow key={step.id} step={step} current={step.id === currentStepId} action={action} detail={detail} />;
  const groups = [...new Set(steps.flatMap((step) => (step.group ? [step.group] : [])))];
  return (
    <ol className="flex flex-col divide-y divide-border">
      {steps.filter((step) => !step.group).map(row)}
      {groups.map((group) => {
        const members = steps.filter((step) => step.group === group);
        return (
          <li key={group} className="flex flex-col gap-3 pt-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">{group}</p>
              {groupAction?.(group, members)}
            </div>
            <ol className="flex flex-col divide-y divide-border rounded-xl border border-border px-4 py-3.5">{members.map(row)}</ol>
          </li>
        );
      })}
    </ol>
  );
}
