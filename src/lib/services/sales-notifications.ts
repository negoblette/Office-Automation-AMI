// Notifikasi lonceng Portal Sales (2026-12-01), digabung ke `getNotifications`. Notifikasi aktivitas dihapus bersama fiturnya (2026-12-11).
// - Termin pembayaran (per item sejak 2026-12-02, tanggal bebas): termin opportunity Win yang jatuh tempo hari ini s.d.
//   14 hari lagi, untuk sales pemilik serta Kepala Divisi Sales & Admin (`seesAllSales`) — pengingat penagihan. Kunci memuat
//   tanggal jatuh tempo; status bayar belum dicatat, jadi termin yang sudah lewat tidak diingatkan lagi. Termin yang sudah
//   ditandai di-invoice (Pending Invoice per termin, 2026-12-04) tidak diingatkan.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { formatDate, fromIsoDate, formatRupiah } from "@/lib/format";
import { opportunityTitle } from "@/lib/sales";
import type { NotificationItem } from "./notifications";
import { seesAllSales } from "./portal";

type SalesNotificationUser = { id: string; role: Role; employeeId: string | null };

const MAX_TERM_ITEMS = 20;
/** Termin diingatkan mulai 14 hari sebelum jatuh tempo. */
export const TERM_REMINDER_DAYS = 14;

function addDays(iso: string, days: number): string {
  const date = fromIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function termItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string): Promise<NotificationItem[]> {
  const seeAll = await seesAllSales(db, user);
  const terms = await db.salesPaymentTerm.findMany({
    where: {
      dueDate: { gte: fromIsoDate(todayIso), lte: fromIsoDate(addDays(todayIso, TERM_REMINDER_DAYS)) },
      invoicedAt: null,
      opportunity: { status: "WON", deletedAt: null, ...(seeAll ? {} : { ownerId: user.id }) },
    },
    orderBy: [{ dueDate: "asc" }, { amount: "desc" }],
    take: MAX_TERM_ITEMS,
    select: {
      id: true,
      dueDate: true,
      amount: true,
      note: true,
      item: { select: { description: true } },
      opportunity: { select: { id: true, number: true, name: true, customer: { select: { name: true } } } },
    },
  });
  return terms.map((term) => {
    // Filter rentang tanggal menjamin dueDate terisi (termin tanpa tanggal tidak diingatkan).
    const dueDate = term.dueDate!;
    const due = dueDate.toISOString().slice(0, 10);
    return {
      key: `salesterm:${term.id}:${due}`,
      kind: "payment" as const,
      title: `Termin ${term.opportunity.number} jatuh tempo ${due === todayIso ? "hari ini" : formatDate(dueDate, "short")}`,
      detail: [opportunityTitle(term.opportunity.customer.name, term.opportunity.name), term.item?.description, formatRupiah(term.amount), term.note].filter(Boolean).join(" · "),
      href: `/sales/opportunity/${term.opportunity.id}`,
      tone: due === todayIso ? ("danger" as const) : ("warning" as const),
    };
  });
}

/** Semua notifikasi Portal Sales untuk user. Kosong untuk akun yang tidak punya data sales. */
export async function salesNotificationItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string): Promise<NotificationItem[]> {
  return termItems(db, user, todayIso);
}
