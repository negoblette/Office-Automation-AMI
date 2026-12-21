import { OrderReceiptList } from "@/components/shared/order-goods-detail";
import { TIMER_SOON_DAYS, timerLabel } from "@/lib/engineer";
import { formatDate } from "@/lib/format";
import type { EngineerJobView } from "@/lib/services/engineer-job";
import { cn } from "@/lib/utils";

const date = (iso: string) => formatDate(`${iso}T00:00:00Z`);

type GoodsMilestone = NonNullable<EngineerJobView["goods"]>["arrival"];

/** Tanggal kejadiannya, rencananya, atau `empty` bila belum ada keduanya. */
function milestoneText({ status, date: done, plannedDate }: GoodsMilestone, empty: string): string {
  if (status === "SKIPPED") return "Dilewati";
  if (status === "DONE") return done ? date(done) : "Sudah";
  return plannedDate ? `Rencana ${date(plannedDate)}` : empty;
}

/** Sisa timer Implementation, mis. "Batas 14 Jan 2027, sisa 12 hari". Kosong sebelum langkah Penjadwalan selesai. */
export function JobTimer({ dueDate, dueLeft, className }: { dueDate: string | null; dueLeft: number | null; className?: string }) {
  if (!dueDate) return null;
  return (
    <span className={cn(dueLeft !== null && dueLeft <= TIMER_SOON_DAYS && "font-semibold text-warning", dueLeft !== null && dueLeft < 0 && "text-danger", className)}>
      Batas {formatDate(`${dueDate}T00:00:00Z`, "short")}
      {dueLeft !== null && `, ${timerLabel(dueLeft)}`}
    </span>
  );
}

type GoodsState = Pick<EngineerJobView, "goods" | "dueDate" | "dueLeft">;

/** Keadaan barang pesanan (Implementation): sudah datang, dikirim, dan dipasang atau belum, beserta batas selesainya. */
export function GoodsFacts({ job, className }: { job: GoodsState; className?: string }) {
  const { goods } = job;
  if (!goods) return null;
  const facts = [
    { label: "Datang", value: goods.arrival.status === "PENDING" && goods.receipts.length > 0 ? "Baru sebagian" : milestoneText(goods.arrival, "Belum") },
    { label: "Dikirim", value: milestoneText(goods.delivery, "Belum dijadwalkan") },
    { label: "Dipasang", value: milestoneText(goods.installation, "Belum dijadwalkan") },
    { label: "Batas selesai", value: job.dueDate ? <JobTimer dueDate={job.dueDate} dueLeft={job.dueLeft} /> : "Mulai setelah Penjadwalan" },
  ];
  return (
    <dl className={cn("grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-4", className)}>
      {facts.map((fact) => (
        <div key={fact.label}>
          <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{fact.label}</dt>
          <dd className="mt-0.5 text-sm font-medium">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Ringkasan barang untuk Dashboard Engineer & Portal Sales: keadaannya dan isi tiap kedatangan. */
export function JobGoods({ job, className }: { job: GoodsState; className?: string }) {
  if (!job.goods) return null;
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <GoodsFacts job={job} />
      {job.goods.receipts.length > 0 && <OrderReceiptList receipts={job.goods.receipts} />}
    </div>
  );
}
