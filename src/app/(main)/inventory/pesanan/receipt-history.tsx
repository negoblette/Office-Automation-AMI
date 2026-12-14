"use client";

import { Printer } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { StatusBadge } from "@/components/shared/status-badge";
import { DataTable, dataTableColumnHelper } from "@/components/table/data-table";
import { buttonVariants } from "@/components/ui/button";
import { RETURN_CONDITION_LABEL, RETURN_CONDITION_VARIANT } from "@/lib/demo-loan";
import { formatDate } from "@/lib/format";
import type { OrderReceiptRow } from "@/lib/services/order-goods-queries";
import { CompleteToggle, DeleteOrderReceiptDialog } from "./order-actions";

const col = dataTableColumnHelper<OrderReceiptRow>();

/** Riwayat penerimaan barang pesanan, terbaru dulu. */
export function ReceiptHistory({ rows, isOperational, isAdmin }: { rows: OrderReceiptRow[]; isOperational: boolean; isAdmin: boolean }) {
  const columns = useMemo(
    () =>
      col.columns([
        col.accessor((row) => `${row.title} ${row.hafNumber} ${row.ownerName} ${row.contactName}`, {
          id: "order",
          header: "Customer",
          sortFn: (a, b) => a.original.title.localeCompare(b.original.title, "id"),
          cell: ({ row }) => (
            <div className="min-w-48">
              <Link href={`/inventory/pesanan/${row.original.opportunityId}`} className="font-semibold underline-offset-4 hover:underline">
                {row.original.title}
              </Link>
              <p className="text-xs text-ink-3">Dari {row.original.ownerName}</p>
              <p className="font-mono text-xs text-ink-3">{row.original.hafNumber}</p>
            </div>
          ),
        }),
        col.accessor((row) => row.items.map((item) => item.name).join(" "), {
          id: "items",
          header: "Barang",
          cell: ({ row }) => (
            <ul className="flex min-w-48 flex-col gap-1">
              {row.original.items.map((item) => (
                <li key={item.id} className="text-sm">
                  {item.name} <span className="text-ink-3 tabular-nums">×{item.quantity.toLocaleString("id-ID")}</span>
                  {item.condition !== "GOOD" && (
                    <span className="mt-0.5 block text-xs text-ink-2">
                      <StatusBadge variant={RETURN_CONDITION_VARIANT[item.condition]}>{RETURN_CONDITION_LABEL[item.condition]}</StatusBadge> {item.note}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ),
        }),
        col.accessor("receivedDate", {
          header: "Diterima",
          enableGlobalFilter: false,
          cell: ({ row }) => (
            <div className="whitespace-nowrap">
              <p>{formatDate(`${row.original.receivedDate}T00:00:00Z`, "short")}</p>
              <p className="text-xs text-ink-3">{row.original.preparedByName}</p>
            </div>
          ),
        }),
        col.accessor((row) => (row.orderComplete ? "Lengkap" : "Belum lengkap"), {
          id: "complete",
          header: "Kelengkapan",
          cell: ({ row }) => <StatusBadge variant={row.original.orderComplete ? "success" : "warning"}>{row.original.orderComplete ? "Lengkap" : "Belum lengkap"}</StatusBadge>,
        }),
        col.display({
          id: "actions",
          header: () => <span className="sr-only">Aksi</span>,
          cell: ({ row }) => (
            <div className="flex flex-wrap justify-end gap-1">
              {isOperational && row.original.latest && <CompleteToggle opportunityId={row.original.opportunityId} complete={row.original.orderComplete} />}
              <Link
                href={`/cetak/barang-pesanan/${row.original.id}`}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
                aria-label={`Cetak HAF ${row.original.hafNumber}`}
              >
                <Printer aria-hidden /> Cetak HAF
              </Link>
              {isAdmin && <DeleteOrderReceiptDialog receiptId={row.original.id} hafNumber={row.original.hafNumber} receivedDate={row.original.receivedDate} />}
            </div>
          ),
        }),
      ]),
    [isOperational, isAdmin],
  );
  return (
    <DataTable
      columns={columns}
      data={rows}
      getRowId={(row) => row.id}
      searchPlaceholder="Cari customer, barang, nomor HAF…"
      rowNoun="penerimaan"
      emptyMessage="Belum ada barang pesanan yang diterima."
    />
  );
}
