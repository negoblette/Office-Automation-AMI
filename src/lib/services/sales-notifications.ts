// Notifikasi lonceng Portal Sales (2026-12-01), digabung ke `getNotifications`:
// - Aktivitas: rencana milik user yang terlambat (lewat jam, belum Selesai/Batal) dan yang dijadwalkan hari ini. Satu
//   notifikasi per jenis berisi jumlahnya; aturan hapusnya seperti antrian approval (`seen`): muncul lagi bila ada
//   aktivitas baru yang belum ada saat dihapus. Kunci "hari ini" memuat tanggal, jadi besok muncul lagi.
// - Termin pembayaran (per item sejak 2026-12-02, tanggal bebas): termin opportunity Win yang jatuh tempo hari ini s.d.
//   14 hari lagi, untuk sales pemilik serta Kepala Divisi Sales & Admin (`seesAllSales`) — pengingat penagihan. Kunci memuat
//   tanggal jatuh tempo; status bayar belum dicatat, jadi termin yang sudah lewat tidak diingatkan lagi. Termin yang sudah
//   ditandai di-invoice (Pending Invoice per termin, 2026-12-04) tidak diingatkan.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { jakartaDateTime } from "@/lib/attendance";
import { formatDate, fromIsoDate, formatRupiah } from "@/lib/format";
import { opportunityTitle } from "@/lib/sales";
import type { NotificationItem } from "./notifications";
import { seesAllSales } from "./portal";

type SalesNotificationUser = { id: string; role: Role; employeeId: string | null };

const MAX_TERM_ITEMS = 20;
/** Termin diingatkan mulai 14 hari sebelum jatuh tempo. */
export const TERM_REMINDER_DAYS = 14;

async function activityItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string, now: Date): Promise<NotificationItem[]> {
  const planned = await db.salesActivity.findMany({
    where: { ownerId: user.id, deletedAt: null, status: "PLANNED", scheduledAt: { lte: jakartaDateTime(todayIso, "23:59") } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, subject: true, scheduledAt: true },
  });
  const overdue = planned.filter((a) => a.scheduledAt.getTime() < now.getTime());
  const today = planned.filter((a) => a.scheduledAt.getTime() >= now.getTime());
  const items: NotificationItem[] = [];
  if (overdue.length) {
    items.push({
      key: "salesoverdue",
      kind: "activity",
      title: `${overdue.length} aktivitas sales terlambat`,
      detail: overdue.length === 1 ? `${overdue[0].subject} — isi hasilnya atau batalkan` : "Isi hasilnya atau batalkan",
      href: "/sales/aktivitas",
      tone: "danger",
      seen: overdue.map((a) => a.id),
    });
  }
  if (today.length) {
    items.push({
      key: `salestoday:${todayIso}`,
      kind: "activity",
      title: `${today.length} aktivitas sales hari ini`,
      detail: today.length === 1 ? today[0].subject : today.slice(0, 2).map((a) => a.subject).join(", ") + (today.length > 2 ? ", …" : ""),
      href: "/sales/aktivitas",
      tone: "info",
      seen: today.map((a) => a.id),
    });
  }
  return items;
}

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
export async function salesNotificationItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string, now: Date): Promise<NotificationItem[]> {
  const [activities, terms] = await Promise.all([activityItems(db, user, todayIso, now), termItems(db, user, todayIso)]);
  return [...activities, ...terms];
}
