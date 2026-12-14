import { HardHat } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { LinkTabs } from "@/components/shared/link-tabs";
import { PageHeader } from "@/components/shared/page-header";
import type { EngineerJobStatus } from "@/generated/prisma/enums";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listEngineerJobs } from "@/lib/services/engineer-job";
import { leadsEngineers } from "@/lib/services/portal";
import { JobTable } from "./job-table";

export const metadata: Metadata = { title: "Pekerjaan Engineer" };

const TABS: { key: string; label: string; statuses: EngineerJobStatus[]; empty: string }[] = [
  { key: "menunggu", label: "Menunggu ditunjuk", statuses: ["REQUESTED"], empty: "Tidak ada permintaan yang menunggu" },
  { key: "berjalan", label: "Berjalan", statuses: ["ASSIGNED", "IN_PROGRESS"], empty: "Tidak ada pekerjaan yang berjalan" },
  { key: "diperiksa", label: "Menunggu diperiksa", statuses: ["REVIEW"], empty: "Tidak ada pekerjaan yang menunggu diperiksa" },
  { key: "selesai", label: "Selesai", statuses: ["DONE"], empty: "Belum ada pekerjaan yang selesai" },
  { key: "dibatalkan", label: "Dibatalkan", statuses: ["CANCELLED"], empty: "Tidak ada pekerjaan yang dibatalkan" },
];

/**
 * Daftar pekerjaan (Portal Engineer): Kepala Divisi Engineer & Admin melihat semua, termasuk yang menunggu ditunjuk;
 * engineer lain hanya yang ditugaskan kepadanya.
 */
export default async function EngineerJobsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requireEngineerPortal();
  const [{ tab }, jobs, isLead] = await Promise.all([searchParams, listEngineerJobs(prisma, user), leadsEngineers(prisma, user)]);
  const tabs = TABS.filter((item) => isLead || item.key !== "menunggu").map((item) => ({
    ...item,
    rows: jobs.filter((job) => item.statuses.includes(job.status)),
  }));
  // Tanpa pilihan: permintaan yang menunggu ditunjuk dulu (bila ada), selain itu pekerjaan yang berjalan.
  const fallback = tabs[0].key === "menunggu" && tabs[0].rows.length === 0 ? tabs[1] : tabs[0];
  const active = tabs.find((item) => item.key === tab) ?? fallback;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Pekerjaan" breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Pekerjaan" }]} />
      <LinkTabs
        label="Status pekerjaan"
        active={active.key}
        tabs={tabs.map((item) => ({ key: item.key, label: item.label, href: `/engineer/pekerjaan?tab=${item.key}`, count: item.rows.length }))}
      />
      {active.rows.length === 0 ? (
        <EmptyState look="card" icon={HardHat} title={active.empty} />
      ) : (
        <JobTable key={active.key} rows={active.rows} showEngineers={isLead} />
      )}
    </div>
  );
}
