import { ArrowDown, ArrowUp, CalendarDays, Flame, Gauge, Hourglass, Minus, MoonStar, TreePalm, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { STAT_GRID, StatCard, type StatCardTone } from "@/components/shared/stat-card";
import { buttonVariants } from "@/components/ui/button";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDateTime, formatTime } from "@/lib/format";
import { getWorkload, type Workload, type WorkloadQuery } from "@/lib/services/workload";
import { cn } from "@/lib/utils";
import {
  type Change,
  countChange,
  formatHours,
  formatLoad,
  hoursNumber,
  LOAD_LEVEL_LABEL,
  type LoadLevel,
  loadChange,
  loadLevel,
  minutesChange,
  UNCATEGORIZED,
  type WorkloadFilterState,
  workloadHref,
  workloadPeriod,
} from "@/lib/workload";
import { AgendaCalendar } from "./agenda-calendar";
import { CategoryChart, CategoryMix, FreeChart, LoadChart } from "./workload-charts";
import { WorkloadExportDialog } from "./workload-export";
import { LoadHeatmap, LoadTrend } from "./workload-timeline";
import { WorkloadFrame, WorkloadResults, WorkloadToolbar } from "./workload-toolbar";

export const metadata: Metadata = { title: "Workload" };

const CARD = "rounded-2xl bg-card p-5 shadow-card sm:p-6";
const SETTING_HREF = "/setting/engineer#google-calendar";
const dateLabel = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" });

const one = (value: string | string[] | undefined) => (typeof value === "string" ? value : undefined);

const LEVEL_TONE: Record<LoadLevel, StatCardTone> = { ringan: "info", normal: "success", berlebih: "danger" };

/** Satu baris "Naik 12 poin dari minggu sebelumnya (45%)"; tidak tampil tanpa pembanding. */
function ChangeLine({ change, label, before }: { change: Change | null; label: string; before?: string }) {
  if (!change) return null;
  const Icon = change.delta > 0 ? ArrowUp : change.delta < 0 ? ArrowDown : Minus;
  return (
    <span className="mt-0.5 flex items-center gap-1">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {change.delta === 0 ? `Sama dengan ${label}` : `${change.text} dari ${label}`}
      {before && ` (${before})`}
    </span>
  );
}

/** Lebar grid kartu menurut jumlahnya (4–6), supaya tidak ada baris yang berisi satu kartu saja. */
const CARD_GRID: Record<number, string> = { 4: "sm:grid-cols-2 xl:grid-cols-4", 5: "sm:grid-cols-3 xl:grid-cols-5", 6: "sm:grid-cols-3 xl:grid-cols-6" };

/**
 * Ringkasan engineer yang ditampilkan (semua, yang dipilih, atau diri sendiri), dibanding periode sebelumnya. Jam kosong hanya
 * untuk periode yang belum lewat: untuk periode lampau angkanya sudah terbaca dari "X dari Y jam kerja" di kartu Beban.
 */
function SummaryCards({ summary, ahead, previous }: { summary: Workload["summary"]; ahead: Workload["ahead"]; previous: Workload["previous"] }) {
  const level = loadLevel(summary.load);
  const many = summary.engineers > 1;
  const showFree = ahead !== "none";
  const before = previous?.summary;
  const label = previous?.label ?? "";
  return (
    <section aria-label="Ringkasan beban" className={cn(STAT_GRID, CARD_GRID[4 + Number(many) + Number(showFree)])}>
      <StatCard
        label={many ? "Beban gabungan" : "Beban"}
        value={formatLoad(summary.load)}
        icon={Gauge}
        tone={level ? LEVEL_TONE[level] : "neutral"}
        footer={
          <>
            {level ? `${LOAD_LEVEL_LABEL[level]} · ${hoursNumber(summary.insideMinutes)} dari ${formatHours(summary.capacityMinutes)} kerja` : "Tidak ada jam kerja tersedia"}
            {before && <ChangeLine change={loadChange(summary.load, before.load)} label={label} before={formatLoad(before.load)} />}
          </>
        }
      />
      {many && (
        <StatCard
          label="Beban berlebih"
          value={summary.levels.berlebih}
          unit={`dari ${summary.engineers} engineer`}
          icon={Flame}
          tone={summary.levels.berlebih > 0 ? "danger" : "neutral"}
          footer={
            <>
              {`Normal ${summary.levels.normal} · Ringan ${summary.levels.ringan}`}
              {before && <ChangeLine change={countChange(summary.levels.berlebih, before.levels.berlebih)} label={label} />}
            </>
          }
        />
      )}
      {showFree && (
        <StatCard
          label="Jam kosong"
          value={hoursNumber(summary.freeMinutes)}
          unit="jam"
          icon={Hourglass}
          tone="info"
          footer={ahead === "partial" ? `${hoursNumber(summary.aheadFreeMinutes)} jam mulai hari ini` : undefined}
        />
      )}
      <StatCard
        label="Di luar jam kerja"
        value={hoursNumber(summary.outsideMinutes)}
        unit="jam"
        icon={MoonStar}
        tone="neutral"
        footer={before && <ChangeLine change={minutesChange(summary.outsideMinutes, before.outsideMinutes)} label={label} />}
      />
      <StatCard
        label="Bentrok"
        value={summary.conflicts}
        unit="agenda"
        icon={TriangleAlert}
        tone={summary.conflicts > 0 ? "warning" : "neutral"}
        footer={before && <ChangeLine change={countChange(summary.conflicts, before.conflicts)} label={label} />}
      />
      <StatCard
        label="Cuti"
        value={summary.leaveDays}
        unit="hari kerja"
        icon={TreePalm}
        tone="neutral"
        footer={summary.awayMinutes > 0 ? `Di luar kantor ${formatHours(summary.awayMinutes)}` : undefined}
      />
    </section>
  );
}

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
 * Workload Engineer (Tahap 2, 2026-12-17; alat analisis 2026-12-22): agenda Google Calendar & beban per minggu / bulan /
 * kuartal / rentang bebas, disaring engineer, kategori, dan kalender (boleh beberapa). Kepala Divisi Engineer & Admin
 * melihat semua engineer; engineer lain hanya agenda & bebannya sendiri.
 */
export default async function WorkloadPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireEngineerPortal();
  const params = await searchParams;
  const query: WorkloadQuery = {
    tampilan: one(params.tampilan),
    tanggal: one(params.tanggal),
    dari: one(params.dari),
    sampai: one(params.sampai),
    engineer: one(params.engineer),
    kategori: one(params.kategori),
    kalender: one(params.kalender),
  };
  const data = await getWorkload(prisma, user, query);
  const { period, today } = data;
  const state: WorkloadFilterState = {
    view: data.view,
    from: period.from,
    to: period.to,
    engineer: data.selectedEngineers,
    kategori: data.selectedCategories,
    kalender: data.selectedCalendars,
  };
  /** Klik tanggal di kalender → tampilan Minggu tanggal itu, filter lain tetap. */
  const weekHref = (day: string) => {
    const week = workloadPeriod("minggu", day);
    return workloadHref({ ...state, view: "minggu", from: week.from, to: week.to }, today);
  };

  /** Filter halaman yang ikut ke ekspor, ditulis dengan nama. */
  const namesOf = (list: { id: string; name: string }[], ids: string[]) => (ids.length ? list.filter((item) => ids.includes(item.id)).map((item) => item.name).join(", ") : "Semua");
  const exportFilters = [
    { label: "Engineer", value: namesOf(data.engineers, data.selectedEngineers) },
    { label: "Kategori", value: namesOf([...data.categories, { id: UNCATEGORIZED, name: "Tanpa kategori" }], data.selectedCategories) },
    { label: "Kalender", value: namesOf(data.calendars, data.selectedCalendars) },
  ];
  const canExport = data.isLead && data.connected && data.calendarCount > 0;
  const many = data.loads.length > 1;
  const showFreeChart = many && data.ahead !== "none";
  const showTrend = period.days.length > 7;

  const header = (
    <PageHeader
      title="Workload"
      breadcrumbs={[{ label: "Portal Engineer", href: "/engineer" }, { label: "Workload" }]}
      actions={
        (canExport || data.isAdmin) && (
          <div className="flex flex-wrap gap-2">
            {/* key: periode halaman berganti → isian dialog mulai lagi dari periode itu. */}
            {canExport && <WorkloadExportDialog key={`${state.view}:${state.from}:${state.to}`} state={state} today={today} filters={exportFilters} />}
            {data.isAdmin && (
              <Link href={SETTING_HREF} className={buttonVariants({ variant: "outline", size: "lg" })}>
                Atur kalender
              </Link>
            )}
          </div>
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

      <WorkloadFrame>
        <WorkloadToolbar
          state={state}
          today={today}
          clamped={period.clamped}
          engineers={data.engineers.map((engineer) => ({ value: engineer.id, label: engineer.name }))}
          categories={[...data.categories.map((category) => ({ value: category.id, label: category.name })), { value: UNCATEGORIZED, label: "Tanpa kategori" }]}
          calendars={data.calendars.map((calendar) => ({ value: calendar.id, label: calendar.name }))}
        />

        <p className={cn("-mt-3 text-xs text-muted-foreground", data.truncated && "font-semibold text-danger")}>
          {data.truncated
            ? "Agenda di periode ini terlalu banyak, sebagian tidak dihitung — persempit periodenya."
            : `Jam kerja ${data.hours.workStart}–${data.hours.workEnd} · ${data.lastSyncAt ? `sinkron terakhir ${formatDateTime(data.lastSyncAt)}` : "belum pernah sinkron"}`}
        </p>

        <WorkloadResults>
          <SummaryCards summary={data.summary} ahead={data.ahead} previous={data.previous} />

          {/*
            Panel yang isinya sudah ada di panel lain tidak ditampilkan (2026-12-22, permintaan user):
            - Beban per engineer saat satu engineer → kartu ringkasan; Jam per kategori saat banyak engineer → Komposisi kategori.
            - Jam kosong untuk periode yang sudah lewat → "X dari Y jam kerja" di Beban.
            - Tren untuk periode ≤ 7 hari (tampilan Minggu) → baris di peta beban.
            Kalender agenda tepat di bawah Beban per engineer (permintaan user).
          */}
          {many ? (
            <>
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <div className={cn("min-w-0", !showFreeChart && "lg:col-span-2")}>
                  <LoadChart rows={data.loads} previous={data.previous} />
                </div>
                {showFreeChart && <FreeChart rows={data.loads} ahead={data.ahead} />}
              </div>
              <AgendaCalendar data={data} weekHref={weekHref} />
              <CategoryMix totals={data.categoryTotals} rows={data.loads} />
              <LoadHeatmap timeline={data.timeline} />
              {showTrend && <LoadTrend timeline={data.timeline} />}
            </>
          ) : (
            <>
              <AgendaCalendar data={data} weekHref={weekHref} />
              <div className="grid items-start gap-4 lg:grid-cols-2">
                <div className={cn("min-w-0", !showTrend && "lg:col-span-2")}>
                  <CategoryChart totals={data.categoryTotals} rows={data.loads} />
                </div>
                {showTrend && <LoadTrend timeline={data.timeline} />}
              </div>
              <LoadHeatmap timeline={data.timeline} />
            </>
          )}

          {data.isLead && data.attention.total > 0 && <AttentionList attention={data.attention} isAdmin={data.isAdmin} />}
        </WorkloadResults>
      </WorkloadFrame>
    </div>
  );
}
