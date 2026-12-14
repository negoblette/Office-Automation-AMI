import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { QuerySelect } from "@/components/shared/query-select";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { toJakartaIsoDate } from "@/lib/format";
import { getOrderReceiptDefaults, getOrderReceiptFormOptions, listReceivableOrders } from "@/lib/services/order-goods-queries";
import { OrderReceiptForm } from "./order-receipt-form";

export const metadata: Metadata = { title: "Terima Barang Pesanan" };

/** Catat barang pesanan customer yang datang (2026-12-11), hanya Operational. Barangnya tidak masuk Daftar Unit. */
export default async function ReceiveOrderPage({ searchParams }: { searchParams: Promise<{ pesanan?: string }> }) {
  const { user } = await requireInventory("operate");
  const [{ pesanan }, orders, options] = await Promise.all([searchParams, listReceivableOrders(prisma), getOrderReceiptFormOptions(prisma)]);
  const selected = orders.find((order) => order.value === pesanan)?.value;
  const defaults = selected ? await getOrderReceiptDefaults(prisma, selected) : null;
  const today = toJakartaIsoDate();
  const known = (id: string | null, list: { value: string }[]) => (list.some((option) => option.value === id) ? id! : "");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Terima Barang Pesanan"
        breadcrumbs={[
          { label: "Operasional & Aset" },
          { label: "Inventaris / Unit Demo", href: "/inventory" },
          { label: "Barang Pesanan", href: "/inventory/pesanan" },
          { label: "Terima Barang" },
        ]}
      />
      {orders.length === 0 ? (
        <EmptyState title="Tidak ada pesanan yang menunggu barang" description="Pesanan muncul di sini setelah opportunity-nya Win." />
      ) : (
        <div className="flex flex-col gap-2">
          <QuerySelect label="Pesanan" param="pesanan" value={selected} emptyLabel="Pilih pesanan…" options={orders} />
          {defaults && (
            <p className="text-sm text-ink-2">
              {[
                defaults.ordered.length > 0 && `Dipesan: ${defaults.ordered.join(", ")}`,
                defaults.received.length > 0 && `Sudah datang: ${defaults.received.join(", ")}`,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
        </div>
      )}
      {selected && defaults && (
        <OrderReceiptForm
          key={selected}
          opportunityId={selected}
          options={options}
          today={today}
          defaultValues={{
            ownership: "DISTRIBUTOR",
            ownerName: defaults.ownerName,
            contactName: "",
            senderName: "",
            receivedDate: today,
            picId: known(defaults.picId, options.pics),
            receiverId: known(user.employeeId, options.employees),
            note: "",
            completeness: "" as "COMPLETE",
            items: (defaults.remaining.length ? defaults.remaining : [{ deviceName: "", quantity: 1 }]).map((item) => ({ ...item, serials: "", condition: "GOOD", note: "" })),
          }}
        />
      )}
    </div>
  );
}
