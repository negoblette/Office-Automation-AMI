// Opportunity Portal Sales (Tahap 3, 2026-12-01): peluang penjualan ke customer (master yang sudah ada).
// - Nilai = Σ qty × harga item (dihitung ulang di server, bukan dari browser).
// - Termin pembayaran per tahun atau per kuartal (nominal boleh berbeda), totalnya = nilai opportunity.
// - Stage pipeline dengan probabilitas (`src/lib/sales.ts`); status Pending / Win / Lost; riwayat setiap perubahan.
// - Hak lihat & ubah sama dengan Contact: staf Sales miliknya, Kepala Divisi Sales & Admin semua (`seesAllSales`).
import type { Prisma, PrismaClient, SalesOpportunityStatus, SalesStage } from "@/generated/prisma/client";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { opportunityTotal, periodToQuarter, weightedAmount, winProbability } from "@/lib/sales";
import type { OpportunityStatusInput, SalesOpportunityInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { nextDocumentNumber } from "./numbering";
import { listSalesOwners, resolveSalesOwner, seesAllSales } from "./portal";
import { visibleContactWhere } from "./sales-contact";

type Db = Prisma.TransactionClient | PrismaClient;

const personSelect = { select: { email: true, employee: { select: { fullName: true } } } } as const;
const personName = (user: { email: string; employee: { fullName: string } | null }) => user.employee?.fullName ?? user.email;

/** Filter opportunity yang boleh dilihat: semua (Kepala Divisi Sales & Admin) atau hanya milik sendiri. */
export async function visibleOpportunityWhere(db: Db, viewer: Actor): Promise<Prisma.SalesOpportunityWhereInput> {
  return (await seesAllSales(db, viewer)) ? { deletedAt: null } : { deletedAt: null, ownerId: viewer.id };
}

const listSelect = {
  id: true,
  number: true,
  name: true,
  stage: true,
  status: true,
  amount: true,
  expectedCloseDate: true,
  closedDate: true,
  ownerId: true,
  updatedAt: true,
  customer: { select: { id: true, name: true } },
  contact: { select: { id: true, fullName: true, deletedAt: true } },
  owner: personSelect,
} satisfies Prisma.SalesOpportunitySelect;

function toListRow(row: Prisma.SalesOpportunityGetPayload<{ select: typeof listSelect }>) {
  const amount = Number(row.amount);
  return {
    id: row.id,
    number: row.number,
    name: row.name,
    stage: row.stage,
    status: row.status,
    amount,
    probability: winProbability(row.stage, row.status),
    weighted: weightedAmount(amount, row.stage, row.status),
    expectedCloseDate: toJakartaIsoDate(row.expectedCloseDate),
    closedDate: row.closedDate ? toJakartaIsoDate(row.closedDate) : null,
    ownerId: row.ownerId,
    ownerName: personName(row.owner),
    customer: row.customer,
    contact: row.contact,
    updatedAt: row.updatedAt,
  };
}

export type OpportunityListRow = ReturnType<typeof toListRow>;

export async function listOpportunities(db: Db, viewer: Actor, filter: { contactId?: string } = {}): Promise<OpportunityListRow[]> {
  const rows = await db.salesOpportunity.findMany({
    where: { ...(await visibleOpportunityWhere(db, viewer)), contactId: filter.contactId },
    select: listSelect,
    orderBy: [{ status: "asc" }, { expectedCloseDate: "asc" }, { createdAt: "desc" }],
  });
  return rows.map(toListRow);
}

/** Ringkasan pipeline: Pending (nilai & tertimbang), Win & Lost di tahun `year` (berdasarkan tanggal closing). */
export function summarizeOpportunities(rows: OpportunityListRow[], year: number) {
  const pending = rows.filter((row) => row.status === "PENDING");
  const closedIn = (status: SalesOpportunityStatus) => rows.filter((row) => row.status === status && row.closedDate?.startsWith(`${year}-`));
  const won = closedIn("WON");
  const lost = closedIn("LOST");
  const sum = (list: OpportunityListRow[], key: "amount" | "weighted") => list.reduce((total, row) => total + row[key], 0);
  return {
    pendingCount: pending.length,
    pendingAmount: sum(pending, "amount"),
    weightedAmount: sum(pending, "weighted"),
    wonCount: won.length,
    wonAmount: sum(won, "amount"),
    lostCount: lost.length,
    /** Persentase keberhasilan tahun ini = Win / (Win + Lost); null bila belum ada yang closing. */
    winRate: won.length + lost.length ? Math.round((won.length / (won.length + lost.length)) * 100) : null,
  };
}

/** Detail lengkap; `null` = tidak ada, sudah dihapus, atau bukan milik viewer. */
export async function getOpportunity(db: Db, viewer: Actor, opportunityId: string) {
  const row = await db.salesOpportunity.findFirst({
    where: { id: opportunityId, ...(await visibleOpportunityWhere(db, viewer)) },
    select: {
      ...listSelect,
      notes: true,
      lostReason: true,
      createdAt: true,
      contactId: true,
      customerId: true,
      createdBy: personSelect,
      items: { orderBy: { sortOrder: "asc" }, select: { id: true, description: true, quantity: true, unitPrice: true } },
      terms: { orderBy: { sortOrder: "asc" }, select: { id: true, year: true, quarter: true, amount: true, note: true } },
      history: {
        orderBy: { createdAt: "desc" },
        select: { id: true, stage: true, status: true, amount: true, note: true, createdAt: true, changedBy: personSelect },
      },
    },
  });
  if (!row) return null;
  return {
    ...toListRow(row),
    customerId: row.customerId,
    contactId: row.contactId,
    notes: row.notes,
    lostReason: row.lostReason,
    createdAt: row.createdAt,
    createdByName: personName(row.createdBy),
    items: row.items.map((item) => ({ ...item, unitPrice: Number(item.unitPrice), total: item.quantity * Number(item.unitPrice) })),
    terms: row.terms.map((term) => ({ ...term, amount: Number(term.amount) })),
    history: row.history.map((entry) => ({ ...entry, amount: Number(entry.amount), changedByName: personName(entry.changedBy) })),
  };
}

export type OpportunityDetail = NonNullable<Awaited<ReturnType<typeof getOpportunity>>>;

async function findEditable(tx: Prisma.TransactionClient, actor: Actor, opportunityId: string) {
  const opportunity = await tx.salesOpportunity.findFirst({ where: { id: opportunityId, ...(await visibleOpportunityWhere(tx, actor)) } });
  if (!opportunity) throw new ServiceError("Opportunity tidak ditemukan");
  return opportunity;
}

async function recordHistory(
  tx: Prisma.TransactionClient,
  actorId: string,
  opportunity: { id: string; stage: SalesStage; status: SalesOpportunityStatus; amount: bigint },
  note: string | null = null,
) {
  await tx.salesOpportunityHistory.create({
    data: { opportunityId: opportunity.id, stage: opportunity.stage, status: opportunity.status, amount: opportunity.amount, note, changedById: actorId },
  });
}

export async function saveOpportunity(db: PrismaClient, actor: Actor, opportunityId: string | null, input: SalesOpportunityInput) {
  return db.$transaction(async (tx) => {
    const before = opportunityId ? await findEditable(tx, actor, opportunityId) : null;
    // Stage hanya berubah selama Pending; opportunity yang sudah Win/Lost dibuka lagi dulu.
    if (before && before.status !== "PENDING" && before.stage !== input.stage) {
      throw new ServiceError("Stage hanya bisa diubah selama status Pending. Buka lagi opportunity ini dulu.", "stage");
    }

    const customer = await tx.customer.findUnique({ where: { id: input.customerId, deletedAt: null } });
    if (!customer) throw new ServiceError("Customer tidak ditemukan", "customerId");
    if (input.contactId) {
      const contact = await tx.salesContact.findFirst({ where: { id: input.contactId, ...(await visibleContactWhere(tx, actor)) } });
      // Contact lama yang sudah tidak terlihat (mis. pindah pemilik) tetap boleh selama tidak diganti.
      const unchanged = before?.contactId === input.contactId;
      if (!contact && !unchanged) throw new ServiceError("Contact tidak ditemukan", "contactId");
      if (contact && contact.customerId !== input.customerId) throw new ServiceError(`Contact ini bukan dari ${customer.name}`, "contactId");
    }
    const ownerId = await resolveSalesOwner(tx, actor, input.ownerId, before?.ownerId ?? null);
    const amount = BigInt(opportunityTotal(input.items));

    const data = {
      name: input.name,
      customerId: input.customerId,
      contactId: input.contactId,
      ownerId,
      stage: input.stage,
      amount,
      expectedCloseDate: fromIsoDate(input.expectedCloseDate),
      notes: input.notes,
    };
    const after = before
      ? await tx.salesOpportunity.update({ where: { id: before.id }, data })
      : await tx.salesOpportunity.create({ data: { ...data, number: await nextDocumentNumber(tx, "OPP"), createdById: actor.id } });

    if (before) {
      await tx.salesOpportunityItem.deleteMany({ where: { opportunityId: after.id } });
      await tx.salesPaymentTerm.deleteMany({ where: { opportunityId: after.id } });
    }
    await tx.salesOpportunityItem.createMany({
      data: input.items.map((item, index) => ({
        opportunityId: after.id,
        sortOrder: index,
        description: item.description,
        quantity: item.quantity,
        unitPrice: BigInt(item.unitPrice),
      })),
    });
    // Termin diurutkan per tahun lalu kuartal (setahun penuh lebih dulu).
    const terms = [...input.terms].sort((a, b) => a.year - b.year || (periodToQuarter(a.period) ?? 0) - (periodToQuarter(b.period) ?? 0));
    await tx.salesPaymentTerm.createMany({
      data: terms.map((term, index) => ({
        opportunityId: after.id,
        sortOrder: index,
        year: term.year,
        quarter: periodToQuarter(term.period),
        amount: BigInt(term.amount),
        note: term.note,
      })),
    });

    if (!before) await recordHistory(tx, actor.id, after, "Opportunity dibuat");
    else if (before.stage !== after.stage) await recordHistory(tx, actor.id, after);

    await logAudit(tx, {
      actorId: actor.id,
      action: before ? "UPDATE" : "CREATE",
      entity: "SalesOpportunity",
      entityId: after.id,
      before,
      after: { ...after, items: input.items, terms: input.terms },
    });
    return after;
  });
}

/** Pindah stage dari halaman detail (hanya Pending). */
export async function changeOpportunityStage(db: PrismaClient, actor: Actor, opportunityId: string, stage: SalesStage) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, opportunityId);
    if (before.status !== "PENDING") throw new ServiceError("Stage hanya bisa diubah selama status Pending");
    if (before.stage === stage) return before;
    const after = await tx.salesOpportunity.update({ where: { id: before.id }, data: { stage } });
    await recordHistory(tx, actor.id, after);
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesOpportunity", entityId: after.id, before, after });
    return after;
  });
}

/** Win / Lost (tanggal closing tidak boleh di masa depan) atau buka lagi ke Pending. */
export async function setOpportunityStatus(db: PrismaClient, actor: Actor, opportunityId: string, input: OpportunityStatusInput) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, opportunityId);
    if (before.status === input.status) throw new ServiceError(`Opportunity sudah berstatus ${input.status === "WON" ? "Win" : input.status === "LOST" ? "Lost" : "Pending"}`);
    if (input.status !== "PENDING" && input.closedDate > toJakartaIsoDate()) throw new ServiceError("Tanggal closing tidak boleh di masa depan", "closedDate");

    const data =
      input.status === "PENDING"
        ? { status: input.status, closedDate: null, lostReason: null }
        : { status: input.status, closedDate: fromIsoDate(input.closedDate), lostReason: input.status === "LOST" ? input.lostReason : null };
    const after = await tx.salesOpportunity.update({ where: { id: before.id }, data });
    const note = input.status === "LOST" ? input.lostReason : (input.note ?? (input.status === "PENDING" ? "Dibuka lagi" : null));
    await recordHistory(tx, actor.id, after, note);
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesOpportunity", entityId: after.id, before, after });
    return after;
  });
}

export async function deleteOpportunity(db: PrismaClient, actor: Actor, opportunityId: string) {
  return db.$transaction(async (tx) => {
    const before = await findEditable(tx, actor, opportunityId);
    await tx.salesOpportunity.update({ where: { id: before.id }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesOpportunity", entityId: before.id, before });
  });
}

/** Pilihan form opportunity: customer aktif, contact yang terlihat (dengan customer-nya), dan pemilik (Kepala Divisi/Admin). */
export async function opportunityFormOptions(db: Db, viewer: Actor) {
  const [customers, contacts, seeAll] = await Promise.all([
    db.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.salesContact.findMany({
      where: await visibleContactWhere(db, viewer),
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, position: true, customerId: true },
    }),
    seesAllSales(db, viewer),
  ]);
  const owners = seeAll ? (await listSalesOwners(db)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  return {
    customers: customers.map((c) => ({ value: c.id, label: c.name })),
    contacts: contacts.map((c) => ({ value: c.id, label: c.position ? `${c.fullName} — ${c.position}` : c.fullName, customerId: c.customerId })),
    owners,
  };
}

export type OpportunityFormOptions = Awaited<ReturnType<typeof opportunityFormOptions>>;
