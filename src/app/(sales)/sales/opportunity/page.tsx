import { Handshake, Percent, Plus, Target, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { listSalesOwners, seesAllSales } from "@/lib/services/portal";
import { listOpportunities, summarizeOpportunities } from "@/lib/services/sales-opportunity";
import { OpportunityTable } from "./opportunity-table";

export const metadata: Metadata = { title: "Opportunity" };

/** Opportunity (Portal Sales Tahap 3): staf Sales melihat miliknya; Kepala Divisi Sales & Admin melihat semua. */
export default async function OpportunityPage() {
  const user = await requireSalesPortal();
  const year = Number(toJakartaIsoDate().slice(0, 4));
  const [rows, seeAll] = await Promise.all([listOpportunities(prisma, user), seesAllSales(prisma, user)]);
  const owners = seeAll ? (await listSalesOwners(prisma)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  const summary = summarizeOpportunities(rows, year);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Opportunity"
        description={seeAll ? "Semua opportunity tim Sales." : "Opportunity milik Anda. Hanya terlihat oleh Anda, Kepala Divisi Sales, dan Admin."}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Opportunity" }]}
        actions={
          <Link href="/sales/opportunity/baru" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden /> Tambah Opportunity
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Pipeline (Pending)" value={formatRupiah(summary.pendingAmount)} icon={Handshake} footer={`${summary.pendingCount} opportunity berjalan`} />
        <StatCard label="Forecast tertimbang" value={formatRupiah(summary.weightedAmount)} icon={Target} footer="Nilai × win rate stage" />
        <StatCard label={`Win ${year}`} value={formatRupiah(summary.wonAmount)} icon={Trophy} tone="success" footer={`${summary.wonCount} opportunity Win`} />
        <StatCard
          label={`Keberhasilan ${year}`}
          value={summary.winRate === null ? "—" : `${summary.winRate}%`}
          icon={Percent}
          tone="neutral"
          footer={`${summary.wonCount} Win · ${summary.lostCount} Lost`}
        />
      </div>

      {rows.length === 0 ? (
        <EmptyState look="card" icon={Handshake} title="Belum ada opportunity" description="Catat peluang penjualan ke customer lewat tombol Tambah Opportunity." />
      ) : (
        <OpportunityTable rows={rows} owners={owners} />
      )}
    </div>
  );
}
