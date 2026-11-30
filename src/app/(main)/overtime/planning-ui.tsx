"use client";

import { CalendarPlus, Loader2, Pencil, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { DateInputField, SelectInputField, TextareaField, TextInputField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { requestStatusBadge } from "@/components/shared/approval-status";
import { useFeedback } from "@/components/shared/feedback";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { planDatesLabel } from "@/lib/overtime-plan";
import type { OvertimePlanRow } from "@/lib/services/overtime-plan-queries";
import type { OvertimeFinishOptions } from "@/lib/services/overtime-queries";
import { cn } from "@/lib/utils";
import { MAX_OVERTIME_PLAN_DAYS, overtimePlanSchema } from "@/lib/validators/overtime";
import { cancelOvertimePlanAction, submitOvertimePlanAction } from "./actions";
import { ProjectField } from "./overtime-ui";

/**
 * Ajukan planning overtime (2026-11-30) atau revisi planning yang ditolak (`plan`): rentang tanggal (mulai paling cepat
 * hari ini), jam rencana yang sama tiap hari, customer + project, rencana pekerjaan → approval "Planning Overtime".
 */
export function PlanDialog({ plan, options, today }: { plan?: OvertimePlanRow; options: OvertimeFinishOptions; today: string }) {
  return (
    <FormDialog
      wide
      trigger={
        plan ? (
          <Button size="sm" variant="outline">
            <Pencil aria-hidden /> Revisi
          </Button>
        ) : (
          <Button size="lg">
            <CalendarPlus aria-hidden /> Ajukan Planning
          </Button>
        )
      }
      title={plan ? `Revisi Planning ${plan.number}` : "Ajukan Planning Overtime"}
      description={
        plan
          ? "Perbaiki isian lalu ajukan ulang ke approver (nomor tetap)."
          : "Rencana lembur sebelum dikerjakan. Setelah disetujui, pilih planning ini saat Clock Out sesi overtime di tanggal-tanggalnya."
      }
      schema={overtimePlanSchema}
      defaults={{
        startDate: plan && plan.startDate >= today ? plan.startDate : today,
        endDate: plan && plan.endDate >= today ? plan.endDate : today,
        startTime: plan?.startTime ?? "",
        endTime: plan?.endTime ?? "",
        customerId: plan?.customerId ?? "",
        projectId: plan?.projectId ?? "",
        activity: plan?.activity ?? "",
      }}
      submitLabel={plan ? "Ajukan Ulang" : "Ajukan"}
      successMessage={plan ? "Planning diajukan ulang" : "Planning diajukan ke approver"}
      action={(values) => submitOvertimePlanAction(plan?.id ?? null, values)}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <DateInputField name="startDate" label="Tanggal mulai" required min={today} />
        <DateInputField name="endDate" label="Tanggal selesai" required min={today} hint={`Sama dengan tanggal mulai untuk satu hari. Maksimal ${MAX_OVERTIME_PLAN_DAYS} hari.`} />
        <TextInputField name="startTime" label="Jam mulai" type="time" required hint="Jam rencana berlaku untuk setiap hari." />
        <TextInputField name="endTime" label="Jam selesai" type="time" required hint="Lebih kecil dari jam mulai = sampai besok (lewat tengah malam)." />
      </div>
      <SelectInputField name="customerId" label="Customer" required options={options.customers} placeholder="Pilih customer…" />
      <ProjectField projects={options.projects} />
      <TextareaField name="activity" label="Rencana pekerjaan" required />
    </FormDialog>
  );
}

/**
 * Daftar planning (2026-11-30). `withEmployee` = kolom karyawan (Admin melihat semua). Revisi / Batalkan hanya untuk
 * planning milik sendiri (`options` = pilihan form; tanpa itu tidak ada tombol).
 */
export function PlanTable({
  rows,
  withEmployee = false,
  viewerEmployeeId,
  options,
  today,
}: {
  rows: OvertimePlanRow[];
  withEmployee?: boolean;
  viewerEmployeeId: string | null;
  options: OvertimeFinishOptions | null;
  today: string;
}) {
  if (rows.length === 0) {
    return <p className="py-12 text-center text-sm text-ink-3">Belum ada planning overtime.</p>;
  }
  return (
    <Table className={cn("table-fixed", withEmployee ? "min-w-[1120px]" : "min-w-[960px]")} scrollLabel="Tabel planning overtime">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[17%]">Approval</TableHead>
          {withEmployee && <TableHead className="w-[12%]">Karyawan</TableHead>}
          <TableHead className="w-[20%]">Tanggal</TableHead>
          <TableHead className="w-[12%]">Jam rencana</TableHead>
          <TableHead>Customer · Project</TableHead>
          <TableHead className="w-[8%]">Sesi</TableHead>
          <TableHead className="w-[13%]">
            <span className="sr-only">Aksi</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => {
          const mine = row.employeeId === viewerEmployeeId && options !== null;
          const badge = row.cancelled ? { label: "Dibatalkan", variant: "neutral" as const } : requestStatusBadge(row.status, row.currentLevel);
          return (
            <TableRow key={row.id} className={cn(row.cancelled && "text-ink-3")}>
              <TableCell className="whitespace-normal">
                <div className="flex flex-col items-start gap-1 py-1.5">
                  <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
                  <span className="text-xs text-ink-3">{row.number}</span>
                  {row.rejection && !row.cancelled && (
                    <span className="text-xs text-red-ink">
                      {row.rejection.by}: {row.rejection.reason}
                    </span>
                  )}
                </div>
              </TableCell>
              {withEmployee && <TableCell className="truncate">{row.employeeName}</TableCell>}
              <TableCell className="whitespace-normal text-[13.5px]">
                <span className={cn("font-semibold", !row.cancelled && "text-ink")}>{planDatesLabel(row)}</span>
                {row.past && !row.cancelled && <span className="block text-xs text-ink-3">Sudah lewat</span>}
              </TableCell>
              <TableCell className="whitespace-normal">
                <span className="font-mono text-[13.5px] tabular-nums">
                  {row.startTime}–{row.endTime}
                </span>
                {row.endTime < row.startTime && <span className="block text-xs text-ink-3">sampai besok</span>}
              </TableCell>
              <TableCell className="whitespace-normal">
                <div className="flex min-w-0 flex-col gap-0.5 py-1.5 text-[13.5px]">
                  <span className={cn("font-semibold", !row.cancelled && "text-ink")}>
                    {row.customerName} · {row.projectName}
                  </span>
                  <span className="text-xs text-ink-3">{row.activity}</span>
                </div>
              </TableCell>
              <TableCell className="text-[13.5px]">{row.sessionCount ? `${row.sessionCount} sesi` : "—"}</TableCell>
              <TableCell>
                {mine && !row.cancelled && (
                  <div className="flex flex-col items-start gap-1.5">
                    {row.status === "REJECTED" && <PlanDialog plan={row} options={options} today={today} />}
                    {row.sessionCount === 0 && !row.past && <CancelPlanButton plan={row} />}
                  </div>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/** Batalkan planning yang belum dipakai sesi (yang masih menunggu keluar dari antrian approver). */
function CancelPlanButton({ plan }: { plan: OvertimePlanRow }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const { confirm, notify } = useFeedback();
  return (
    <Button
      size="sm"
      variant="ghost"
      disabled={pending}
      aria-label={`Batalkan planning ${plan.number}`}
      onClick={async () => {
        const ok = await confirm({
          title: `Batalkan planning ${plan.number}?`,
          description:
            plan.status === "PENDING"
              ? "Planning ini ditarik dari antrian approver dan tidak bisa dipakai sesi overtime."
              : "Planning ini tidak bisa dipakai sesi overtime lagi. Riwayat approval-nya tetap tersimpan.",
          confirmLabel: "Batalkan Planning",
          cancelLabel: "Tidak",
          tone: "danger",
        });
        if (!ok) return;
        startTransition(async () => {
          const result = await cancelOvertimePlanAction(plan.id);
          if (result.ok) {
            notify(`Planning ${plan.number} dibatalkan`);
            router.refresh();
          } else notify(result.error, "danger");
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" aria-hidden /> : <X aria-hidden />} Batalkan
    </Button>
  );
}
