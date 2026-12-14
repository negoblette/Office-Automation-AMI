import { Route } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { LinkTabs } from "@/components/shared/link-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listEngineerOpportunities } from "@/lib/services/engineer-opportunity";
import { OpportunityList } from "./opportunity-list";

export const metadata: Metadata = { title: "Pekerjaan per Opportunity" };

const TABS = [
  { key: "berjalan", label: "Berjalan", empty: "Tidak ada opportunity yang sedang dikerjakan" },
  { key: "selesai", label: "Selesai", empty: "Belum ada opportunity yang semua pekerjaannya selesai" },
  { key: "semua", label: "Semua", empty: "Belum ada pekerjaan engineer" },
] as const;

/**
 * Pekerjaan engineer per opportunity (2026-12-14): jalur pekerjaannya (Introduce → PoC → Tender → Implementation) dan posisinya
 * sekarang. Kepala Divisi Engineer & Admin melihat semua; engineer lain hanya opportunity yang punya pekerjaannya.
 */
export default async function EngineerOpportunitiesPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireEngineerPortal();
  const [{ tab }, rows] = await Promise.all([searchParams, listEngineerOpportunities(prisma, user)]);
  const tabs = TABS.map((item) => ({ ...item, rows: item.key === "semua" ? rows : rows.filter((row) => row.open === (item.key === "berjalan")) }));
  const active = tabs.find((item) => item.key === tab) ?? tabs[0];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Per Opportunity" breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Per Opportunity" }]} />
      <LinkTabs
        label="Status opportunity"
        active={active.key}
        tabs={tabs.map((item) => ({ key: item.key, label: item.label, href: `/engineer/opportunity?tab=${item.key}`, count: item.rows.length }))}
      />
      {active.rows.length === 0 ? <EmptyState look="card" icon={Route} title={active.empty} /> : <OpportunityList key={active.key} rows={active.rows} />}
    </div>
  );
}
