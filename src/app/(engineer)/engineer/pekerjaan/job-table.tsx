"use client";

import Link from "next/link";
import { useMemo } from "react";
import { JobTimer } from "@/components/engineer/job-goods";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import { ENGINEER_JOB_TYPE_LABEL, engineerJobBadge } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import type { EngineerJobRow } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";

const col = dataTableColumnHelper<EngineerJobRow>();

function buildColumns(showEngineers: boolean) {
  return col.columns([
    col.accessor((row) => `${ENGINEER_JOB_TYPE_LABEL[row.type]} ${row.title} ${row.number}`, {
      id: "job",
      header: "Pekerjaan",
      cell: ({ row }) => (
        <div className="min-w-48">
          <Link href={`/engineer/pekerjaan/${row.original.id}`} className="block font-semibold text-foreground hover:underline">
            {ENGINEER_JOB_TYPE_LABEL[row.original.type]}
          </Link>
          <Link href={`/engineer/opportunity/${row.original.opportunityId}`} className="block text-sm text-muted-foreground hover:text-foreground hover:underline">
            {row.original.title}
          </Link>
          {row.original.goods && (
            <StatusBadge variant={row.original.goods.variant} className="mt-1">
              {row.original.goods.label}
            </StatusBadge>
          )}
        </div>
      ),
    }),
    col.accessor("salesName", { header: "Sales" }),
    ...(showEngineers
      ? [
          col.accessor((row) => row.engineers.join(", "), {
            id: "engineers",
            header: "Engineer",
            cell: ({ row }) => row.original.engineers.join(", ") || "—",
          }),
        ]
      : []),
    col.accessor((row) => row.targetDate ?? "9999-12-31", {
      id: "target",
      header: "Target",
      enableGlobalFilter: false,
      cell: ({ row }) => (
        <span className={cn("whitespace-nowrap", row.original.late && "font-semibold text-danger")}>
          {row.original.targetDate ? formatDate(`${row.original.targetDate}T00:00:00Z`, "short") : "—"}
          {row.original.late && <span className="block text-xs font-normal">Lewat target</span>}
          <JobTimer dueDate={row.original.dueDate} dueLeft={row.original.dueLeft} className="block text-xs" />
        </span>
      ),
    }),
    col.accessor((row) => row.closedSteps / row.totalSteps, {
      id: "progress",
      header: "Langkah",
      enableGlobalFilter: false,
      cell: ({ row }) => (
        <div className="flex min-w-32 flex-col gap-1.5">
          <span className="text-sm tabular-nums">
            {row.original.closedSteps}/{row.original.totalSteps}
          </span>
          <ProgressBar
            value={(row.original.closedSteps / row.original.totalSteps) * 100}
            label={`Langkah ${ENGINEER_JOB_TYPE_LABEL[row.original.type]} ${row.original.title}`}
            valueText={`${row.original.closedSteps} dari ${row.original.totalSteps} langkah`}
            className="h-1.5"
          />
          {row.original.currentStepLabel && <span className="text-xs text-muted-foreground">{row.original.currentStepLabel}</span>}
        </div>
      ),
    }),
    col.accessor((row) => engineerJobBadge(row.type, row.status, row.result).label, {
      id: "status",
      header: "Status",
      cell: ({ row }) => {
        const badge = engineerJobBadge(row.original.type, row.original.status, row.original.result);
        return (
          <span className="flex flex-col items-start gap-1">
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
            {row.original.result === "FAILED" && <span className="text-xs text-muted-foreground">{row.original.outcome}</span>}
          </span>
        );
      },
    }),
  ]);
}

/** Tabel pekerjaan engineer; kolom Engineer hanya untuk Kepala Divisi Engineer & Admin. */
export function JobTable({ rows, showEngineers }: { rows: EngineerJobRow[]; showEngineers: boolean }) {
  const columns = useMemo(() => buildColumns(showEngineers), [showEngineers]);
  return (
    <DataTable columns={columns} data={rows} getRowId={(row) => row.id} searchPlaceholder="Cari pekerjaan…" rowNoun="pekerjaan" emptyMessage="Tidak ada pekerjaan yang cocok." />
  );
}
