import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { CONNECT_STATUSES, type ConnectStatus } from "@/lib/google/setting-url";
import { getEngineerTimers } from "@/lib/services/engineer-setting";
import { getCalendarSettings } from "@/lib/services/workload-calendar";
import { listWorkloadCategories } from "@/lib/services/workload-category";
import { GoogleCalendarSection } from "./google-calendar-section";
import { TimersDialog } from "./timers-dialog";
import { WorkloadCategorySection } from "./workload-category-section";

export const metadata: Metadata = { title: "Engineer" };

const isConnectStatus = (value: unknown): value is ConnectStatus => typeof value === "string" && (CONNECT_STATUSES as readonly string[]).includes(value);

/** Setting → Engineer (2026-12-11): lama timer pekerjaan engineer; Google Calendar & kategori untuk Workload (2026-12-17). */
export default async function SettingEngineerPage({ searchParams }: { searchParams: Promise<{ google?: string | string[] }> }) {
  await requireAdmin();
  const [timers, calendar, categories, { google }] = await Promise.all([getEngineerTimers(prisma), getCalendarSettings(prisma), listWorkloadCategories(prisma), searchParams]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Engineer" breadcrumbs={[{ label: "Kontrol & Sistem" }, { label: "Setting", href: "/setting" }, { label: "Engineer" }]} />
      <section className="flex max-w-xl flex-wrap items-center justify-between gap-4 rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-labelledby="timer-implementation">
        <div>
          <h2 id="timer-implementation" className="font-semibold">
            Timer Implementation
          </h2>
          <p className="mt-1 text-2xl font-bold tabular-nums">{timers.implementationDays} hari</p>
          <p className="mt-1 text-sm text-muted-foreground">Hari kalender, sejak barang dikirim ke customer.</p>
        </div>
        <TimersDialog timers={timers} />
      </section>
      <GoogleCalendarSection settings={calendar} status={isConnectStatus(google) ? google : null} />
      <WorkloadCategorySection
        categories={categories.map(({ id, name, keywords, colorIds, sortOrder }) => ({ id, name, keywords, colorIds, sortOrder }))}
      />
    </div>
  );
}
