import { AlarmClock, CalendarCheck, CalendarClock, CalendarDays } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { activityFormOptions, listActivities, summarizeActivities } from "@/lib/services/sales-activity";
import { ActivityDialog, ActivityList } from "./activity-ui";

export const metadata: Metadata = { title: "Aktivitas" };

/** Aktivitas sales (Portal Sales Tahap 4): staf Sales melihat miliknya; Kepala Divisi Sales & Admin melihat semua. */
export default async function SalesActivityPage() {
  const user = await requireSalesPortal();
  const [rows, options] = await Promise.all([listActivities(prisma, user), activityFormOptions(prisma, user)]);
  const summary = summarizeActivities(rows);
  const defaultOwnerId = options.owners?.some((o) => o.value === user.id) ? user.id : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Aktivitas"
        description={options.owners ? "Telepon, meeting, kunjungan, dan demo seluruh tim Sales." : "Telepon, meeting, kunjungan, dan demo Anda ke customer."}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Aktivitas" }]}
        actions={<ActivityDialog options={options} defaultOwnerId={defaultOwnerId} />}
      />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Terlambat" value={summary.overdue} unit="rencana" icon={AlarmClock} tone={summary.overdue ? "danger" : "neutral"} footer="Lewat waktu, belum diisi hasil" />
        <StatCard label="Hari ini" value={summary.today} unit="rencana" icon={CalendarClock} />
        <StatCard label="Akan datang" value={summary.upcoming} unit="rencana" icon={CalendarDays} />
        <StatCard label="Selesai bulan ini" value={summary.doneThisMonth} unit="aktivitas" icon={CalendarCheck} tone="success" />
      </div>

      <ActivityList rows={rows} options={options} filters emptyText="Tidak ada aktivitas untuk filter ini." />
    </div>
  );
}
