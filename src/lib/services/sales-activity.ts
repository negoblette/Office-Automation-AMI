// Aktivitas Portal Sales (Tahap 4, 2026-12-01): telepon, meeting, kunjungan, email, demo ke customer — opsional terhubung
// ke contact & opportunity dari customer yang sama. Status Rencana (lewat waktunya = terlambat) → Selesai (hasil wajib) /
// Batal. Hak lihat & ubah sama dengan Contact/Opportunity: staf Sales miliknya, Kepala Divisi Sales & Admin semua.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { jakartaDateTime } from "@/lib/attendance";
import { toJakartaIsoDate } from "@/lib/format";
import { isActivityOverdue, opportunityTitle } from "@/lib/sales";
import type { SalesActivityInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { listSalesOwners, resolveSalesOwner, seesAllSales } from "./portal";
import { visibleContactWhere } from "./sales-contact";
import { visibleOpportunityWhere } from "./sales-opportunity";

type Db = Prisma.TransactionClient | PrismaClient;

export async function visibleActivityWhere(db: Db, viewer: Actor): Promise<Prisma.SalesActivityWhereInput> {
  return (await seesAllSales(db, viewer)) ? { deletedAt: null } : { deletedAt: null, ownerId: viewer.id };
}

const activitySelect = {
  id: true,
  type: true,
  subject: true,
  scheduledAt: true,
  status: true,
  notes: true,
  result: true,
  completedAt: true,
  ownerId: true,
  customer: { select: { id: true, name: true } },
  contact: { select: { id: true, fullName: true, deletedAt: true } },
  opportunity: { select: { id: true, number: true, name: true, deletedAt: true } },
  owner: { select: { email: true, employee: { select: { fullName: true } } } },
} satisfies Prisma.SalesActivitySelect;

function toRow(row: Prisma.SalesActivityGetPayload<{ select: typeof activitySelect }>) {
  const { owner, ...rest } = row;
  return {
    // Contact / opportunity yang sudah dihapus (`deletedAt`) tetap tampil namanya, tanpa tautan.
    ...rest,
    ownerName: owner.employee?.fullName ?? owner.email,
    /** Untuk form ubah: tanggal & jam Jakarta. */
    date: toJakartaIsoDate(row.scheduledAt),
    time: new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Jakarta", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(row.scheduledAt),
  };
}

export type ActivityRow = ReturnType<typeof toRow>;

/** Urutan: rencana terdekat dulu (yang terlambat paling atas), lalu yang sudah selesai/batal terbaru. */
export async function listActivities(db: Db, viewer: Actor, filter: { contactId?: string; opportunityId?: string } = {}): Promise<ActivityRow[]> {
  const rows = await db.salesActivity.findMany({
    where: { ...(await visibleActivityWhere(db, viewer)), contactId: filter.contactId, opportunityId: filter.opportunityId },
    select: activitySelect,
    orderBy: { scheduledAt: "asc" },
  });
  const planned = rows.filter((row) => row.status === "PLANNED");
  const closed = rows.filter((row) => row.status !== "PLANNED").reverse();
  return [...planned, ...closed].map(toRow);
}

/** Ringkasan: rencana terlambat, rencana hari ini, dan aktivitas selesai bulan ini (per tanggal aktivitas, Jakarta). */
export function summarizeActivities(rows: ActivityRow[], now: Date = new Date()) {
  const today = toJakartaIsoDate(now);
  const month = today.slice(0, 7);
  return {
    overdue: rows.filter((row) => isActivityOverdue(row, now)).length,
    today: rows.filter((row) => row.status === "PLANNED" && row.date === today && !isActivityOverdue(row, now)).length,
    upcoming: rows.filter((row) => row.status === "PLANNED" && row.date > today).length,
    doneThisMonth: rows.filter((row) => row.status === "DONE" && row.date.startsWith(month)).length,
  };
}

async function findEditable(tx: Prisma.TransactionClient, actor: Actor, activityId: string) {
  const activity = await tx.salesActivity.findFirst({ where: { id: activityId, ...(await visibleActivityWhere(tx, actor)) } });
  if (!activity) throw new ServiceError("Aktivitas tidak ditemukan");
  return activity;
}

export async function saveActivity(db: PrismaClient, actor: Actor, activityId: string | null, input: SalesActivityInput, now: Date = new Date()) {
  return db.$transaction(async (tx) => {
    const before = activityId ? await findEditable(tx, actor, activityId) : null;
    const scheduledAt = jakartaDateTime(input.date, input.time);
    if (input.status === "DONE" && scheduledAt.getTime() > now.getTime()) {
      throw new ServiceError("Aktivitas yang sudah selesai tidak boleh dijadwalkan di masa depan", "date");
    }

    const customer = await tx.customer.findUnique({ where: { id: input.customerId, deletedAt: null } });
    if (!customer) throw new ServiceError("Customer tidak ditemukan", "customerId");
    if (input.contactId && input.contactId !== before?.contactId) {
      const contact = await tx.salesContact.findFirst({ where: { id: input.contactId, ...(await visibleContactWhere(tx, actor)) } });
      if (!contact) throw new ServiceError("Contact tidak ditemukan", "contactId");
      if (contact.customerId !== input.customerId) throw new ServiceError(`Contact ini bukan dari ${customer.name}`, "contactId");
    }
    if (input.opportunityId && input.opportunityId !== before?.opportunityId) {
      const opportunity = await tx.salesOpportunity.findFirst({ where: { id: input.opportunityId, ...(await visibleOpportunityWhere(tx, actor)) } });
      if (!opportunity) throw new ServiceError("Opportunity tidak ditemukan", "opportunityId");
      if (opportunity.customerId !== input.customerId) throw new ServiceError(`Opportunity ini bukan untuk ${customer.name}`, "opportunityId");
    }
    const ownerId = await resolveSalesOwner(tx, actor, input.ownerId, before?.ownerId ?? null);

    const data = {
      type: input.type,
      subject: input.subject,
      scheduledAt,
      status: input.status,
      customerId: input.customerId,
      contactId: input.contactId,
      opportunityId: input.opportunityId,
      ownerId,
      notes: input.notes,
      result: input.status === "DONE" ? input.result : null,
      completedAt: input.status === "DONE" ? (before?.status === "DONE" ? before.completedAt : now) : null,
    };
    const after = before
      ? await tx.salesActivity.update({ where: { id: before.id }, data })
      : await tx.salesActivity.create({ data: { ...data, createdById: actor.id } });
    await logAudit(tx, { actorId: actor.id, action: before ? "UPDATE" : "CREATE", entity: "SalesActivity", entityId: after.id, before, after });
    return after;
  });
}

/** Rencana → Selesai dengan hasil. Rencana yang dijadwalkan di masa depan juga boleh (mis. meeting dimajukan). */
export async function completeActivity(db: PrismaClient, actor: Actor, activityId: string, result: string, now: Date = new Date()) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, activityId);
    if (before.status !== "PLANNED") throw new ServiceError("Hanya aktivitas berstatus Rencana yang bisa ditandai Selesai");
    const after = await tx.salesActivity.update({
      where: { id: before.id },
      // Dikerjakan lebih awal dari jadwal → tanggal aktivitas ikut hari ini supaya laporan tidak mencatat di masa depan.
      data: { status: "DONE", result, completedAt: now, scheduledAt: before.scheduledAt > now ? now : before.scheduledAt },
    });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesActivity", entityId: after.id, before, after });
    return after;
  });
}

export async function cancelActivity(db: PrismaClient, actor: Actor, activityId: string) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, activityId);
    if (before.status !== "PLANNED") throw new ServiceError("Hanya aktivitas berstatus Rencana yang bisa dibatalkan");
    const after = await tx.salesActivity.update({ where: { id: before.id }, data: { status: "CANCELLED" } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesActivity", entityId: after.id, before, after });
    return after;
  });
}

export async function deleteActivity(db: PrismaClient, actor: Actor, activityId: string) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, activityId);
    await tx.salesActivity.update({ where: { id: before.id }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesActivity", entityId: before.id, before });
  });
}

/** Pilihan form aktivitas: customer, contact & opportunity yang terlihat (dengan customer-nya), pemilik (Kepala Divisi/Admin). */
export async function activityFormOptions(db: Db, viewer: Actor) {
  const [customers, contacts, opportunities, seeAll] = await Promise.all([
    db.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.salesContact.findMany({ where: await visibleContactWhere(db, viewer), orderBy: { fullName: "asc" }, select: { id: true, fullName: true, customerId: true } }),
    db.salesOpportunity.findMany({
      where: await visibleOpportunityWhere(db, viewer),
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      select: { id: true, number: true, name: true, status: true, customerId: true, contactId: true, customer: { select: { name: true } } },
    }),
    seesAllSales(db, viewer),
  ]);
  const owners = seeAll ? (await listSalesOwners(db)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  return {
    customers: customers.map((c) => ({ value: c.id, label: c.name })),
    contacts: contacts.map((c) => ({ value: c.id, label: c.fullName, customerId: c.customerId })),
    opportunities: opportunities.map((o) => ({
      value: o.id,
      label: `${opportunityTitle(o.customer.name, o.name)} (${o.number})${o.status === "PENDING" ? "" : o.status === "WON" ? " · Win" : " · Lost"}`,
      customerId: o.customerId,
      contactId: o.contactId,
    })),
    owners,
  };
}

export type ActivityFormOptions = Awaited<ReturnType<typeof activityFormOptions>>;
