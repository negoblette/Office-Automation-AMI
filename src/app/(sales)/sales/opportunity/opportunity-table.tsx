"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ProgressBar } from "@/components/shared/progress-bar";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import { formatDate, formatRupiah } from "@/lib/format";
import { OPPORTUNITY_STATUS_LABEL, OPPORTUNITY_STATUS_VARIANT, SALES_PROCESS_LABEL, SALES_STAGE_LABEL } from "@/lib/sales";
import { closingYear, EMPTY_OPPORTUNITY_FILTER, filterOpportunities, type OpportunityFilter } from "@/lib/sales-opportunity-filter";
import type { OpportunityListRow } from "@/lib/services/sales-opportunity";
import { ActiveFilters, type FilterOption, MultiFilter, type MultiFilterGroup, salesOptions, uniqueOptions } from "../filter-chips";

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
          {/* Sales process menggantikan nomor OPP di daftar (2026-12-11); nomor tetap bisa dicari & tampil di detail. */}
          <span className="text-xs text-muted-foreground">{row.original.salesProcess ? SALES_PROCESS_LABEL[row.original.salesProcess] : "—"}</span>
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

const QUARTER_OPTIONS = ["1", "2", "3", "4"].map((value) => ({ value, label: `Q${value}` }));
const STATUS_OPTIONS = (["PENDING", "WON", "LOST"] as const).map((value) => ({ value, label: OPPORTUNITY_STATUS_LABEL[value] }));
const PROCESS_OPTIONS = Object.entries(SALES_PROCESS_LABEL).map(([value, label]) => ({ value, label }));

type GroupKey = keyof OpportunityFilter;

/**
 * Daftar opportunity. Filter (2026-12-10) boleh beberapa pilihan sekaligus: tahun & kuartal closing, sales, sales process, status.
 * `owners` (semua akun Sales) diisi untuk Kepala Divisi Sales & Admin: kolom Sales + filter per sales.
 */
export function OpportunityTable({
  rows,
  owners,
  showCustomer = true,
  compact = false,
}: {
  rows: OpportunityListRow[];
  owners?: FilterOption[];
  showCustomer?: boolean;
  /** Tanpa filter (dipakai di halaman contact). */
  compact?: boolean;
}) {
  const columns = useMemo(() => buildColumns(Boolean(owners), showCustomer), [owners, showCustomer]);
  const [filter, setFilter] = useState(EMPTY_OPPORTUNITY_FILTER);
  const data = useMemo(() => filterOpportunities(rows, filter), [rows, filter]);
  const groups = useMemo<MultiFilterGroup<GroupKey>[]>(
    () => [
      { key: "years", label: "Tahun closing", options: uniqueOptions(rows, (row) => ({ value: closingYear(row), label: closingYear(row) })) },
      { key: "quarters", label: "Kuartal", options: QUARTER_OPTIONS },
      ...(owners ? [{ key: "sales" as const, label: "Sales", options: salesOptions(owners, rows) }] : []),
      { key: "processes", label: "Sales process", options: PROCESS_OPTIONS },
      { key: "statuses", label: "Status", options: STATUS_OPTIONS },
    ],
    [rows, owners],
  );
  const toggle = (key: GroupKey, value: string) =>
    setFilter((current) => ({ ...current, [key]: current[key].includes(value) ? current[key].filter((item) => item !== value) : [...current[key], value] }));
  const filtered = Object.values(filter).some((selected) => selected.length > 0);

  return (
    <DataTable
      columns={columns}
      data={data}
      getRowId={(row) => row.id}
      searchPlaceholder="Cari opportunity…"
      rowNoun="opportunity"
      emptyMessage={filtered ? "Tidak ada opportunity yang cocok." : "Tidak ada opportunity."}
      toolbar={compact ? undefined : <MultiFilter groups={groups} selected={filter} onToggle={toggle} align="end" />}
      belowToolbar={
        filtered && (
          <div className="pb-3.5">
            <ActiveFilters groups={groups} selected={filter} onToggle={toggle} onClear={() => setFilter(EMPTY_OPPORTUNITY_FILTER)} />
          </div>
        )
      }
    />
  );
}
