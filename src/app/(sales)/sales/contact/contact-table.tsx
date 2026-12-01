"use client";

import { ChevronRight, Mail, Phone } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SelectField } from "@/components/form/select-field";
import { PersonCell } from "@/components/shared/person-cell";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import type { SalesContactRow } from "@/lib/services/sales-contact";

const col = dataTableColumnHelper<SalesContactRow>();

function buildColumns(showOwner: boolean) {
  return col.columns([
    col.accessor((row) => `${row.fullName} ${row.position ?? ""} ${row.department ?? ""}`, {
      id: "contact",
      header: "Contact",
      sortFn: (a, b) => a.original.fullName.localeCompare(b.original.fullName, "id"),
      cell: ({ row }) => (
        <Link href={`/sales/contact/${row.original.id}`} className="block rounded-md hover:underline">
          <PersonCell name={row.original.fullName} subtitle={[row.original.position, row.original.department].filter(Boolean).join(" · ") || "—"} />
        </Link>
      ),
    }),
    col.accessor((row) => row.customer.name, {
      id: "customer",
      header: "Customer",
      cell: ({ getValue }) => <span className="font-medium text-foreground">{getValue()}</span>,
    }),
    col.accessor((row) => `${row.phone ?? ""} ${row.email ?? ""}`, {
      id: "reach",
      header: "Telepon & Email",
      enableSorting: false,
      cell: ({ row }) =>
        row.original.phone || row.original.email ? (
          <div className="flex min-w-40 flex-col gap-0.5 text-sm">
            {row.original.phone && (
              <span className="inline-flex items-center gap-1.5">
                <Phone className="size-3.5 text-ink-3" aria-hidden /> {row.original.phone}
              </span>
            )}
            {row.original.email && (
              <span className="inline-flex items-center gap-1.5 break-all">
                <Mail className="size-3.5 shrink-0 text-ink-3" aria-hidden /> {row.original.email}
              </span>
            )}
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    }),
    ...(showOwner ? [col.accessor("ownerName", { header: "Sales" })] : []),
    col.display({
      id: "open",
      header: () => <span className="sr-only">Detail</span>,
      cell: ({ row }) => (
        <Link
          href={`/sales/contact/${row.original.id}`}
          className="inline-flex size-9 items-center justify-center rounded-lg text-ink-3 hover:bg-panel hover:text-ink"
          aria-label={`Detail ${row.original.fullName}`}
        >
          <ChevronRight className="size-4" aria-hidden />
        </Link>
      ),
    }),
  ]);
}

/** Daftar contact. `owners` diisi untuk Kepala Divisi Sales & Admin: kolom Sales + filter per sales. */
export function ContactTable({ rows, owners }: { rows: SalesContactRow[]; owners?: { value: string; label: string }[] }) {
  const showOwner = Boolean(owners);
  const columns = useMemo(() => buildColumns(showOwner), [showOwner]);
  const [owner, setOwner] = useState("ALL");
  const data = useMemo(() => (owner === "ALL" ? rows : rows.filter((row) => row.ownerId === owner)), [rows, owner]);

  return (
    <DataTable
      columns={columns}
      data={data}
      getRowId={(row) => row.id}
      searchPlaceholder="Cari nama, customer, jabatan, telepon, email…"
      rowNoun="contact"
      emptyMessage="Belum ada contact."
      toolbar={
        owners && (
          <SelectField
            options={[{ value: "ALL", label: "Semua sales" }, ...owners]}
            value={owner}
            onChange={(value) => setOwner(value ?? "ALL")}
            className="w-48"
            aria-label="Filter sales"
          />
        )
      }
    />
  );
}
