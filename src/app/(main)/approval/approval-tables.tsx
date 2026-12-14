"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ApprovalStepper } from "@/components/shared/approval-stepper";
import { requestStatusBadge } from "@/components/shared/approval-status";
import { FilterPills } from "@/components/shared/filter-pills";
import { PersonCell } from "@/components/shared/person-cell";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import type { ApprovalModule } from "@/generated/prisma/enums";
import { APPROVAL_MODULE_META, approvalDetailHref } from "@/lib/approval-modules";
import { formatDateTime } from "@/lib/format";
import type { ApprovalRow } from "@/lib/services/approval-queries";
import { ApproveButton } from "./approve-button";
import { CorrectionButton, CorrectionList, RejectButton, RevokeButton } from "./correction-ui";

const col = dataTableColumnHelper<ApprovalRow>();

/** Aksi per baris: Koreksi + Setujui (approver step aktif), Batalkan Approval (yang menyetujui / Admin). */
export function RowActions({ row }: { row: ApprovalRow }) {
  if (!row.canApprove && !row.canRevoke) return null;
  const label = `${APPROVAL_MODULE_META[row.module].label} ${row.entityNumber}`;
  return (
    <div className="flex flex-wrap items-center justify-end gap-1">
      {row.canRevoke && <RevokeButton requestId={row.id} label={label} final={row.status === "APPROVED"} />}
      {row.canApprove && row.correctable && <CorrectionButton requestId={row.id} label={label} />}
      {row.canApprove && <RejectButton requestId={row.id} label={label} returns={row.module === "ENGINEER_JOB"} />}
      {row.canApprove && <ApproveButton requestId={row.id} label={label} requestedAmount={row.requestedAmount} leaveDeduct={row.leaveDeduct} overtimeLines={row.overtimeLines} />}
    </div>
  );
}

const requesterColumn = col.accessor((row) => `${row.requesterName} ${row.requesterPosition ?? ""}`, {
  id: "requester",
  header: "Pemohon",
  sortFn: (a, b) => a.original.requesterName.localeCompare(b.original.requesterName, "id"),
  cell: ({ row }) => <PersonCell name={row.original.requesterName} subtitle={row.original.requesterPosition} />,
});

const moduleColumn = col.accessor((row) => APPROVAL_MODULE_META[row.module].label, {
  id: "module",
  header: "Kategori",
  cell: ({ getValue }) => (
    <StatusBadge variant="info" dot={false}>
      {getValue()}
    </StatusBadge>
  ),
});

/**
 * Nomor + ringkasan satu baris (2026-11-02). Rincian lengkap (alasan, catatan) muncul saat kursor di atas ringkasan;
 * klik nomor → halaman detail pengajuannya bila modul punya (reimburse, klaim kesehatan, peminjaman — 2026-11-23),
 * selain itu `/approval/[id]` (rincian, file, alur, koreksi, aksi). Dipakai Dashboard & Approval Center.
 */
const numberColumn = col.accessor((row) => `${row.entityNumber} ${row.summary ?? ""}`, {
  id: "number",
  header: "Nomor",
  sortFn: (a, b) => a.original.entityNumber.localeCompare(b.original.entityNumber),
  cell: ({ row }) => (
    <div className="flex max-w-64 flex-col gap-0.5">
      <Link href={approvalDetailHref(row.original)} className="font-medium whitespace-nowrap text-primary hover:underline">
        {row.original.entityNumber}
      </Link>
      {row.original.headline && (
        <span className="line-clamp-1 cursor-help text-xs text-muted-foreground" title={row.original.summary ?? row.original.headline}>
          {row.original.headline}
        </span>
      )}
    </div>
  ),
});

const submittedColumn = col.accessor("createdAt", {
  header: "Diajukan",
  enableGlobalFilter: false,
  cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDateTime(getValue())}</span>,
});

const flowColumn = col.display({
  id: "flow",
  header: "Alur Approval",
  cell: ({ row }) => (
    <div className="flex flex-col gap-1">
      <ApprovalStepper compact steps={row.original.steps} requestStatus={row.original.status} />
      <CorrectionList compact corrections={row.original.corrections} />
    </div>
  ),
});

const queueColumns = col.columns([
  requesterColumn,
  moduleColumn,
  numberColumn,
  submittedColumn,
  flowColumn,
  col.display({
    id: "actions",
    header: () => <span className="sr-only">Aksi</span>,
    cell: ({ row }) => <RowActions row={row.original} />,
  }),
]);

const monitorColumns = col.columns([
  numberColumn,
  requesterColumn,
  moduleColumn,
  submittedColumn,
  col.accessor((row) => requestStatusBadge(row.status, row.currentLevel).label, {
    id: "status",
    header: "Status",
    cell: ({ row }) => {
      const badge = requestStatusBadge(row.original.status, row.original.currentLevel);
      return <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>;
    },
  }),
  flowColumn,
  col.display({
    id: "actions",
    header: () => <span className="sr-only">Aksi</span>,
    cell: ({ row }) => <RowActions row={row.original} />,
  }),
]);

type ModuleFilter = "ALL" | ApprovalModule;

function moduleOptions(rows: ApprovalRow[]) {
  const modules = Object.keys(APPROVAL_MODULE_META) as ApprovalModule[];
  return [
    { value: "ALL" as ModuleFilter, label: "Semua", count: rows.length },
    ...modules
      .map((module) => ({ value: module as ModuleFilter, label: APPROVAL_MODULE_META[module].label, count: rows.filter((r) => r.module === module).length }))
      .filter((option) => option.count > 0),
  ];
}

/** Antrian milik Admin yang login (desain 01: "Antrian Persetujuan Butuh Tindakan"). */
export function ApprovalQueueTable({ rows }: { rows: ApprovalRow[] }) {
  const [module, setModule] = useState<ModuleFilter>("ALL");
  const data = useMemo(() => (module === "ALL" ? rows : rows.filter((r) => r.module === module)), [rows, module]);
  return (
    <div className="flex flex-col gap-4">
      <FilterPills label="Filter" value={module} onChange={setModule} options={moduleOptions(rows)} />
      <DataTable
        columns={queueColumns}
        data={data}
        getRowId={(row) => row.id}
        searchPlaceholder="Cari pemohon atau nomor…"
        rowNoun="antrian"
        emptyMessage="Tidak ada pengajuan yang menunggu persetujuan Anda."
      />
    </div>
  );
}

type StatusFilter = "ALL" | "PENDING" | "APPROVED";

/** Monitor semua pengajuan. */
export function ApprovalMonitorTable({ rows }: { rows: ApprovalRow[] }) {
  const [status, setStatus] = useState<StatusFilter>("ALL");
  const data = useMemo(() => (status === "ALL" ? rows : rows.filter((r) => r.status === status)), [rows, status]);
  return (
    <div className="flex flex-col gap-4">
      <FilterPills
        label="Status"
        value={status}
        onChange={setStatus}
        options={[
          { value: "ALL", label: "Semua", count: rows.length },
          { value: "PENDING", label: "Menunggu", count: rows.filter((r) => r.status === "PENDING").length },
          { value: "APPROVED", label: "Disetujui", count: rows.filter((r) => r.status === "APPROVED").length },
        ]}
      />
      <DataTable
        columns={monitorColumns}
        data={data}
        getRowId={(row) => row.id}
        searchPlaceholder="Cari nomor, pemohon, kategori…"
        rowNoun="pengajuan"
        emptyMessage="Belum ada pengajuan."
      />
    </div>
  );
}
