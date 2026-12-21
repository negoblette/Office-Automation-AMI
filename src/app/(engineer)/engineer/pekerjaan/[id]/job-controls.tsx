"use client";

import { CalendarClock, CheckCheck, CircleX, Loader2, RotateCcw, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useTransition } from "react";
import { Controller, useFormContext, useWatch } from "react-hook-form";
import { CheckboxGroupField, DateInputField, SelectInputField, TextareaField } from "@/components/form/fields";
import { FileUpload } from "@/components/form/file-upload";
import { FormDialog } from "@/components/form/form-dialog";
import { FormField } from "@/components/form/form-field";
import type { SelectOption } from "@/components/form/select-field";
import { useFeedback } from "@/components/shared/feedback";
import { Button } from "@/components/ui/button";
import type { EngineerJobType } from "@/generated/prisma/enums";
import {
  completionResult,
  conclusionFromSteps,
  ENGINEER_JOB_TYPE_LABEL,
  ENGINEER_STEP_STATUS_LABEL,
  hasPocWork,
  isBlankStep,
  jobResultLabel,
  likelyFailedStep,
  PLANNING_CODE,
} from "@/lib/engineer";
import { toJakartaIsoDate } from "@/lib/format";
import type { EngineerJobStepView, EngineerJobView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";
import {
  assignEngineersSchema,
  completeEngineerJobSchema,
  engineerStepSchema,
  failEngineerJobSchema,
  implementationScheduleSchema,
  MAX_CONCLUSION,
} from "@/lib/validators/engineer";
import {
  assignEngineersAction,
  completeEngineerJobAction,
  failEngineerJobAction,
  reopenEngineerJobAction,
  restoreStepAction,
  saveEngineerStepAction,
  scheduleImplementationAction,
  skipEngineerStepsAction,
} from "../../actions";

/** Tunjuk / ganti tim + PIC (Kepala Divisi Engineer & Admin, 2026-12-18): tim boleh beberapa orang, PIC satu dari tim. */
export function AssignDialog({ jobId, engineers, assignedIds, picId }: { jobId: string; engineers: SelectOption[]; assignedIds: string[]; picId: string | null }) {
  const isNew = assignedIds.length === 0;
  return (
    <FormDialog
      trigger={
        <Button size="lg" variant={isNew ? "default" : "outline"}>
          <UserPlus aria-hidden /> {isNew ? "Tunjuk Tim" : "Ganti Tim"}
        </Button>
      }
      title={isNew ? "Tunjuk Tim & PIC" : "Ganti Tim & PIC"}
      schema={assignEngineersSchema}
      // Satu orang saja → langsung jadi PIC.
      defaults={{ engineerIds: assignedIds, picId: picId ?? (assignedIds.length === 1 ? assignedIds[0] : "") }}
      submitLabel="Simpan"
      successMessage="Tim & PIC tersimpan"
      action={(values) => assignEngineersAction(jobId, values)}
    >
      <CheckboxGroupField name="engineerIds" label="Tim" required options={engineers} />
      <PicField engineers={engineers} />
    </FormDialog>
  );
}

/** PIC dipilih dari engineer yang dicentang; PIC yang dikeluarkan dari tim dikosongkan, tim satu orang langsung jadi PIC. */
function PicField({ engineers }: { engineers: SelectOption[] }) {
  const { control, getValues, setValue } = useFormContext<{ engineerIds: string[]; picId: string }>();
  const chosen = useWatch({ control, name: "engineerIds" });
  const team = useMemo(() => (Array.isArray(chosen) ? chosen : []), [chosen]);
  useEffect(() => {
    const pic = getValues("picId");
    if (team.length === 1 && pic !== team[0]) setValue("picId", team[0]);
    else if (pic && !team.includes(pic)) setValue("picId", "");
  }, [team, getValues, setValue]);
  const options = engineers.filter((engineer) => team.includes(engineer.value));
  return (
    <SelectInputField
      name="picId"
      label="PIC"
      required
      options={options}
      placeholder={options.length ? "Pilih PIC…" : "Centang tim dulu"}
      hint="Penanggung jawab pekerjaan ini."
    />
  );
}

const STEP_STATUS_OPTIONS = (["DONE", "PENDING", "SKIPPED"] as const).map((value) => ({ value, label: ENGINEER_STEP_STATUS_LABEL[value] }));

function StepFields({ step, today }: { step: EngineerJobStepView; today: string }) {
  const { control, setValue } = useFormContext();
  const status = useWatch({ control, name: "status" });
  const fileName = useWatch({ control, name: "fileName" });
  const start = useWatch({ control, name: "date" });
  const skipped = status === "SKIPPED";
  return (
    <>
      <SelectInputField name="status" label="Status" required options={STEP_STATUS_OPTIONS} />
      {/* Jadwal PoC & Penjadwalan (2026-12-18): rentang tanggal, masing-masing dipilih dari kalender. Selesai kosong = satu hari. */}
      {!skipped &&
        (step.range ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <DateInputField name="date" label="Tanggal mulai" required={status === "DONE"} max={step.planned ? undefined : today} />
            <DateInputField
              name="endDate"
              label="Tanggal selesai"
              min={typeof start === "string" && start ? start : undefined}
              hint={step.code === PLANNING_CODE ? "Jadi batas timer Implementation. Kosongkan bila satu hari." : "Kosongkan bila satu hari."}
            />
          </div>
        ) : (
          <DateInputField name="date" label={step.dateLabel} required={status === "DONE"} max={step.planned ? undefined : today} />
        ))}
      <TextareaField name="note" label={skipped ? "Alasan (opsional)" : "Catatan / hasil (opsional)"} rows={4} maxLength={2000} placeholder={skipped ? undefined : (step.noteExample ?? undefined)} />
      {!skipped && (
        <FormField label="File (opsional)" htmlFor="step-file">
          <Controller
            control={control}
            name="fileKey"
            render={({ field }) => (
              <FileUpload
                id="step-file"
                value={field.value && fileName ? { key: String(field.value), fileName: String(fileName), mimeType: "application/pdf", sizeBytes: 0 } : null}
                onChange={(file) => {
                  field.onChange(file?.key ?? "");
                  setValue("fileName", file?.fileName ?? "");
                }}
              />
            )}
          />
        </FormField>
      )}
    </>
  );
}

/** Isi / ubah satu langkah. Langkah yang belum disentuh atau dilewati langsung menawarkan "Selesai" dengan tanggal hari ini. */
export function StepDialog({ jobId, step }: { jobId: string; step: EngineerJobStepView }) {
  const today = toJakartaIsoDate();
  const untouched = isBlankStep(step) || step.status === "SKIPPED";
  return (
    <FormDialog
      trigger={
        <Button variant="outline" size="sm" aria-label={`${untouched ? "Isi" : "Ubah"} ${step.label}`}>
          {untouched ? "Isi" : "Ubah"}
        </Button>
      }
      title={step.label}
      schema={engineerStepSchema}
      defaults={{
        status: untouched || step.status === "DONE" ? "DONE" : "PENDING",
        date: step.date ?? (untouched && !step.planned ? today : ""),
        endDate: step.endDate ?? "",
        note: step.note ?? "",
        fileKey: step.fileKey ?? "",
        fileName: step.fileName ?? "",
      }}
      submitLabel="Simpan"
      action={(values) => saveEngineerStepAction(jobId, step.id, values)}
    >
      <StepFields step={step} today={today} />
    </FormDialog>
  );
}

/** Lewati langkah yang belum disentuh dengan sekali klik: satu langkah, atau satu kelompok (PoC di dalam Tender). */
export function SkipButton({ jobId, steps, label = "Lewati", name }: { jobId: string; steps: EngineerJobStepView[]; label?: string; name: string }) {
  const router = useRouter();
  const { notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      aria-label={`Lewati ${name}`}
      onClick={() =>
        startTransition(async () => {
          const result = await skipEngineerStepsAction(
            jobId,
            steps.map((step) => step.id),
          );
          if (result.ok) notify(`${name} dilewati`);
          else notify(result.error, "danger");
          router.refresh();
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />} {label}
    </Button>
  );
}

/** Batalkan "Lewati" pada langkah yang diisi Operational. */
export function RestoreButton({ jobId, step }: { jobId: string; step: EngineerJobStepView }) {
  const router = useRouter();
  const { notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      aria-label={`Batal melewati ${step.label}`}
      onClick={() =>
        startTransition(async () => {
          const result = await restoreStepAction(jobId, step.id);
          if (!result.ok) notify(result.error, "danger");
          router.refresh();
        })
      }
    >
      {pending && <Loader2 className="animate-spin" aria-hidden />} Batal lewati
    </Button>
  );
}

/** Jadwal kirim & pasang setelah barang datang. Operational mengirim sesuai tanggal ini. */
export function ScheduleDialog({ jobId, goods }: { jobId: string; goods: NonNullable<EngineerJobView["goods"]> }) {
  const today = toJakartaIsoDate();
  const { delivery, installation } = goods;
  const sending = delivery.status === "PENDING";
  const isNew = !delivery.plannedDate && !installation.plannedDate;
  return (
    <FormDialog
      trigger={
        <Button variant={isNew ? "default" : "outline"}>
          <CalendarClock aria-hidden /> {isNew ? "Atur Jadwal" : "Ubah Jadwal"}
        </Button>
      }
      title={isNew ? "Atur Jadwal" : "Ubah Jadwal"}
      schema={implementationScheduleSchema}
      defaults={{ deliveryDate: delivery.plannedDate ?? "", installDate: installation.plannedDate ?? "" }}
      submitLabel="Simpan"
      successMessage={sending ? "Jadwal tersimpan, Operational diberi tahu" : "Jadwal tersimpan"}
      action={(values) => scheduleImplementationAction(jobId, values)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {sending && <DateInputField name="deliveryDate" label="Tanggal kirim" required min={today} />}
        {installation.status === "PENDING" && <DateInputField name="installDate" label="Tanggal pasang" required min={today} />}
      </div>
    </FormDialog>
  );
}

/** Nama langkah untuk kalimat; kelompok yang semuanya ikut disebut sekali ("PoC"). */
function stepNames(chosen: EngineerJobStepView[], all: EngineerJobStepView[]): string {
  const whole = new Set(chosen.flatMap((step) => (step.group && all.every((other) => other.group !== step.group || chosen.includes(other)) ? [step.group] : [])));
  return [...new Set(chosen.map((step) => (step.group && whole.has(step.group) ? step.group : step.fullLabel)))].join(", ");
}

/**
 * Selesaikan pekerjaan; hasil dan langkah yang ikut dilewati disebut dulu (aturannya dicek ulang di server). Diperiksa Kepala
 * Divisi Engineer dulu (2026-12-14) — yang diselesaikan Ko Yosep sendiri langsung Selesai (2026-12-17); `conclusion` = isian
 * sebelumnya bila pekerjaannya dikembalikan.
 */
export function CompleteDialog({ jobId, type, steps, conclusion }: { jobId: string; type: EngineerJobType; steps: EngineerJobStepView[]; conclusion: string | null }) {
  const { notify } = useFeedback();
  const label = ENGINEER_JOB_TYPE_LABEL[type];
  const result = jobResultLabel(type, completionResult(type, steps));
  const skipped = steps.filter(isBlankStep);
  // Kesimpulan dari catatan setiap langkah (2026-12-18): langsung terisi bila belum pernah ditulis; isian lama (dikembalikan) tetap.
  const fromSteps = conclusionFromSteps(steps);
  const description = [
    result && `Dicatat: ${result}.`,
    skipped.length > 0 && `Langkah yang dilewati: ${stepNames(skipped, steps)}.`,
    "Diperiksa dulu sebelum Sales diberi tahu.",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <FormDialog
      wide
      trigger={
        <Button size="lg">
          <CheckCheck aria-hidden /> Selesaikan
        </Button>
      }
      title={`Selesaikan ${label}`}
      description={description}
      schema={completeEngineerJobSchema}
      defaults={{ conclusion: conclusion ?? fromSteps }}
      submitLabel="Selesaikan"
      successMessage={null}
      action={(values) => completeEngineerJobAction(jobId, values)}
      onSuccess={({ done }) => notify(done ? `${label} selesai` : `${label} diajukan untuk diperiksa`)}
    >
      <ConclusionField
        fromSteps={fromSteps}
        // PoC / Tender: kesimpulannya jadi Handover untuk tim Implementation — periksa & perbaiki dulu di sini.
        hint={hasPocWork(type, steps) ? "Dibaca Sales dan dikirim ke tim Implementation sebagai Handover." : "Dibaca oleh Sales."}
      />
    </FormDialog>
  );
}

/**
 * Kesimpulan + toggle "Pakai hasil kesimpulan pekerjaan": menyala = isinya persis susunan dari catatan setiap langkah; dinyalakan
 * = diisi susunan itu, dimatikan = kembali ke tulisan sebelumnya. Mengubah teksnya otomatis mematikan toggle (selalu sesuai isi).
 */
function ConclusionField({ fromSteps, hint }: { fromSteps: string; hint: string }) {
  const { control, getValues, setValue } = useFormContext<{ conclusion: string }>();
  const on = useWatch({ control, name: "conclusion" }) === fromSteps;
  const manual = useRef(getValues("conclusion") === fromSteps ? "" : getValues("conclusion"));
  const toggle = (next: boolean) => {
    if (next) manual.current = getValues("conclusion");
    setValue("conclusion", next ? fromSteps : manual.current, { shouldDirty: true, shouldValidate: true });
  };
  return (
    <>
      <label className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[14px] px-4 py-2.5 shadow-[inset_0_0_0_1px_var(--edge)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink">
        <span className="text-sm font-semibold text-ink">Pakai hasil kesimpulan pekerjaan</span>
        <input type="checkbox" role="switch" checked={on} onChange={(event) => toggle(event.target.checked)} className="peer sr-only" />
        <span
          aria-hidden
          className={cn("relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200", on ? "bg-brand" : "bg-edge")}
        >
          <span className={cn("absolute top-0.5 left-0.5 size-5 rounded-full bg-white shadow transition-transform duration-200", on && "translate-x-5")} />
        </span>
      </label>
      <TextareaField name="conclusion" label="Kesimpulan" hint={hint} required rows={10} maxLength={MAX_CONCLUSION} />
    </>
  );
}

/** Tender gagal / PoC tidak berhasil, di langkah mana pun. Diperiksa dulu seperti Selesaikan. */
export function FailDialog({ jobId, type, steps, reason }: { jobId: string; type: EngineerJobType; steps: EngineerJobStepView[]; reason: string | null }) {
  const { notify } = useFeedback();
  const title = `${ENGINEER_JOB_TYPE_LABEL[type]} ${type === "TENDER" ? "Gagal" : "Tidak Berhasil"}`;
  return (
    <FormDialog
      trigger={
        <Button variant="destructive" size="lg">
          <CircleX aria-hidden /> {title}
        </Button>
      }
      title={title}
      description="Diperiksa dulu, lalu Sales mendapat pesan di opportunity-nya. Status opportunity tidak berubah."
      schema={failEngineerJobSchema}
      defaults={{ stepId: likelyFailedStep(steps).id, reason: reason ?? "" }}
      submitLabel="Simpan"
      successMessage={null}
      action={(values) => failEngineerJobAction(jobId, values)}
      onSuccess={({ done }) => notify(done ? `${title} dicatat` : `${title} diajukan untuk diperiksa`)}
    >
      <SelectInputField name="stepId" label="Di langkah" required options={steps.map((step) => ({ value: step.id, label: step.fullLabel }))} />
      <TextareaField name="reason" label="Alasan" hint="Dibaca oleh Sales." required rows={4} maxLength={2000} />
    </FormDialog>
  );
}

export function ReopenButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const { confirm, notify } = useFeedback();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      size="lg"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({ title: "Buka lagi pekerjaan ini?", description: "Kesimpulannya dikosongkan, isian langkah tetap.", confirmLabel: "Buka lagi" });
        if (!ok) return;
        startTransition(async () => {
          const result = await reopenEngineerJobAction(jobId);
          if (result.ok) {
            notify("Pekerjaan dibuka lagi");
            router.refresh();
          } else notify(result.error, "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <RotateCcw aria-hidden />} Buka lagi
    </Button>
  );
}
