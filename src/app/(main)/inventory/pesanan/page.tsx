import { PackagePlus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { LinkTabs } from "@/components/shared/link-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { formatDate, toJakartaIsoDate } from "@/lib/format";
import { listOpenOrders, listOrderReceipts, type OpenOrder } from "@/lib/services/order-goods-queries";
import { CancelSentButton, CompleteToggle, SentDialog } from "./order-actions";
import { ReceiptHistory } from "./receipt-history";

export const metadata: Metadata = { title: "Barang Pesanan" };

const TABS = ["menunggu", "pengiriman", "riwayat"] as const;
type Tab = (typeof TABS)[number];

const date = (iso: string) => formatDate(`${iso}T00:00:00Z`);

function OrderCard({ order, facts, children }: { order: OpenOrder; facts: (string | false | null)[]; children?: React.ReactNode }) {
  return (
    <li className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 rounded-2xl bg-card p-5 shadow-card">
      <div className="min-w-56 flex-1">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link href={`/inventory/pesanan/${order.opportunityId}`} className="font-semibold break-words underline-offset-4 hover:underline">
            {order.title}
          </Link>
          <StatusBadge variant={order.badge.variant}>{order.badge.label}</StatusBadge>
        </p>
        <p className="mt-0.5 text-sm text-muted-foreground">
          {[`Engineer ${order.engineers.join(", ") || "belum ditunjuk"}`, `Sales ${order.salesName}`].join(" · ")}
        </p>
        <ul className="mt-2 flex flex-col gap-0.5 text-sm">
          {facts.filter(Boolean).map((fact) => (
            <li key={String(fact)} className="break-words">
              {fact}
            </li>
          ))}
        </ul>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </li>
  );
}

/** Yang ditunggu dari engineer sebelum barang bisa dikirim, atau jadwalnya. */
function scheduleText(order: OpenOrder): string {
  if (!order.assigned) return "Menunggu engineer ditunjuk";
  if (!order.deliveryPlan) return "Menunggu jadwal kirim dari engineer";
  return `Jadwal kirim ${date(order.deliveryPlan)}`;
}

/**
 * Barang Pesanan (2026-12-11): barang yang dibeli untuk customer. Operational mencatat kedatangannya dan mengirim sesuai jadwal
 * engineer; Admin hanya melihat (dan menghapus yang salah catat).
 */
export default async function OrderGoodsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { user, access } = await requireInventory("manage");
  const [{ tab }, orders, receipts] = await Promise.all([searchParams, listOpenOrders(prisma), listOrderReceipts(prisma)]);
  const active: Tab = TABS.find((key) => key === tab) ?? "menunggu";
  const today = toJakartaIsoDate();
  const waiting = orders.filter((order) => order.arrivalPending);
  // Jadwal terdekat dulu, lalu yang belum dijadwalkan; yang sudah dikirim tampil sampai barangnya terpasang.
  const toSend = orders
    .filter((order) => !order.arrivalPending && order.deliveryStatus === "PENDING")
    .sort((a, b) => (a.deliveryPlan ?? "9999").localeCompare(b.deliveryPlan ?? "9999"));
  const sent = orders.filter((order) => order.deliveryStatus === "DONE" && !order.installed);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Barang Pesanan"
        breadcrumbs={[{ label: "Operasional & Aset" }, { label: "Inventaris / Unit Demo", href: "/inventory" }, { label: "Barang Pesanan" }]}
        actions={
          access.isOperational ? (
            <Link href="/inventory/pesanan/terima" className={buttonVariants({ size: "lg" })}>
              <PackagePlus aria-hidden /> Terima Barang
            </Link>
          ) : undefined
        }
      />
      <LinkTabs
        label="Barang pesanan"
        active={active}
        tabs={[
          { key: "menunggu", label: "Menunggu barang", href: "/inventory/pesanan", count: waiting.length },
          { key: "pengiriman", label: "Pengiriman", href: "/inventory/pesanan?tab=pengiriman", count: toSend.length },
          { key: "riwayat", label: "Riwayat penerimaan", href: "/inventory/pesanan?tab=riwayat" },
        ]}
      />

      {active === "menunggu" &&
        (waiting.length === 0 ? (
          <EmptyState title="Tidak ada pesanan yang menunggu barang" />
        ) : (
          <ul className="flex flex-col gap-3">
            {waiting.map((order) => (
              <OrderCard
                key={order.jobId}
                order={order}
                facts={[
                  order.ordered.length > 0 && `Dipesan: ${order.ordered.join(", ")}`,
                  order.received.length > 0 && `Sudah datang: ${order.received.join(", ")}`,
                ]}
              >
                {access.isOperational && (
                  <>
                    {order.received.length > 0 && <CompleteToggle opportunityId={order.opportunityId} complete={false} />}
                    <Link href={`/inventory/pesanan/terima?pesanan=${order.opportunityId}`} className={buttonVariants()}>
                      <PackagePlus aria-hidden /> Terima Barang
                    </Link>
                  </>
                )}
              </OrderCard>
            ))}
          </ul>
        ))}

      {active === "pengiriman" &&
        (toSend.length + sent.length === 0 ? (
          <EmptyState title="Tidak ada barang yang perlu dikirim" />
        ) : (
          <div className="flex flex-col gap-6">
            {toSend.length > 0 && (
              <ul className="flex flex-col gap-3">
                {toSend.map((order) => (
                  <OrderCard
                    key={order.jobId}
                    order={order}
                    facts={[
                      order.deliveryPlan && order.deliveryPlan < today ? `${scheduleText(order)} (lewat)` : scheduleText(order),
                      order.installPlan && `Jadwal pasang ${date(order.installPlan)}`,
                      order.stagingPending && "Staging belum selesai",
                      order.received.length > 0 && `Barang: ${order.received.join(", ")}`,
                    ]}
                  >
                    {access.isOperational && order.assigned && order.deliveryPlan && <SentDialog jobId={order.jobId} title={order.title} arrivedDate={order.arrivedDate} />}
                  </OrderCard>
                ))}
              </ul>
            )}
            {sent.length > 0 && (
              <section className="flex flex-col gap-3">
                <h2 className="text-[19px] font-semibold">Sudah dikirim</h2>
                <ul className="flex flex-col gap-3">
                  {sent.map((order) => (
                    <OrderCard
                      key={order.jobId}
                      order={order}
                      facts={[
                        order.sentDate && `Dikirim ${date(order.sentDate)}`,
                        order.installPlan && `Jadwal pasang ${date(order.installPlan)}`,
                        order.dueDate && `Batas Implementation ${date(order.dueDate)}`,
                      ]}
                    >
                      {access.isOperational && <CancelSentButton jobId={order.jobId} />}
                    </OrderCard>
                  ))}
                </ul>
              </section>
            )}
          </div>
        ))}

      {active === "riwayat" && <ReceiptHistory rows={receipts} isOperational={access.isOperational} isAdmin={user.role === "ADMIN"} />}
    </div>
  );
}
