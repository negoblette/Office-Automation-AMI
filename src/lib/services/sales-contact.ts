// Contact Portal Sales (Tahap 2, 2026-12-01): orang di perusahaan customer yang dihubungi sales. Customer memakai master
// yang sudah ada (tidak dibuat otomatis). Hak: staf Sales melihat & mengubah contact miliknya; Kepala Divisi Sales &
// Admin (`seesAllSales`) melihat & mengubah semua serta bisa memilih/memindah pemilik. Hapus = soft delete.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SalesContactInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { listSalesOwners, seesAllSales } from "./portal";

type Db = Prisma.TransactionClient | PrismaClient;

const contactSelect = {
  id: true,
  fullName: true,
  position: true,
  department: true,
  phone: true,
  email: true,
  notes: true,
  ownerId: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { id: true, name: true } },
  owner: { select: { email: true, employee: { select: { fullName: true } } } },
} satisfies Prisma.SalesContactSelect;

function toRow(contact: Prisma.SalesContactGetPayload<{ select: typeof contactSelect }>) {
  const { owner, ...rest } = contact;
  return { ...rest, ownerName: owner.employee?.fullName ?? owner.email };
}

export type SalesContactRow = ReturnType<typeof toRow>;

/** Filter data yang boleh dilihat: semua (Kepala Divisi Sales & Admin) atau hanya milik sendiri. */
async function visibleWhere(db: Db, viewer: Actor): Promise<Prisma.SalesContactWhereInput> {
  return (await seesAllSales(db, viewer)) ? { deletedAt: null } : { deletedAt: null, ownerId: viewer.id };
}

export async function listContacts(db: Db, viewer: Actor): Promise<SalesContactRow[]> {
  const contacts = await db.salesContact.findMany({
    where: await visibleWhere(db, viewer),
    select: contactSelect,
    orderBy: [{ customer: { name: "asc" } }, { fullName: "asc" }],
  });
  return contacts.map(toRow);
}

/** `null` = tidak ada, sudah dihapus, atau bukan milik viewer (tidak dibedakan supaya tidak membocorkan keberadaan data). */
export async function getContact(db: Db, viewer: Actor, contactId: string): Promise<SalesContactRow | null> {
  const contact = await db.salesContact.findFirst({ where: { id: contactId, ...(await visibleWhere(db, viewer)) }, select: contactSelect });
  return contact ? toRow(contact) : null;
}

/** Pemilik contact: staf selalu dirinya sendiri; Kepala Divisi Sales & Admin memilih dari akun Sales aktif. */
async function resolveOwner(tx: Prisma.TransactionClient, actor: Actor, requested: string | null, current: string | null): Promise<string> {
  if (!(await seesAllSales(tx, actor))) return current ?? actor.id;
  const ownerId = requested ?? current ?? actor.id;
  if (ownerId === current) return ownerId;
  const owners = await listSalesOwners(tx);
  if (!owners.some((owner) => owner.id === ownerId)) throw new ServiceError("Pemilik harus akun Sales yang aktif", "ownerId");
  return ownerId;
}

export async function saveContact(db: PrismaClient, actor: Actor, contactId: string | null, input: SalesContactInput) {
  return db.$transaction(async (tx) => {
    const before = contactId ? await tx.salesContact.findFirst({ where: { id: contactId, ...(await visibleWhere(tx, actor)) } }) : null;
    if (contactId && !before) throw new ServiceError("Contact tidak ditemukan");

    const customer = await tx.customer.findUnique({ where: { id: input.customerId, deletedAt: null } });
    if (!customer) throw new ServiceError("Customer tidak ditemukan", "customerId");
    const ownerId = await resolveOwner(tx, actor, input.ownerId, before?.ownerId ?? null);

    // Cegah contact ganda di customer yang sama (nama sama, atau email sama), siapa pun pemiliknya.
    const duplicate = await tx.salesContact.findFirst({
      where: {
        deletedAt: null,
        customerId: input.customerId,
        id: contactId ? { not: contactId } : undefined,
        OR: [{ fullName: { equals: input.fullName, mode: "insensitive" } }, ...(input.email ? [{ email: { equals: input.email, mode: "insensitive" as const } }] : [])],
      },
      select: { fullName: true, email: true, owner: { select: { email: true, employee: { select: { fullName: true } } } } },
    });
    if (duplicate) {
      const ownerName = duplicate.owner.employee?.fullName ?? duplicate.owner.email;
      const sameName = duplicate.fullName.toLowerCase() === input.fullName.toLowerCase();
      throw new ServiceError(
        `${sameName ? `Contact "${duplicate.fullName}"` : `Email ${duplicate.email}`} sudah terdaftar di ${customer.name} (milik ${ownerName})`,
        sameName ? "fullName" : "email",
      );
    }

    const data = {
      customerId: input.customerId,
      ownerId,
      fullName: input.fullName,
      position: input.position,
      department: input.department,
      phone: input.phone,
      email: input.email,
      notes: input.notes,
    };
    const after = before
      ? await tx.salesContact.update({ where: { id: before.id }, data })
      : await tx.salesContact.create({ data: { ...data, createdById: actor.id } });
    await logAudit(tx, { actorId: actor.id, action: before ? "UPDATE" : "CREATE", entity: "SalesContact", entityId: after.id, before, after });
    return after;
  });
}

export async function deleteContact(db: PrismaClient, actor: Actor, contactId: string) {
  return db.$transaction(async (tx) => {
    const contact = await tx.salesContact.findFirst({ where: { id: contactId, ...(await visibleWhere(tx, actor)) } });
    if (!contact) throw new ServiceError("Contact tidak ditemukan");
    await tx.salesContact.update({ where: { id: contactId }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesContact", entityId: contactId, before: contact });
  });
}
