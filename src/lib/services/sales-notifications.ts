// Notifikasi lonceng Portal Sales (2026-12-01), digabung ke `getNotifications`:
// - Aktivitas: rencana milik user yang terlambat (lewat jam, belum Selesai/Batal) dan yang dijadwalkan hari ini. Satu
//   notifikasi per jenis berisi jumlahnya; aturan hapusnya seperti antrian approval (`seen`): muncul lagi bila ada
//   aktivitas baru yang belum ada saat dihapus. Kunci "hari ini" memuat tanggal, jadi besok muncul lagi.
// - Termin pembayaran: termin opportunity Win yang jatuh di kuartal berjalan (atau termin setahun penuh tahun berjalan),
//   untuk sales pemilik serta Kepala Divisi Sales & Admin (`seesAllSales`) — pengingat penagihan. Kunci memuat periode.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { jakartaDateTime } from "@/lib/attendance";
import { formatRupiah } from "@/lib/format";
import { termLabel } from "@/lib/sales";
import type { NotificationItem } from "./notifications";
import { seesAllSales } from "./portal";

type SalesNotificationUser = { id: string; role: Role; employeeId: string | null };

const MAX_TERM_ITEMS = 20;

export function currentQuarter(todayIso: string): number {
  return Math.ceil(Number(todayIso.slice(5, 7)) / 3);
}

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

async function termItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string): Promise<NotificationItem[]> {
  const year = Number(todayIso.slice(0, 4));
  const quarter = currentQuarter(todayIso);
  const seeAll = await seesAllSales(db, user);
  const terms = await db.salesPaymentTerm.findMany({
    where: {
      year,
      OR: [{ quarter }, { quarter: null }],
      opportunity: { status: "WON", deletedAt: null, ...(seeAll ? {} : { ownerId: user.id }) },
    },
    orderBy: [{ quarter: "asc" }, { amount: "desc" }],
    take: MAX_TERM_ITEMS,
    select: { id: true, year: true, quarter: true, amount: true, note: true, opportunity: { select: { id: true, number: true, customer: { select: { name: true } } } } },
  });
  return terms.map((term) => ({
    key: `salesterm:${term.id}:${term.year}-${term.quarter ?? "Y"}`,
    kind: "payment" as const,
    title: `Termin ${term.opportunity.number} jatuh ${term.quarter ? "kuartal ini" : "tahun ini"}`,
    detail: [term.opportunity.customer.name, termLabel(term.year, term.quarter), formatRupiah(term.amount), term.note].filter(Boolean).join(" · "),
    href: `/sales/opportunity/${term.opportunity.id}`,
    tone: "warning" as const,
  }));
}

/** Semua notifikasi Portal Sales untuk user. Kosong untuk akun yang tidak punya data sales. */
export async function salesNotificationItems(db: PrismaClient, user: SalesNotificationUser, todayIso: string, now: Date): Promise<NotificationItem[]> {
  const [activities, terms] = await Promise.all([activityItems(db, user, todayIso, now), termItems(db, user, todayIso)]);
  return [...activities, ...terms];
}
