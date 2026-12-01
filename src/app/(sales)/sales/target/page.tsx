import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { QuerySelect } from "@/components/shared/query-select";
import { TableScroll } from "@/components/shared/table-scroll";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatRupiah, toJakartaIsoDate } from "@/lib/format";
import { MONTH_SHORT } from "@/lib/sales";
import { seesAllSales } from "@/lib/services/portal";
import { effectiveTarget, listTargets, reportYears } from "@/lib/services/sales-report";
import { cn } from "@/lib/utils";
import { TargetDialog } from "./target-dialog";

export const metadata: Metadata = { title: "Target Sales" };

const TH = "px-3 py-3 text-xs font-semibold tracking-wider text-muted-foreground uppercase";

/** Target penjualan per sales (Tahap 5): Kepala Divisi Sales & Admin mengatur; staf Sales melihat targetnya sendiri. */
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
        description={
          canEdit
            ? "Atur target penjualan tiap sales per bulan dan/atau per tahun. Bulan tanpa target memakai target tahunan ÷ 12."
            : "Target penjualan Anda dari Kepala Divisi Sales. Bulan tanpa target memakai target tahunan ÷ 12."
        }
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Target" }]}
      />

      <div className="flex flex-wrap items-end gap-3">
        <QuerySelect label="Tahun" param="tahun" value={String(year)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
      </div>

      <TableScroll as="section" label={`Target sales ${year}`} className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="bg-muted/60 text-left">
            <tr>
              <th className={cn(TH, "sticky left-0 bg-muted px-4")}>Sales</th>
              <th className={cn(TH, "text-right")}>Tahunan</th>
              {MONTH_SHORT.map((label) => (
                <th key={label} className={cn(TH, "text-right")}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {people.map((person) => {
              const yearly = effectiveTarget(person.targets, 0);
              return (
                <tr key={person.id}>
                  <th scope="row" className="sticky left-0 bg-card px-4 py-3 text-left font-semibold">
                    <span className="flex items-center justify-between gap-3 whitespace-nowrap">
                      {person.name}
                      {canEdit && <TargetDialog userId={person.id} name={person.name} year={year} targets={person.targets} />}
                    </span>
                  </th>
                  <td className="px-3 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                    {yearly.amount === null ? <span className="text-muted-foreground">—</span> : formatRupiah(yearly.amount)}
                    {yearly.derived && <span className="block text-xs font-normal text-muted-foreground">Σ bulanan</span>}
                  </td>
                  {MONTH_SHORT.map((label, index) => {
                    const target = effectiveTarget(person.targets, index + 1);
                    return (
                      <td key={label} className={cn("px-3 py-3 text-right whitespace-nowrap tabular-nums", target.derived && "text-muted-foreground")} title={target.derived ? "Dari target tahunan ÷ 12" : undefined}>
                        {target.amount === null ? "—" : formatRupiah(target.amount)}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableScroll>
      <p className="text-sm text-muted-foreground">Angka abu-abu = turunan dari target tahunan ÷ 12 (bulan itu tidak diisi).</p>
    </div>
  );
}
