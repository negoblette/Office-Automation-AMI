import { PackagePlus, Printer } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JobEventList } from "@/components/engineer/job-events";
import { GoodsFacts } from "@/components/engineer/job-goods";
import { OrderItemsTable, OrderReceiptList } from "@/components/shared/order-goods-detail";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { buttonVariants } from "@/components/ui/button";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { getOrderDetail } from "@/lib/services/order-goods-queries";
import { CancelSentButton, CompleteToggle, DeleteOrderReceiptDialog, SentDialog } from "../order-actions";

export const metadata: Metadata = { title: "Detail Barang Pesanan" };

const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const HEADING = "text-[19px] font-semibold";

/**
 * Detail satu barang pesanan (2026-12-11): yang dipesan & datang, tiap penerimaan, dan riwayatnya. Admin & Operational; tombolnya
 * hanya untuk Operational, hapus penerimaan hanya Admin. Tanpa harga.
 */
export default async function OrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { user, access } = await requireInventory("manage");
  const { id } = await params;
  const order = await getOrderDetail(prisma, id);
  if (!order) notFound();
  const { job, receipts } = order;
  const latestId = receipts.at(-1)?.id;
  const badge = job?.goods ?? (order.complete ? { label: "Sudah lengkap", variant: "success" as const } : { label: receipts.length > 0 ? "Datang sebagian" : "Belum datang", variant: "pending" as const });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={order.title}
        breadcrumbs={[
          { label: "Operasional & Aset" },
          { label: "Inventaris / Unit Demo", href: "/inventory" },
          { label: "Barang Pesanan", href: "/inventory/pesanan" },
          { label: order.title },
        ]}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
            {[job ? `Engineer ${job.engineers.join(", ") || "belum ditunjuk"}` : "Tanpa Implementation", `Sales ${order.salesName}`].join(" · ")}
          </span>
        }
        actions={
          access.isOperational && (
            <>
              {order.receivable && (
                <Link href={`/inventory/pesanan/terima?pesanan=${order.opportunityId}`} className={buttonVariants()}>
                  <PackagePlus aria-hidden /> Terima Barang
                </Link>
              )}
              {job?.canSend && <SentDialog jobId={job.id} title={order.title} arrivedDate={job.goods.arrival.date} />}
              {job?.canCancelSent && <CancelSentButton jobId={job.id} />}
            </>
          )
        }
      />

      <section className={CARD}>
        <h2 className={HEADING}>Barang</h2>
        {job && <GoodsFacts job={job} className="mt-4" />}
        <OrderItemsTable ordered={order.items} receipts={receipts} className="mt-4" />
      </section>

      <section className={CARD}>
        <h2 className={HEADING}>Penerimaan</h2>
        {receipts.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Belum ada barang yang diterima.</p>
        ) : (
          <OrderReceiptList
            detailed
            receipts={receipts}
            className="mt-4"
            actions={(receipt) => (
              <>
                {access.isOperational && receipt.id === latestId && <CompleteToggle opportunityId={order.opportunityId} complete={order.complete} />}
                <Link href={`/cetak/barang-pesanan/${receipt.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })} aria-label={`Cetak HAF ${receipt.hafNumber}`}>
                  <Printer aria-hidden /> Cetak HAF
                </Link>
                {user.role === "ADMIN" && <DeleteOrderReceiptDialog receiptId={receipt.id} hafNumber={receipt.hafNumber} receivedDate={receipt.receivedDate} />}
              </>
            )}
          />
        )}
      </section>

      {order.history.length > 0 && (
        <section className={CARD}>
          <h2 className={HEADING}>Riwayat</h2>
          <div className="mt-4">
            <JobEventList events={order.history} />
          </div>
        </section>
      )}
    </div>
  );
}
