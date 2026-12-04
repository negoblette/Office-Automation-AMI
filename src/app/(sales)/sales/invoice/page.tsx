import { FileClock, FileCheck2 } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah } from "@/lib/format";
import { seesAllSales } from "@/lib/services/portal";
import { listOpportunities } from "@/lib/services/sales-opportunity";
import { InvoiceTable } from "./invoice-table";

export const metadata: Metadata = { title: "Pending Invoice" };

/**
 * Pending Invoice (2026-12-04): opportunity Win yang belum dibuatkan invoice. Dicentang = sudah di-invoice → dihitung
 * revenue di laporan (per tanggal termin pembayaran, sisanya per tanggal invoice). Hak lihat sama dengan Opportunity.
 */
export default async function PendingInvoicePage() {
  const user = await requireSalesPortal();
  const [rows, seeAll] = await Promise.all([listOpportunities(prisma, user), seesAllSales(prisma, user)]);
  const won = rows.filter((row) => row.status === "WON");
  const pending = won.filter((row) => !row.invoicedAt);
  const sum = (list: typeof won) => list.reduce((total, row) => total + row.amount, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pending Invoice"
        description="Opportunity Win yang belum dibuatkan invoice. Centang setelah invoice dibuat supaya masuk revenue."
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Pending Invoice" }]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label="Belum di-invoice" value={formatRupiah(sum(pending))} icon={FileClock} tone="warning" footer={`${pending.length} opportunity Win`} />
        <StatCard label="Sudah di-invoice" value={formatRupiah(sum(won) - sum(pending))} icon={FileCheck2} tone="success" footer={`${won.length - pending.length} opportunity`} />
      </div>
      <InvoiceTable rows={won} showOwner={seeAll} />
    </div>
  );
}
