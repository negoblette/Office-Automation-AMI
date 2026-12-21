import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { CONNECT_STATUSES, type ConnectStatus } from "@/lib/google/setting-url";
import { getCalendarSettings } from "@/lib/services/workload-calendar";
import { listWorkloadCategories } from "@/lib/services/workload-category";
import { GoogleCalendarSection } from "./google-calendar-section";
import { WorkloadCategorySection } from "./workload-category-section";

export const metadata: Metadata = { title: "Engineer" };

const isConnectStatus = (value: unknown): value is ConnectStatus => typeof value === "string" && (CONNECT_STATUSES as readonly string[]).includes(value);

/**
 * Setting → Engineer: Google Calendar & kategori untuk Workload (2026-12-17). Kartu Timer Implementation dihapus 2026-12-18 —
 * batasnya kini tanggal selesai langkah Penjadwalan; lama timer Operational (PO → dikirim) ditambahkan di sini bersama fitur PO.
 */
export default async function SettingEngineerPage({ searchParams }: { searchParams: Promise<{ google?: string | string[] }> }) {
  await requireAdmin();
  const [calendar, categories, { google }] = await Promise.all([getCalendarSettings(prisma), listWorkloadCategories(prisma), searchParams]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Engineer" breadcrumbs={[{ label: "Kontrol & Sistem" }, { label: "Setting", href: "/setting" }, { label: "Engineer" }]} />
      <GoogleCalendarSection settings={calendar} status={isConnectStatus(google) ? google : null} />
      <WorkloadCategorySection
        categories={categories.map(({ id, name, keywords, colorIds, sortOrder }) => ({ id, name, keywords, colorIds, sortOrder }))}
      />
    </div>
  );
}
