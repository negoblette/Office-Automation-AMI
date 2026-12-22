"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import {
  defaultExportUnit,
  EXPORT_PERIOD_LABEL,
  EXPORT_PERIODS,
  type ExportPeriod,
  isIsoDate,
  MAX_EXPORT_DAYS,
  periodLabel,
  TIMELINE_UNITS,
  type TimelineUnit,
  type WorkloadFilterState,
  type WorkloadPeriod,
  workloadPeriod,
  workloadRange,
} from "@/lib/workload";
import { FIELD_CLASS, Segmented } from "./workload-toolbar";

// Dialog Ekspor Excel Workload (Tahap C, 2026-12-22): periode bebas — minggu / bulan / kuartal / tahun / rentang ≤ 1 tahun —
// dengan rincian per hari / minggu / bulan. Filter engineer, kategori, & kalender mengikuti halaman. Unduhan lewat
// /api/export/workload (dicek lagi di server: hanya Kepala Divisi Engineer & Admin).

const EXPORT_PATH = "/api/export/workload";
const UNIT_LABEL: Record<TimelineUnit, string> = { hari: "Per hari", minggu: "Per minggu", bulan: "Per bulan" };
const MONTHS = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const QUARTERS = ["Kuartal 1 (Jan – Mar)", "Kuartal 2 (Apr – Jun)", "Kuartal 3 (Jul – Sep)", "Kuartal 4 (Okt – Des)"];

const pad = (value: number) => String(value).padStart(2, "0");

/** Rincian yang masuk akal untuk periode ini: lebih dari satu kolom (per hari selalu boleh). */
function unitsFor(period: WorkloadPeriod): TimelineUnit[] {
  return TIMELINE_UNITS.filter((unit) => unit === "hari" || (unit === "minggu" ? period.days.length > 7 : period.from.slice(0, 7) !== period.to.slice(0, 7)));
}

export function WorkloadExportDialog({ state, today, filters }: { state: WorkloadFilterState; today: string; filters: { label: string; value: string }[] }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<ExportPeriod>(state.view);
  // Tanggal acuan minggu / bulan / kuartal / tahun; rentang punya dari–sampai sendiri.
  const [anchor, setAnchor] = useState(today >= state.from && today <= state.to ? today : state.from);
  const [range, setRange] = useState({ from: state.from, to: state.to });
  const [unit, setUnit] = useState<TimelineUnit>(defaultExportUnit(state.view, state.view === "rentang" ? workloadRange(state.from, state.to, MAX_EXPORT_DAYS).days.length : 7));

  const periodFor = (nextKind: ExportPeriod, nextAnchor = anchor, nextRange = range): WorkloadPeriod | null => {
    if (nextKind === "rentang") return isIsoDate(nextRange.from) && isIsoDate(nextRange.to) ? workloadRange(nextRange.from, nextRange.to, MAX_EXPORT_DAYS) : null;
    return isIsoDate(nextAnchor) ? workloadPeriod(nextKind, nextAnchor) : null;
  };
  const period = periodFor(kind);
  const units: TimelineUnit[] = period ? unitsFor(period) : ["hari"];
  const chosenUnit = units.includes(unit) ? unit : units[units.length - 1];

  const changeKind = (next: ExportPeriod) => {
    setKind(next);
    const nextPeriod = periodFor(next);
    if (nextPeriod) setUnit(defaultExportUnit(next, nextPeriod.days.length));
  };

  const year = Number(anchor.slice(0, 4)) || Number(today.slice(0, 4));
  const month = Number(anchor.slice(5, 7)) || 1;
  const thisYear = Number(today.slice(0, 4));
  const years = [...new Set([thisYear - 2, thisYear - 1, thisYear, thisYear + 1, year])].sort((a, b) => a - b);
  const setYearMonth = (nextYear: number, nextMonth: number) => setAnchor(`${nextYear}-${pad(nextMonth)}-01`);

  const href = (() => {
    if (!period) return null;
    const params = new URLSearchParams({ periode: kind });
    if (kind === "rentang") {
      params.set("dari", period.from);
      params.set("sampai", period.to);
    } else {
      params.set("tanggal", period.from);
    }
    params.set("rincian", chosenUnit);
    for (const key of ["engineer", "kategori", "kalender"] as const) if (state[key].length) params.set(key, state[key].join(","));
    return `${EXPORT_PATH}?${params.toString()}`;
  })();

  const yearSelect = (
    <label className="flex flex-col gap-1.5 text-sm font-semibold">
      Tahun
      <select value={year} onChange={(event) => setYearMonth(Number(event.target.value), kind === "tahun" ? 1 : month)} className={FIELD_CLASS}>
        {years.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button variant="outline" size="lg">
            <Download aria-hidden /> Ekspor Excel
          </Button>
        }
      />
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ekspor Excel</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Periode</p>
            <Segmented label="Periode" value={kind} onChange={changeKind} options={EXPORT_PERIODS.map((value) => ({ value, label: EXPORT_PERIOD_LABEL[value] }))} />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            {kind === "minggu" && (
              <label className="flex flex-col gap-1.5 text-sm font-semibold">
                Tanggal di minggu itu
                <input type="date" value={anchor} onChange={(event) => setAnchor(event.target.value)} className={FIELD_CLASS} />
              </label>
            )}
            {kind === "bulan" && (
              <>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Bulan
                  <select value={month} onChange={(event) => setYearMonth(year, Number(event.target.value))} className={FIELD_CLASS}>
                    {MONTHS.map((name, index) => (
                      <option key={name} value={index + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {yearSelect}
              </>
            )}
            {kind === "kuartal" && (
              <>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Kuartal
                  <select value={Math.ceil(month / 3)} onChange={(event) => setYearMonth(year, Number(event.target.value) * 3 - 2)} className={FIELD_CLASS}>
                    {QUARTERS.map((name, index) => (
                      <option key={name} value={index + 1}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                {yearSelect}
              </>
            )}
            {kind === "tahun" && yearSelect}
            {kind === "rentang" && (
              <>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Dari
                  <input type="date" value={range.from} onChange={(event) => setRange({ ...range, from: event.target.value })} className={FIELD_CLASS} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Sampai
                  <input type="date" value={range.to} min={range.from || undefined} onChange={(event) => setRange({ ...range, to: event.target.value })} className={FIELD_CLASS} />
                </label>
              </>
            )}
          </div>
          {period ? (
            <p className="-mt-2 text-sm text-muted-foreground">
              {periodLabel(period)} · {period.days.length} hari
              {period.clamped && <span className="block font-semibold text-warning">Rentang paling panjang 1 tahun — tanggal akhir disesuaikan.</span>}
            </p>
          ) : (
            <p className="-mt-2 text-sm font-semibold text-danger">Isi tanggal dengan lengkap.</p>
          )}

          <div className="flex flex-col gap-2">
            <p className="text-sm font-semibold">Rincian waktu</p>
            <Segmented
              label="Rincian waktu"
              value={chosenUnit}
              onChange={setUnit}
              options={TIMELINE_UNITS.map((value) => ({ value, label: UNIT_LABEL[value], disabled: !units.includes(value) }))}
            />
          </div>

          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-xl bg-panel px-4 py-3 text-sm">
            {filters.map((filter) => (
              <div key={filter.label} className="contents">
                <dt className="text-muted-foreground">{filter.label}</dt>
                <dd className="break-words">{filter.value}</dd>
              </div>
            ))}
          </dl>

          <div className="flex justify-end">
            {href ? (
              <a href={href} download onClick={() => setOpen(false)} className={buttonVariants({ size: "lg" })}>
                <Download aria-hidden /> Unduh Excel
              </a>
            ) : (
              <Button size="lg" disabled>
                <Download aria-hidden /> Unduh Excel
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
