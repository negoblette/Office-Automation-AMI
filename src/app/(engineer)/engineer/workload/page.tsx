import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { LinkTabs } from "@/components/shared/link-tabs";
import { PageHeader } from "@/components/shared/page-header";
import { QuerySelect } from "@/components/shared/query-select";
import { buttonVariants } from "@/components/ui/button";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDateTime, formatTime } from "@/lib/format";
import { getWorkload, type Workload, type WorkloadQuery } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import { UNCATEGORIZED, type WorkloadView } from "@/lib/workload";
import { AgendaCalendar } from "./agenda-calendar";
import { CategoryChart, LoadChart } from "./workload-charts";

export const metadata: Metadata = { title: "Workload" };

const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const SETTING_HREF = "/setting/engineer#google-calendar";
const navLinkClass =
  "flex size-11 items-center justify-center rounded-[14px] text-ink-2 transition-colors duration-300 hover:bg-ink/[0.07] hover:text-ink focus-visible:outline-2 focus-visible:outline-ink";

const monthLabel = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
const dayMonthYear = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const dateLabel = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

function periodLabel(period: Workload["period"]): string {
  if (period.view === "bulan") return monthLabel.format(utc(period.from));
  return `${dayMonth.format(utc(period.from))} – ${dayMonthYear.format(utc(period.to))}`;
}

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

/** Agenda yang belum ada pemilik / kategorinya di periode ini (Kepala Divisi Engineer & Admin), supaya aturannya dirapikan. */
function AttentionList({ attention, isAdmin }: { attention: Workload["attention"]; isAdmin: boolean }) {
  return (
    <section className={CARD} aria-labelledby="perlu-dirapikan">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="perlu-dirapikan" className="text-[19px] font-semibold">
          Perlu dirapikan <span className="font-normal text-muted-foreground">({attention.total})</span>
        </h2>
        {isAdmin && (
          <Link href={SETTING_HREF} className="text-sm font-semibold text-brand-deep hover:underline">
            Atur kalender & kategori
          </Link>
        )}
      </div>
      <p className="mb-3 text-sm text-muted-foreground">Tidak masuk hitungan engineer mana pun bila tanpa pemilik.</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="text-left text-xs text-muted-foreground uppercase">
            <tr className="border-b border-border">
              <th className="py-2 pr-3">Tanggal</th>
              <th className="py-2 pr-3">Agenda</th>
              <th className="py-2 pr-3">Kalender</th>
              <th className="py-2">Kurang</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {attention.rows.map((row) => (
              <tr key={row.id}>
                <td className="py-2 pr-3 whitespace-nowrap tabular-nums">
                  {dateLabel.format(new Date(row.start))}
                  {!row.allDay && <span className="block text-xs text-muted-foreground">{`${formatTime(row.start)}–${formatTime(row.end)}`}</span>}
                </td>
                <td className="py-2 pr-3 break-words">{row.title}</td>
                <td className="py-2 pr-3 break-words">{row.calendarName}</td>
                <td className="py-2">{[row.noOwner && "Pemilik", row.noCategory && "Kategori"].filter(Boolean).join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {attention.total > attention.rows.length && <p className="mt-2 text-xs text-muted-foreground">Menampilkan {attention.rows.length} pertama.</p>}
    </section>
  );
}

/**
 * Workload Engineer (Tahap 2, 2026-12-17): agenda Google Calendar per minggu / bulan dan beban tiap engineer. Kepala Divisi
 * Engineer & Admin melihat semua engineer; engineer lain hanya agenda & bebannya sendiri.
 */
export default async function WorkloadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireEngineerPortal();
  const params = await searchParams;
  const query: WorkloadQuery = { tampilan: one(params.tampilan), tanggal: one(params.tanggal), engineer: one(params.engineer), kategori: one(params.kategori) };
  const data = await getWorkload(prisma, user, query);
  const { period } = data;

  /** Tautan halaman ini dengan sebagian isian diganti; filter lain tetap. */
  const hrefWith = (changes: Partial<WorkloadQuery>) => {
    const next = { tampilan: data.view, tanggal: query.tanggal, engineer: data.selectedEngineer ?? undefined, kategori: data.selectedCategory ?? undefined, ...changes };
    const search = new URLSearchParams(Object.entries(next).filter((entry): entry is [string, string] => Boolean(entry[1])));
    return `/engineer/workload?${search.toString()}`;
  };
  const viewTabs: { key: WorkloadView; label: string }[] = [
    { key: "minggu", label: "Minggu" },
    { key: "bulan", label: "Bulan" },
  ];

  const header = (
    <PageHeader
      title="Workload"
      breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Workload" }]}
      actions={
        data.isAdmin && (
          <Link href={SETTING_HREF} className={buttonVariants({ variant: "outline", size: "lg" })}>
            Atur kalender
          </Link>
        )
      }
    />
  );

  if (!data.connected || data.calendarCount === 0) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState
          look="card"
          icon={CalendarDays}
          title="Belum ada kalender yang dibaca"
          description={data.isAdmin ? "Hubungkan akun Google dan pilih kalender tim di Setting → Engineer." : "Admin perlu menghubungkan Google Calendar terlebih dahulu."}
          action={
            data.isAdmin && (
              <Link href={SETTING_HREF} className={buttonVariants({ size: "lg" })}>
                Buka Setting → Engineer
              </Link>
            )
          }
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {header}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <LinkTabs label="Tampilan" active={data.view} tabs={viewTabs.map((tab) => ({ ...tab, href: hrefWith({ tampilan: tab.key }) }))} />
          <nav aria-label="Pilih periode" className="flex items-center gap-1">
            <Link href={hrefWith({ tanggal: period.prev })} scroll={false} className={navLinkClass} aria-label={data.view === "minggu" ? "Minggu sebelumnya" : "Bulan sebelumnya"}>
              <ChevronLeft className="size-5" aria-hidden />
            </Link>
            <span className="min-w-40 text-center text-sm font-semibold capitalize" aria-live="polite">
              {periodLabel(period)}
            </span>
            <Link href={hrefWith({ tanggal: period.next })} scroll={false} className={navLinkClass} aria-label={data.view === "minggu" ? "Minggu berikutnya" : "Bulan berikutnya"}>
              <ChevronRight className="size-5" aria-hidden />
            </Link>
          </nav>
          {(data.today < period.from || data.today > period.to) && (
            <Link href={hrefWith({ tanggal: undefined })} scroll={false} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Hari ini
            </Link>
          )}
        </div>
        <div className="flex flex-wrap gap-3">
          {data.isLead && (
            <QuerySelect
              label="Engineer"
              param="engineer"
              value={data.selectedEngineer ?? undefined}
              emptyLabel="Semua engineer"
              options={data.engineers.map((engineer) => ({ value: engineer.id, label: engineer.name }))}
            />
          )}
          <QuerySelect
            label="Kategori agenda"
            param="kategori"
            value={data.selectedCategory ?? undefined}
            emptyLabel="Semua kategori"
            options={[...data.categories.map((category) => ({ value: category.id, label: category.name })), { value: UNCATEGORIZED, label: "Tanpa kategori" }]}
          />
        </div>
      </div>

      <p className={cn("-mt-3 text-xs text-muted-foreground", data.truncated && "font-semibold text-danger")}>
        {data.truncated
          ? "Agenda terlalu banyak, sebagian tidak ditampilkan — pilih satu engineer atau tampilan Minggu."
          : `Jam kerja ${data.hours.workStart}–${data.hours.workEnd} · ${data.lastSyncAt ? `sinkron terakhir ${formatDateTime(data.lastSyncAt)}` : "belum pernah sinkron"}`}
      </p>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <LoadChart rows={data.loads} />
        <CategoryChart totals={data.categoryTotals} rows={data.loads} />
      </div>

      <AgendaCalendar data={data} weekHref={(day) => hrefWith({ tampilan: "minggu", tanggal: day })} />

      {data.isLead && data.attention.total > 0 && <AttentionList attention={data.attention} isAdmin={data.isAdmin} />}
    </div>
  );
}
