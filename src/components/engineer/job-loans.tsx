import Link from "next/link";
import { StatusBadge } from "@/components/shared/status-badge";
import { DEMO_LOAN_STATUS_LABEL, DEMO_LOAN_STATUS_VARIANT } from "@/lib/demo-loan";
import { formatDate } from "@/lib/format";
import type { EngineerJobLoanView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";

/** Unit demo yang dipinjam untuk satu pekerjaan; rinciannya (approval, pengambilan, pengecekan) di halaman Peminjaman. */
export function JobLoans({ loans, className }: { loans: EngineerJobLoanView[]; className?: string }) {
  return (
    <ul className={cn("flex flex-col divide-y divide-border text-sm", className)}>
      {loans.map((loan) => (
        <li key={loan.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 py-2.5 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <Link href={`/inventory/peminjaman/${loan.id}`} className="font-mono font-medium hover:underline">
              {loan.number}
            </Link>
            <p className="break-words text-ink-2">{loan.units.join(", ")}</p>
            <p className={cn("text-xs text-muted-foreground", loan.overdue && "font-semibold text-danger")}>
              Jatuh tempo {formatDate(`${loan.dueDate}T00:00:00Z`, "short")} · diajukan {loan.requesterName}
            </p>
          </div>
          {loan.overdue ? (
            <StatusBadge variant="danger">Terlambat</StatusBadge>
          ) : (
            <StatusBadge variant={DEMO_LOAN_STATUS_VARIANT[loan.status]}>{DEMO_LOAN_STATUS_LABEL[loan.status]}</StatusBadge>
          )}
        </li>
      ))}
    </ul>
  );
}
