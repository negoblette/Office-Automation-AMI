// Ekspor Workload ke Excel (Tahap C, 2026-12-22): hanya Kepala Divisi Engineer & Admin, hanya ANGKA (tanpa daftar / judul
// agenda), periode bebas (minggu / bulan / kuartal / tahun / rentang ≤ 1 tahun) dengan rincian per hari / minggu / bulan, filter
// sama dengan halaman, dibanding periode tepat sebelumnya. Hitungan memakai bagian yang sama dengan halaman (services/workload.ts).
import ExcelJS from "exceljs";
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { formatDateTime, toJakartaIsoDate } from "@/lib/format";
import {
  buildTimeline,
  bucketLabel,
  defaultExportUnit,
  formatDayMonth,
  isExportPeriod,
  isIsoDate,
  isTimelineUnit,
  LOAD_LEVEL_LABEL,
  loadLevel,
  MAX_EXPORT_DAYS,
  periodLabel,
  PREVIOUS_LABEL,
  type TimelineBucket,
  type TimelineCell,
  type TimelineUnit,
  workloadPeriod,
  workloadRange,
} from "@/lib/workload";
import { categoryColumns, classifyEvents, loadItemsOf, previousPeriodOf, readDaysOff, readEvents, summarizePeriod, type WorkloadFilterQuery, workloadScope } from "./workload";

/** Satu tahun + pembandingnya untuk seluruh tim. */
const MAX_EXPORT_EVENTS = 50_000;

/** Query `/api/export/workload` (lihat `workloadExportHref`). */
export type WorkloadExportQuery = WorkloadFilterQuery & { periode?: string; tanggal?: string; dari?: string; sampai?: string; rincian?: string };

/** Data ekspor, atau null bila user bukan Kepala Divisi Engineer / Admin. */
export async function getWorkloadExport(db: PrismaClient, user: { id: string; role: Role; employeeId: string | null }, query: WorkloadExportQuery, now = new Date()) {
  const scope = await workloadScope(db, user, query);
  if (!scope.isLead) return null;
  const today = toJakartaIsoDate(now);
  const kind = isExportPeriod(query.periode) ? query.periode : "bulan";
  const thisMonth = workloadPeriod("bulan", today);
  const period =
    kind === "rentang"
      ? workloadRange(isIsoDate(query.dari) ? query.dari : thisMonth.from, isIsoDate(query.sampai) ? query.sampai : thisMonth.to, MAX_EXPORT_DAYS)
      : workloadPeriod(kind, isIsoDate(query.tanggal) ? query.tanggal : today);
  const previousPeriod = previousPeriodOf(period, MAX_EXPORT_DAYS);
  const unit = isTimelineUnit(query.rincian) ? query.rincian : defaultExportUnit(kind, period.days.length);

  const [current, earlier, daysOff] = await Promise.all([
    readEvents(db, scope, period.from, period.to, MAX_EXPORT_EVENTS),
    readEvents(db, scope, previousPeriod.from, previousPeriod.to, MAX_EXPORT_EVENTS),
    readDaysOff(db, scope, previousPeriod.from, period.to),
  ]);
  const itemsOf = loadItemsOf(scope, classifyEvents(scope, current.events, earlier.events));
  const result = summarizePeriod(scope, itemsOf, daysOff, period.days, today);
  const previous = earlier.truncated ? null : summarizePeriod(scope, itemsOf, daysOff, previousPeriod.days, today);
  const names = <T extends { id: string; name: string }>(list: readonly T[], ids: string[]) => list.filter((item) => ids.includes(item.id)).map((item) => item.name);

  return {
    exportedAt: now,
    period,
    previousPeriod,
    previousLabel: PREVIOUS_LABEL[kind],
    unit,
    hours: scope.hours,
    lastSyncAt: scope.connection?.lastSyncAt ?? null,
    filters: {
      engineers: names(scope.engineers, scope.selectedEngineers),
      categories: names(categoryColumns(scope).map((category) => ({ id: category.key, name: category.name })), scope.selectedCategories),
      calendars: names(scope.calendars, scope.selectedCalendars),
    },
    categories: categoryColumns(scope),
    loads: result.loads,
    summary: result.summary,
    previous: previous && { summary: previous.summary, loads: new Map(previous.loads.map((load) => [load.id, load.load])) },
    timeline: buildTimeline(period.days, daysOff.holidaySet, result.people, unit),
    truncated: current.truncated,
  };
}
export type WorkloadExport = NonNullable<Awaited<ReturnType<typeof getWorkloadExport>>>;

const HEADER_FILL = "FF1E3A8A";
const HOURS = "0.0";
const PERCENT = "0%";
const DATE = "dd/mm/yyyy";
const UNIT_LABEL: Record<TimelineUnit, string> = { hari: "hari", minggu: "minggu", bulan: "bulan" };
const monthYear = new Intl.DateTimeFormat("id-ID", { month: "short", year: "numeric", timeZone: "UTC" });

const hoursOf = (minutes: number) => Math.round((minutes / 60) * 100) / 100;
const dateOf = (iso: string) => new Date(`${iso}T00:00:00Z`);
const filterText = (names: string[]) => (names.length ? names.join(", ") : "Semua");

/** Warna sel beban, sama dengan peta beban di halaman: biru per 25%, merah > 100%, abu = tidak ada jam kerja. */
function loadFill(load: number | null): { fill: string; white?: boolean } {
  if (load === null) return { fill: "FFEEF0F3" };
  if (load > 1) return { fill: "FFD2382C", white: true };
  if (load >= 0.75) return { fill: "FF2563EB", white: true };
  if (load >= 0.5) return { fill: "FF93B2F7" };
  if (load >= 0.25) return { fill: "FFC3D5FE" };
  return { fill: load > 0 ? "FFDCE7FF" : "FFFFFFFF" };
}

function shortBucket(bucket: TimelineBucket, unit: TimelineUnit): string {
  if (unit === "hari") return formatDayMonth(bucket.from);
  if (unit === "bulan") return monthYear.format(dateOf(bucket.from));
  return `${formatDayMonth(bucket.from)} – ${formatDayMonth(bucket.to)}`;
}

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.alignment = { vertical: "middle", wrapText: true };
  row.eachCell((cell) => {
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: HEADER_FILL } };
  });
}

const statusOf = (load: number | null) => {
  const level = loadLevel(load);
  return level ? LOAD_LEVEL_LABEL[level] : "Tidak ada jam kerja";
};

/**
 * Empat sheet: Ringkasan (per engineer + gabungan + pembanding), Per kategori (jam & porsi), Beban per <rincian> (matriks
 * berwarna seperti peta beban), dan Data per <rincian> (satu baris per engineer per kolom waktu, untuk pivot / filter).
 */
export async function buildWorkloadWorkbook(data: WorkloadExport, exportedBy: string): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Office Automation — PT Artha Mitra Interdata";
  wb.created = data.exportedAt;
  const unit = UNIT_LABEL[data.unit];
  const many = data.loads.length > 1;

  // 1. Ringkasan --------------------------------------------------------------------------------------------------------
  const summary = wb.addWorksheet("Ringkasan");
  summary.getCell("A1").value = `Workload Engineer — ${periodLabel(data.period)}`;
  summary.getCell("A1").font = { bold: true, size: 13 };
  const info: [string, string][] = [
    ["Periode", `${formatDayMonth(data.period.from)} ${data.period.from.slice(0, 4)} – ${formatDayMonth(data.period.to)} ${data.period.to.slice(0, 4)} (${data.period.days.length} hari)`],
    ["Rincian waktu", `Per ${unit}`],
    ["Jam kerja", `${data.hours.workStart}–${data.hours.workEnd}, Senin–Jumat selain libur (tanpa potong istirahat)`],
    ["Engineer", filterText(data.filters.engineers)],
    ["Kategori", filterText(data.filters.categories)],
    ["Kalender", filterText(data.filters.calendars)],
    ["Pembanding", data.previous ? `${periodLabel(data.previousPeriod)} (${data.previousLabel})` : "Tidak tersedia — agenda periode sebelumnya terlalu banyak"],
    ["Sinkron terakhir", data.lastSyncAt ? formatDateTime(data.lastSyncAt) : "Belum pernah"],
    ["Diekspor", `${formatDateTime(data.exportedAt)} oleh ${exportedBy}`],
  ];
  if (data.truncated) info.push(["Catatan", "Agenda di periode ini terlalu banyak, sebagian tidak dihitung — persempit periodenya."]);
  info.forEach(([label, value], index) => {
    const row = summary.getRow(index + 2);
    row.values = [label, value];
    row.getCell(1).font = { bold: true };
  });

  const headerRow = summary.getRow(info.length + 3);
  const headers = [
    "Engineer",
    "Beban",
    "Status",
    "Terjadwal (jam)",
    "Jam kerja (jam)",
    "Jam kosong (jam)",
    "Di luar jam kerja (jam)",
    "Bentrok (agenda)",
    "Cuti (hari kerja)",
    "Di luar kantor (jam)",
    ...(data.previous ? [`Beban ${data.previousLabel}`, "Selisih (poin)"] : []),
  ];
  headerRow.values = headers;
  styleHeader(headerRow);
  summary.columns = [{ width: 28 }, { width: 10 }, { width: 18 }, ...headers.slice(3).map(() => ({ width: 15 }))];

  type SummaryLine = { name: string; load: number | null; inside: number; capacity: number; free: number; outside: number; conflicts: number; leaveDays: number; away: number; previous: number | null };
  const lines: SummaryLine[] = data.loads.map((row) => ({
    name: row.name,
    load: row.load,
    inside: row.insideMinutes,
    capacity: row.capacityMinutes,
    free: row.freeMinutes,
    outside: row.outsideMinutes,
    conflicts: row.conflicts,
    leaveDays: row.leaveDays,
    away: row.awayMinutes,
    previous: data.previous?.loads.get(row.id) ?? null,
  }));
  if (many) {
    const total = data.summary;
    lines.push({
      name: "Gabungan",
      load: total.load,
      inside: total.insideMinutes,
      capacity: total.capacityMinutes,
      free: total.freeMinutes,
      outside: total.outsideMinutes,
      conflicts: total.conflicts,
      leaveDays: total.leaveDays,
      away: total.awayMinutes,
      previous: data.previous?.summary.load ?? null,
    });
  }
  for (const line of lines) {
    const row = summary.addRow([
      line.name,
      line.load ?? "—",
      statusOf(line.load),
      hoursOf(line.inside),
      hoursOf(line.capacity),
      hoursOf(line.free),
      hoursOf(line.outside),
      line.conflicts,
      line.leaveDays,
      hoursOf(line.away),
      ...(data.previous
        ? [line.previous ?? "—", line.load !== null && line.previous !== null ? Math.round(line.load * 100) - Math.round(line.previous * 100) : "—"]
        : []),
    ]);
    row.getCell(2).numFmt = PERCENT;
    for (const column of [4, 5, 6, 7, 10]) row.getCell(column).numFmt = HOURS;
    if (data.previous) {
      row.getCell(11).numFmt = PERCENT;
      row.getCell(12).numFmt = "+0;-0;0";
    }
    if (line.load !== null && line.load > 1) row.getCell(2).font = { bold: true, color: { argb: "FFD2382C" } };
    if (line.name === "Gabungan" && many) row.font = { bold: true };
  }
  if (data.loads.length === 0) summary.addRow(["Tidak ada engineer aktif."]);
  summary.views = [{ state: "frozen", ySplit: headerRow.number }];

  // 2. Per kategori -----------------------------------------------------------------------------------------------------
  const byCategory = wb.addWorksheet("Per kategori", { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  const categoryHeader = ["Engineer", ...data.categories.map((category) => `${category.name} (jam)`), "Total (jam)"];
  byCategory.getRow(1).values = categoryHeader;
  styleHeader(byCategory.getRow(1));
  byCategory.columns = [{ width: 28 }, ...data.categories.map(() => ({ width: 14 })), { width: 12 }];
  const categoryRows = [
    ...data.loads.map((row) => ({ name: row.name, minutes: data.categories.map((category) => row.byCategory[category.key] ?? 0) })),
    ...(many
      ? [{ name: "Gabungan", minutes: data.categories.map((category) => data.loads.reduce((sum, row) => sum + (row.byCategory[category.key] ?? 0), 0)) }]
      : []),
  ];
  for (const line of categoryRows) {
    const total = line.minutes.reduce((sum, minutes) => sum + minutes, 0);
    const row = byCategory.addRow([line.name, ...line.minutes.map(hoursOf), hoursOf(total)]);
    row.eachCell((cell, column) => {
      if (column > 1) cell.numFmt = HOURS;
    });
    if (line.name === "Gabungan" && many) row.font = { bold: true };
  }
  byCategory.addRow([]);
  const shareTitle = byCategory.addRow(["Porsi (% dari jam agenda engineer itu)"]);
  shareTitle.font = { bold: true };
  const shareHeader = byCategory.addRow(["Engineer", ...data.categories.map((category) => category.name)]);
  styleHeader(shareHeader);
  for (const line of categoryRows) {
    const total = line.minutes.reduce((sum, minutes) => sum + minutes, 0);
    const row = byCategory.addRow([line.name, ...line.minutes.map((minutes) => (total > 0 ? minutes / total : "—"))]);
    row.eachCell((cell, column) => {
      if (column > 1) cell.numFmt = PERCENT;
    });
    if (line.name === "Gabungan" && many) row.font = { bold: true };
  }

  // 3. Matriks beban per kolom waktu ------------------------------------------------------------------------------------
  const { buckets, rows, team } = data.timeline;
  const lineRows: { name: string; cells: TimelineCell[]; team?: boolean }[] = many ? [{ name: "Gabungan", cells: team, team: true }, ...rows] : rows;
  const matrix = wb.addWorksheet(`Beban per ${unit}`, { views: [{ state: "frozen", xSplit: 1, ySplit: 1 }] });
  matrix.getRow(1).values = ["Engineer", ...buckets.map((bucket) => shortBucket(bucket, data.unit))];
  styleHeader(matrix.getRow(1));
  matrix.columns = [{ width: 28 }, ...buckets.map(() => ({ width: data.unit === "minggu" ? 15 : 10 }))];
  for (const line of lineRows) {
    const row = matrix.addRow([line.name, ...line.cells.map((cell) => (cell.load === null ? (cell.leaveDays > 0 ? "Cuti" : "—") : cell.load))]);
    line.cells.forEach((cell, index) => {
      const target = row.getCell(index + 2);
      const { fill, white } = loadFill(cell.load);
      target.numFmt = PERCENT;
      target.alignment = { horizontal: "center" };
      target.fill = { type: "pattern", pattern: "solid", fgColor: { argb: fill } };
      if (white) target.font = { color: { argb: "FFFFFFFF" }, bold: cell.load !== null && cell.load > 1 };
    });
    if (line.team) row.getCell(1).font = { bold: true };
  }
  matrix.addRow([]);
  matrix.addRow(["Warna: biru makin gelap per 25% beban, merah > 100%, abu = tidak ada jam kerja (akhir pekan, libur, cuti, di luar kantor)."]);

  // 4. Data per kolom waktu (satu baris per engineer per kolom) ---------------------------------------------------------
  const detail = wb.addWorksheet(`Data per ${unit}`, { views: [{ state: "frozen", ySplit: 1 }] });
  detail.columns = [
    { header: "Engineer", key: "name", width: 28 },
    { header: "Kolom", key: "label", width: 24 },
    { header: "Mulai", key: "from", width: 12, style: { numFmt: DATE } },
    { header: "Sampai", key: "to", width: 12, style: { numFmt: DATE } },
    { header: "Hari kerja", key: "workdays", width: 11 },
    { header: "Jam kerja (jam)", key: "capacity", width: 14, style: { numFmt: HOURS } },
    { header: "Terjadwal (jam)", key: "inside", width: 14, style: { numFmt: HOURS } },
    { header: "Beban", key: "load", width: 10, style: { numFmt: PERCENT } },
    { header: "Status", key: "status", width: 18 },
    { header: "Jam kosong (jam)", key: "free", width: 14, style: { numFmt: HOURS } },
    { header: "Di luar jam kerja (jam)", key: "outside", width: 16, style: { numFmt: HOURS } },
    { header: "Di luar kantor (jam)", key: "away", width: 15, style: { numFmt: HOURS } },
    { header: "Cuti (hari kerja)", key: "leave", width: 13 },
  ];
  styleHeader(detail.getRow(1));
  for (const row of rows) {
    row.cells.forEach((cell, index) => {
      const bucket = buckets[index];
      detail.addRow({
        name: row.name,
        label: bucketLabel(bucket),
        from: dateOf(bucket.from),
        to: dateOf(bucket.to),
        workdays: bucket.workdays,
        capacity: hoursOf(cell.capacityMinutes),
        inside: hoursOf(cell.insideMinutes),
        load: cell.load ?? "—",
        status: statusOf(cell.load),
        free: hoursOf(cell.capacityMinutes - cell.insideMinutes),
        outside: hoursOf(cell.outsideMinutes),
        away: hoursOf(cell.awayMinutes),
        leave: cell.leaveDays,
      });
    });
  }
  detail.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: detail.columnCount } };

  return new Uint8Array(await wb.xlsx.writeBuffer());
}
