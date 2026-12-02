"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { SelectField } from "@/components/form/select-field";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import { formatDate, formatRupiah } from "@/lib/format";
import { OPPORTUNITY_STATUS_LABEL, OPPORTUNITY_STATUS_VARIANT, SALES_STAGE_LABEL } from "@/lib/sales";
import type { OpportunityListRow } from "@/lib/services/sales-opportunity";

const col = dataTableColumnHelper<OpportunityListRow>();
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");

function buildColumns(showOwner: boolean, showCustomer: boolean) {
  return col.columns([
    col.accessor((row) => `${row.number} ${row.title}`, {
      id: "opportunity",
      header: "Opportunity",
      sortFn: (a, b) => a.original.name.localeCompare(b.original.name, "id"),
      cell: ({ row }) => (
        <Link href={`/sales/opportunity/${row.original.id}`} className="block min-w-48 rounded-md hover:underline">
          <span className="block font-semibold text-foreground">{row.original.title}</span>
          <span className="font-mono text-xs text-muted-foreground">{row.original.number}</span>
        </Link>
      ),
    }),
    ...(showCustomer
      ? [
          col.accessor((row) => `${row.customer.name} ${row.contact?.fullName ?? ""}`, {
            id: "customer",
            header: "Customer",
            cell: ({ row }) => (
              <div className="min-w-36">
                <p className="font-medium text-foreground">{row.original.customer.name}</p>
                {row.original.contact && <p className="text-sm text-muted-foreground">{row.original.contact.fullName}</p>}
              </div>
            ),
          }),
        ]
      : []),
    col.accessor((row) => SALES_STAGE_LABEL[row.stage], {
      id: "stage",
      header: "Stage & Win Rate",
      sortFn: (a, b) => a.original.probability - b.original.probability,
      cell: ({ row }) => (
        <div className="flex min-w-36 flex-col gap-1.5">
          <span className="text-sm font-medium">
            {row.original.status === "PENDING" ? SALES_STAGE_LABEL[row.original.stage] : OPPORTUNITY_STATUS_LABEL[row.original.status]}
            <span className="ml-1.5 text-muted-foreground tabular-nums">{row.original.probability}%</span>
          </span>
          <ProgressBar
            value={row.original.probability}
            tone={row.original.status === "WON" ? "success" : row.original.status === "LOST" ? "danger" : "info"}
            label={`Win rate ${row.original.title}`}
            className="h-1.5"
          />
        </div>
      ),
    }),
    col.accessor("amount", {
      header: "Nilai",
      enableGlobalFilter: false,
      cell: ({ row }) => (
        <div className="text-right whitespace-nowrap tabular-nums">
          <p className="font-semibold">{formatRupiah(row.original.amount)}</p>
          {row.original.status === "PENDING" && <p className="text-xs text-muted-foreground">Forecast {formatRupiah(row.original.weighted)}</p>}
        </div>
      ),
    }),
    col.accessor((row) => row.closedDate ?? row.expectedCloseDate, {
      id: "closing",
      header: "Closing",
      enableGlobalFilter: false,
      cell: ({ row }) => (
        <div className="text-sm whitespace-nowrap">
          <p>{shortDate(row.original.closedDate ?? row.original.expectedCloseDate)}</p>
          <p className="text-xs text-muted-foreground">{row.original.closedDate ? "Tanggal closing" : "Perkiraan"}</p>
        </div>
      ),
    }),
    col.accessor((row) => OPPORTUNITY_STATUS_LABEL[row.status], {
      id: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge variant={OPPORTUNITY_STATUS_VARIANT[row.original.status]}>{OPPORTUNITY_STATUS_LABEL[row.original.status]}</StatusBadge>,
    }),
    ...(showOwner ? [col.accessor("ownerName", { header: "Sales" })] : []),
  ]);
}

const STATUS_FILTER = [
  { value: "ALL", label: "Semua status" },
  { value: "PENDING", label: "Pending" },
  { value: "WON", label: "Win" },
  { value: "LOST", label: "Lost" },
];

/** Daftar opportunity. `owners` diisi untuk Kepala Divisi Sales & Admin: kolom Sales + filter per sales. */
export function OpportunityTable({
  rows,
  owners,
  showCustomer = true,
  compact = false,
}: {
  rows: OpportunityListRow[];
  owners?: { value: string; label: string }[];
  showCustomer?: boolean;
  /** Tanpa filter (dipakai di halaman contact). */
  compact?: boolean;
}) {
  const columns = useMemo(() => buildColumns(Boolean(owners), showCustomer), [owners, showCustomer]);
  const [status, setStatus] = useState("ALL");
  const [owner, setOwner] = useState("ALL");
  const data = useMemo(
    () => rows.filter((row) => (status === "ALL" || row.status === status) && (owner === "ALL" || row.ownerId === owner)),
    [rows, status, owner],
  );

  return (
    <DataTable
      columns={columns}
      data={data}
      getRowId={(row) => row.id}
      searchPlaceholder="Cari nama, nomor, customer, contact…"
      rowNoun="opportunity"
      emptyMessage="Tidak ada opportunity."
      toolbar={
        compact ? undefined : (
          <>
            <SelectField options={STATUS_FILTER} value={status} onChange={(value) => setStatus(value ?? "ALL")} className="w-40" aria-label="Filter status" />
            {owners && (
              <SelectField
                options={[{ value: "ALL", label: "Semua sales" }, ...owners]}
                value={owner}
                onChange={(value) => setOwner(value ?? "ALL")}
                className="w-48"
                aria-label="Filter sales"
              />
            )}
          </>
        )
      }
    />
  );
}
