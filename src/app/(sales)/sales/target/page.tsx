import type { Metadata } from "next";
import { Fragment } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { QuerySelect } from "@/components/shared/query-select";
import { TableScroll } from "@/components/shared/table-scroll";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { quarterLabel } from "@/lib/sales";
import { seesAllSales } from "@/lib/services/portal";
import { effectiveTarget, listTargets, reportYears, type YearTargets } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { TargetDialog } from "./target-dialog";

export const metadata: Metadata = { title: "Target Sales" };

const TH = "px-3 py-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase";

const QUARTERS = [1, 2, 3, 4];

/** Sel target satu jenis: tahunan lalu empat kuartal; abu-abu = turunan. */
function TargetCells({ label, targets }: { label: string; targets: YearTargets }) {
  const yearly = effectiveTarget(targets, 0);
  return (
    <>
      <td className="px-3 py-3 whitespace-nowrap text-muted-foreground">{label}</td>
      <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
        {yearly.amount === null ? <span className="text-muted-foreground">—</span> : formatRupiah(yearly.amount)}
        {yearly.derived && <span className="block text-xs font-normal text-muted-foreground">Σ kuartal</span>}
      </td>
      {QUARTERS.map((quarter) => {
        const target = effectiveTarget(targets, quarter);
        return (
          <td key={quarter} className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", target.derived && "text-muted-foreground")} title={target.derived ? "Dari target tahunan ÷ 4" : undefined}>
            {target.amount === null ? "—" : formatRupiah(target.amount)}
          </td>
        );
      })}
    </>
  );
}

/** Target penjualan per sales — revenue & GP (2026-12-21) (Tahap 5; per kuartal sejak 2026-12-10): Kepala Divisi Sales & Admin mengatur; staf Sales melihat targetnya sendiri. */
export default async function SalesTargetPage({ searchParams }: { searchParams: Promise<{ tahun?: string }> }) {
  const user = await requireSalesPortal();
  const { tahun } = await searchParams;
  const currentYear = Number(toJakartaIsoDate().slice(0, 4));
  const years = await reportYears(prisma, currentYear);
  const year = years.includes(Number(tahun)) ? Number(tahun) : currentYear;
  const [people, canEdit] = await Promise.all([listTargets(prisma, user, year), seesAllSales(prisma, user)]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Target"
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Target" }]}
      />

      <div className="flex flex-wrap items-end gap-3">
        <QuerySelect label="Tahun" param="tahun" value={String(year)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
      </div>

      <TableScroll as="section" label={`Target sales ${year}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[900px] text-sm">
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className={cn(TH, "sticky left-0 bg-muted px-4")}>Sales</th>
              <th className={TH}>Target</th>
              <th className={cn(TH, "text-right")}>Tahunan</th>
              {QUARTERS.map((quarter) => (
                <th key={quarter} className={cn(TH, "text-right")}>
                  {quarterLabel(quarter)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {people.map((person) => (
              <Fragment key={person.id}>
                <tr>
                  <th scope="rowgroup" rowSpan={2} className="sticky left-0 bg-card px-4 py-3 text-left align-top font-semibold">
                    <span className="flex items-center justify-between gap-3 whitespace-nowrap">
                      {person.name}
                      {canEdit && <TargetDialog userId={person.id} name={person.name} year={year} targets={person.targets} gpTargets={person.gpTargets} />}
                    </span>
                  </th>
                  <TargetCells label="Revenue" targets={person.targets} />
                </tr>
                <tr>
                  <TargetCells label="GP" targets={person.gpTargets} />
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </TableScroll>
      <p className="text-sm text-muted-foreground">Abu-abu = target tahunan ÷ 4.</p>
    </div>
  );
}
