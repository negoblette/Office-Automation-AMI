import { StatusBadge } from "@/components/shared/status-badge";
import { TableScroll } from "@/components/shared/table-scroll";
import { RETURN_CONDITION_LABEL, RETURN_CONDITION_VARIANT } from "@/lib/demo-loan";
import { formatDate } from "@/lib/format";
import { matchOrderItems } from "@/lib/order-goods";
import type { OrderReceiptView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";

const quantityText = (quantity: number) => quantity.toLocaleString("id-ID");

type OrderedItem = { id: string; description: string; sku: string | null; quantity: number; categoryLabel: string };

/** Barang yang dipesan dibandingkan dengan yang sudah datang. Barang datang yang namanya tidak ada di pesanan tampil di bawah. */
export function OrderItemsTable({ ordered, receipts, className }: { ordered: OrderedItem[]; receipts: OrderReceiptView[]; className?: string }) {
  const { rows, extra } = matchOrderItems(ordered, receipts.flatMap((receipt) => receipt.items));
  if (rows.length + extra.length === 0) return <p className={cn("text-sm text-muted-foreground", className)}>Belum ada barang di pesanan ini.</p>;
  return (
    <TableScroll label="Barang pesanan" className={cn("rounded-xl border border-border", className)}>
      <table className="w-full min-w-[560px] text-sm">
        <thead className="bg-muted/60 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase">
          <tr>
            <th className="px-4 py-3">Nama barang</th>
            <th className="px-4 py-3">Jenis</th>
            <th className="px-4 py-3">SKU</th>
            <th className="px-4 py-3 text-right">Dipesan</th>
            <th className="px-4 py-3 text-right">Datang</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id} className="border-t border-border align-top">
              <td className="px-4 py-3 font-medium wrap-anywhere">{item.description}</td>
              <td className="px-4 py-3">{item.categoryLabel}</td>
              <td className="px-4 py-3 font-mono text-xs wrap-anywhere">{item.sku ?? "—"}</td>
              <td className="px-4 py-3 text-right tabular-nums">{quantityText(item.quantity)}</td>
              <td className={cn("px-4 py-3 text-right font-semibold tabular-nums", item.received < item.quantity && "text-warning")}>{quantityText(item.received)}</td>
            </tr>
          ))}
          {extra.map((item) => (
            <tr key={item.deviceName} className="border-t border-border align-top">
              <td className="px-4 py-3 font-medium wrap-anywhere">{item.deviceName}</td>
              <td className="px-4 py-3 text-muted-foreground" colSpan={2}>
                Nama tidak ada di pesanan
              </td>
              <td className="px-4 py-3 text-right">—</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums">{quantityText(item.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}

/** Isi tiap kedatangan barang. `detailed` menambah kontak, pengirim, penerima & PIC; `actions` = tombol per penerimaan. */
export function OrderReceiptList({ receipts, detailed = false, actions, className }: {
  receipts: OrderReceiptView[];
  detailed?: boolean;
  actions?: (receipt: OrderReceiptView) => React.ReactNode;
  className?: string;
}) {
  return (
    <ul className={cn("flex flex-col divide-y divide-border rounded-xl border border-border px-4", className)}>
      {receipts.map((receipt) => (
        <li key={receipt.id} className="py-3 text-sm">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <p className="text-xs text-muted-foreground">
              Diterima {formatDate(`${receipt.receivedDate}T00:00:00Z`)} dari {receipt.ownerName} · {receipt.preparedByName} · <span className="font-mono">{receipt.hafNumber}</span>
            </p>
            {actions && <div className="flex flex-wrap gap-1">{actions(receipt)}</div>}
          </div>
          <ul className="mt-1.5 flex flex-col gap-1.5">
            {receipt.items.map((item) => (
              <li key={item.id}>
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-medium break-words">{item.deviceName}</span>
                  <span className="text-muted-foreground tabular-nums">×{quantityText(item.quantity)}</span>
                  <StatusBadge variant={RETURN_CONDITION_VARIANT[item.condition]}>{RETURN_CONDITION_LABEL[item.condition]}</StatusBadge>
                </span>
                {item.serials.length > 0 && <span className="block text-xs break-words text-muted-foreground">SN {item.serials.join(", ")}</span>}
                {item.note && <span className="block break-words text-ink-2">{item.note}</span>}
              </li>
            ))}
          </ul>
          {detailed && (
            <p className="mt-2 text-xs break-words text-muted-foreground">
              {[`Kontak ${receipt.contactName}`, receipt.senderName && `Pengirim ${receipt.senderName}`, `Diterima oleh ${receipt.receiverName}`, `PIC ${receipt.picName}`].filter(Boolean).join(" · ")}
            </p>
          )}
          {receipt.note && <p className="mt-1.5 break-words whitespace-pre-line text-ink-2">{receipt.note}</p>}
        </li>
      ))}
    </ul>
  );
}
