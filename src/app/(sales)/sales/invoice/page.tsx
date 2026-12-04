import { CalendarClock, FileCheck2, FileClock } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { seesAllSales } from "@/lib/services/portal";
import { type InvoiceUnitRow, listInvoiceUnits } from "@/lib/services/sales-opportunity";
import { InvoiceTable } from "./invoice-table";

export const metadata: Metadata = { title: "Pending Invoice" };

/**
 * Pending Invoice per tagihan (2026-12-04, revisi #3): setiap termin opportunity Win (atau item tanpa termin) ditandai
 * sendiri setelah invoice-nya dibuat → dihitung revenue di tanggal invoice. Hak lihat sama dengan Opportunity.
 */
export default async function PendingInvoicePage() {
  const user = await requireSalesPortal();
  const [units, seeAll] = await Promise.all([listInvoiceUnits(prisma, user), seesAllSales(prisma, user)]);
  const today = toJakartaIsoDate();
  const pending = units.filter((unit) => !unit.invoicedAt);
  const due = pending.filter((unit) => unit.dueDate !== null && unit.dueDate <= today);
  const done = units.filter((unit) => unit.invoicedAt);
  const sum = (list: InvoiceUnitRow[]) => list.reduce((total, unit) => total + unit.amount, 0);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pending Invoice"
        description="Tagihan opportunity Win per termin pembayaran. Centang setiap termin setelah invoice-nya dibuat supaya masuk revenue."
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Pending Invoice" }]}
      />
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Belum di-invoice" value={formatRupiah(sum(pending))} icon={FileClock} tone="warning" footer={`${pending.length} tagihan`} />
        <StatCard
          label="Sudah jatuh tempo"
          value={formatRupiah(sum(due))}
          icon={CalendarClock}
          tone={due.length ? "danger" : "neutral"}
          footer={`${due.length} tagihan belum di-invoice`}
        />
        <StatCard label="Sudah di-invoice" value={formatRupiah(sum(done))} icon={FileCheck2} tone="success" footer={`${done.length} tagihan`} />
      </div>
      <InvoiceTable units={units} showOwner={seeAll} today={today} />
    </div>
  );
}
