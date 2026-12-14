"use client";

import { ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { JobTimer } from "@/components/engineer/job-goods";
import { StepTrack } from "@/components/engineer/job-steps";
import { StatusBadge } from "@/components/shared/status-badge";
import { Input } from "@/components/ui/input";
import { daysAgoLabel } from "@/lib/engineer";
import { OPPORTUNITY_STATUS_LABEL, OPPORTUNITY_STATUS_VARIANT, SALES_STAGE_LABEL } from "@/lib/sales";
import type { EngineerOpportunityRow } from "@/lib/services/engineer-opportunity";

/** Satu opportunity: jalur pekerjaannya, posisi sekarang, dan tanda yang perlu dikejar. Seluruh kartu membuka detailnya. */
function OpportunityCard({ row }: { row: EngineerOpportunityRow }) {
  return (
    <li>
      <Link
        href={`/engineer/opportunity/${row.id}`}
        className="group block rounded-2xl bg-card p-5 shadow-card outline-none hover:shadow-[0_0_0_1px_var(--edge)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
      >
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
          <div className="min-w-0">
            <p className="font-semibold break-words group-hover:underline">{row.title}</p>
            <p className="text-sm text-muted-foreground">
              {[`Sales ${row.salesName}`, row.engineers.length > 0 ? `Engineer ${row.engineers.join(", ")}` : "Engineer belum ditunjuk"].join(" · ")}
            </p>
          </div>
          <StatusBadge variant={OPPORTUNITY_STATUS_VARIANT[row.status]}>{row.status === "PENDING" ? SALES_STAGE_LABEL[row.stage] : OPPORTUNITY_STATUS_LABEL[row.status]}</StatusBadge>
        </div>

        <ol className="mt-3 flex flex-wrap items-center gap-x-1.5 gap-y-2" aria-label="Pekerjaan engineer">
          {row.jobs.map((job, index) => (
            <li key={job.id} className="flex items-center gap-1.5">
              {index > 0 && <ChevronRight className="size-3.5 text-ink-3" aria-hidden />}
              <StatusBadge variant={job.badge.variant}>
                {job.typeLabel} · {job.badge.label}
              </StatusBadge>
            </li>
          ))}
        </ol>

        {row.current && (
          <div className="mt-3 flex flex-col gap-1.5">
            <StepTrack steps={row.current.steps} currentStepId={row.current.currentStepId} className="max-w-md" />
            <p className="text-sm">
              <span className="font-semibold">{row.current.typeLabel}</span> · {row.current.label}
              {row.current.goods && <span className="text-muted-foreground"> · {row.current.goods.label}</span>}
            </p>
          </div>
        )}

        <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
          <span>Terakhir diisi {daysAgoLabel(row.idleDays)}</span>
          {row.behindDays > 0 && <span className="font-semibold text-danger">Terlambat {row.behindDays} hari</span>}
          {row.stale && <span className="font-semibold text-warning">Tanpa kabar</span>}
          {row.open && <JobTimer dueDate={row.dueDate} dueLeft={row.dueLeft} />}
        </p>
      </Link>
    </li>
  );
}

/** Daftar opportunity dengan pencarian (customer, nomor, sales, engineer). */
export function OpportunityList({ rows }: { rows: EngineerOpportunityRow[] }) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((row) => {
    const text = [row.title, row.number, row.salesName, ...row.engineers, ...row.jobs.map((job) => job.number)].join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  });

  return (
    <div className="flex flex-col gap-3.5">
      <div className="relative sm:max-w-xs">
        <Search className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-ink-3" aria-hidden />
        <Input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cari customer, sales, engineer…"
          aria-label="Cari customer, sales, engineer"
          className="bg-panel pl-11 text-sm focus-visible:shadow-[inset_0_0_0_1px_var(--ink),0_0_0_3px_var(--brand-ring)]"
        />
      </div>
      {shown.length === 0 ? (
        <p className="text-sm text-muted-foreground">Tidak ada opportunity yang cocok.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {shown.map((row) => (
            <OpportunityCard key={row.id} row={row} />
          ))}
        </ul>
      )}
    </div>
  );
}
