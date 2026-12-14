// Opportunity Portal Sales (Tahap 3, 2026-12-01): peluang penjualan ke customer (master yang sudah ada).
// - Nama tampilan "<Customer> - <Nama opti>" (`opportunityTitle`, 2026-12-02).
// - Item opsional (2026-12-02): jenis, vendor, harga jual & harga beli (COGS). Nilai = Σ qty × harga jual, COGS = Σ qty ×
//   harga beli (dihitung ulang di server, bukan dari browser).
// - Termin pembayaran per item (2026-12-02): bayar penuh (tanggal opsional) atau cicil dengan tanggal bebas.
// - Revisi 2026-12-04: SKU, vendor dari master Customer, cara bayar & tanggal termin opsional, nomor SO, Pending Invoice.
// - Revisi #3 2026-12-04: invoice PER TAGIHAN — tiap termin (atau item tanpa termin) opportunity Win ditandai di-invoice
//   sendiri (`setInvoiceUnit`); revenue = tagihan yang sudah di-invoice (`revenueRecognition`). Sales process wajib di form.
// - 2026-12-04: Services Internal (`LOCAL_AMI`) → vendor otomatis PT Artha Mitra Interdata (`amiCompany`); COGS per termin bisa diatur
//   (`cogsAmount`, kosong = dibagi sebanding nominal); vendor yang sudah dihapus dari master tetap boleh bila tidak diganti.
// - Revisi #4 2026-12-10: Win wajib punya termin pembayaran lengkap (`requireWinPayments`, diisi di dialog Win); nama tagihan di
//   Pending Invoice = jenis barang; saran item dari Database Item (`sales-catalog.ts`).
// - Stage pipeline dengan probabilitas (`src/lib/sales.ts`); status Pending / Win / Lost; riwayat setiap perubahan.
// - Hak lihat & ubah sama dengan Contact: staf Sales miliknya, Kepala Divisi Sales & Admin semua (`seesAllSales`).
import type { CompanyRole, Prisma, PrismaClient, SalesOpportunityStatus, SalesStage } from "@/generated/prisma/client";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import {
  AMI_COMPANY_NAME,
  billLabel,
  COMPANY_ROLE_LABEL,
  HARDWARE_TYPE_SUGGESTIONS,
  itemCategoryLabel,
  itemGroup,
  type SalesItemGroup,
  opportunityTitle,
  opportunityTotal,
  SUPPLIER_ROLES,
  weightedAmount,
  winProbability,
} from "@/lib/sales";
import { type InvoiceUnitInput, type OpportunityStatusInput, paymentIssues, type SalesOpportunityInput, type WinItemInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { closeOpenEngineerJobs } from "./engineer-job-close";
import { ServiceError } from "./errors";
import { nextDocumentNumber } from "./numbering";
import { listSalesOwners, resolveSalesOwner, seesAllSales } from "./portal";
import { catalogSuggestions } from "./sales-catalog";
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
  salesOrderNo: true,
  salesProcess: true,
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
    /** "<Customer> - <Nama opti>". */
    title: opportunityTitle(row.customer.name, row.name),
    stage: row.stage,
    status: row.status,
    amount,
    probability: winProbability(row.stage, row.status),
    weighted: weightedAmount(amount, row.stage, row.status),
    expectedCloseDate: toJakartaIsoDate(row.expectedCloseDate),
    closedDate: row.closedDate ? toJakartaIsoDate(row.closedDate) : null,
    salesOrderNo: row.salesOrderNo,
    salesProcess: row.salesProcess,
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
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          description: true,
          sku: true,
          category: true,
          licenseTerm: true,
          serviceProvider: true,
          hardwareType: true,
          vendor: { select: { id: true, name: true, deletedAt: true } },
          quantity: true,
          unitPrice: true,
          unitCost: true,
          paymentMode: true,
          invoicedAt: true,
          terms: { orderBy: { sortOrder: "asc" }, select: { id: true, dueDate: true, amount: true, cogsAmount: true, note: true, invoicedAt: true } },
        },
      },
      // Termin lama (per tahun/kuartal sebelum 2026-12-02) yang tidak terhubung ke item.
      terms: { where: { itemId: null }, orderBy: { dueDate: "asc" }, select: { id: true, dueDate: true, amount: true, note: true } },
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
    items: row.items.map((item) => {
      const unitPrice = Number(item.unitPrice);
      const unitCost = item.unitCost === null ? null : Number(item.unitCost);
      return {
        ...item,
        unitPrice,
        unitCost,
        total: item.quantity * unitPrice,
        cogs: unitCost === null ? null : item.quantity * unitCost,
        invoicedAt: isoOrNull(item.invoicedAt),
        terms: item.terms.map((term) => ({
          ...term,
          dueDate: isoOrNull(term.dueDate),
          amount: Number(term.amount),
          cogsAmount: term.cogsAmount === null ? null : Number(term.cogsAmount),
          invoicedAt: isoOrNull(term.invoicedAt),
        })),
      };
    }),
    cogs: row.items.reduce((sum, item) => sum + (item.unitCost === null ? 0 : item.quantity * Number(item.unitCost)), 0),
    legacyTerms: row.terms.map((term) => ({ ...term, dueDate: term.dueDate ? toJakartaIsoDate(term.dueDate) : null, amount: Number(term.amount) })),
    history: row.history.map((entry) => ({ ...entry, amount: Number(entry.amount), changedByName: personName(entry.changedBy) })),
  };
}

export type OpportunityDetail = NonNullable<Awaited<ReturnType<typeof getOpportunity>>>;

const isoOrNull = (date: Date | null) => (date ? toJakartaIsoDate(date) : null);

/**
 * Kunci baris opportunity (simpan / ganti status / tanda invoice / permintaan engineer tidak saling menimpa). Urutan kunci:
 * opportunity → pekerjaan engineer.
 */
export async function lockOpportunity(tx: Prisma.TransactionClient, opportunityId: string) {
  await tx.$queryRaw`SELECT id FROM "SalesOpportunity" WHERE id = ${opportunityId} FOR UPDATE`;
}

/** Jumlah tagihan (termin / item tanpa termin) opportunity yang sudah ditandai di-invoice. */
async function invoicedUnitCount(tx: Prisma.TransactionClient, opportunityId: string): Promise<number> {
  const [terms, items] = await Promise.all([
    tx.salesPaymentTerm.count({ where: { opportunityId, itemId: { not: null }, invoicedAt: { not: null } } }),
    tx.salesOpportunityItem.count({ where: { opportunityId, invoicedAt: { not: null } } }),
  ]);
  return terms + items;
}

const INVOICED_LOCK_MESSAGE = "Opportunity ini punya tagihan yang sudah di-invoice. Batalkan tandanya dulu di menu Pending Invoice.";

/** Identitas tagihan untuk mempertahankan tanda invoice saat item ditulis ulang (nama item + tanggal + nominal). */
const termKey = (description: string, dueDate: string | null, amount: number) => `term|${description.trim().toLowerCase()}|${dueDate ?? ""}|${amount}`;
const itemKey = (description: string, total: number) => `item|${description.trim().toLowerCase()}|${total}`;

type PaymentInput = Pick<WinItemInput, "quantity" | "unitPrice" | "unitCost" | "paymentMode" | "fullDueDate" | "installments">;

/** Baris termin sebuah item: bayar penuh bertanggal → satu termin; cicil → terminnya (tanggal boleh kosong); belum diatur → tanpa termin. */
function termRows(opportunityId: string, item: PaymentInput) {
  const terms =
    item.paymentMode === "FULL"
      ? item.fullDueDate
        ? [{ dueDate: item.fullDueDate, amount: item.quantity * item.unitPrice, cogs: null, note: null }]
        : []
      : item.paymentMode === "INSTALLMENT"
        ? item.installments
        : [];
  return terms.map((term, index) => ({
    opportunityId,
    sortOrder: index,
    dueDate: term.dueDate ? fromIsoDate(term.dueDate) : null,
    amount: BigInt(term.amount),
    cogsAmount: term.cogs === null ? null : BigInt(term.cogs),
    note: term.note,
  }));
}

/** Cara bayar item yang tersimpan, dalam bentuk isian form. */
async function storedPayments(tx: Prisma.TransactionClient, opportunityId: string) {
  const items = await tx.salesOpportunityItem.findMany({
    where: { opportunityId },
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      description: true,
      quantity: true,
      unitPrice: true,
      unitCost: true,
      paymentMode: true,
      terms: { orderBy: { sortOrder: "asc" }, select: { dueDate: true, amount: true, cogsAmount: true, note: true } },
    },
  });
  return items.map((item) => ({
    id: item.id,
    description: item.description,
    quantity: item.quantity,
    unitPrice: Number(item.unitPrice),
    unitCost: item.unitCost === null ? null : Number(item.unitCost),
    paymentMode: item.paymentMode,
    fullDueDate: item.paymentMode === "FULL" && item.terms[0] ? isoOrNull(item.terms[0].dueDate) : null,
    installments:
      item.paymentMode === "INSTALLMENT"
        ? item.terms.map((t) => ({ dueDate: isoOrNull(t.dueDate), amount: Number(t.amount), cogs: t.cogsAmount === null ? null : Number(t.cogsAmount), note: t.note }))
        : [],
  }));
}

/** Masalah pertama yang membuat termin pembayaran belum lengkap (syarat Win, 2026-12-10); null = lengkap. */
function findPaymentIssue(items: (PaymentInput & { description: string })[]): { message: string; field: string } | null {
  if (!items.length) return { message: "Isi item dan termin pembayarannya dulu.", field: "items" };
  for (const [index, item] of items.entries()) {
    const [issue] = paymentIssues(item, { required: true });
    if (issue) return { message: `${item.description}: ${issue.message}`, field: ["items", index, ...issue.path].join(".") };
  }
  return null;
}

/**
 * Syarat Win (2026-12-10): termin pembayaran semua item lengkap. `submitted` (dari dialog Win) menggantikan termin yang
 * tersimpan; qty & harga selalu dari database.
 */
async function requireWinPayments(tx: Prisma.TransactionClient, opportunityId: string, submitted: WinItemInput[] | undefined) {
  const stored = await storedPayments(tx, opportunityId);
  if (submitted && (submitted.length !== stored.length || stored.some((item, index) => submitted[index].id !== item.id))) {
    throw new ServiceError("Item opportunity ini baru saja berubah. Muat ulang halaman lalu coba lagi.");
  }
  const items = submitted
    ? stored.map((item, index) => ({ ...item, paymentMode: submitted[index].paymentMode, fullDueDate: submitted[index].fullDueDate, installments: submitted[index].installments }))
    : stored;
  const issue = findPaymentIssue(items);
  if (issue) throw new ServiceError(`Termin pembayaran wajib diisi sebelum Win. ${issue.message}`, issue.field);
  if (!submitted) return;
  // Termin lama tanpa item (sebelum 2026-12-02) ikut diganti, sama seperti saat opportunity diubah.
  await tx.salesPaymentTerm.deleteMany({ where: { opportunityId } });
  for (const item of items) {
    await tx.salesOpportunityItem.update({ where: { id: item.id }, data: { paymentMode: item.paymentMode, terms: { create: termRows(opportunityId, item) } } });
  }
}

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
    if (opportunityId) await lockOpportunity(tx, opportunityId);
    const before = opportunityId ? await findEditable(tx, actor, opportunityId) : null;
    // Stage hanya berubah selama Pending; opportunity yang sudah Win/Lost dibuka lagi dulu.
    if (before && before.status !== "PENDING" && before.stage !== input.stage) {
      throw new ServiceError("Stage hanya bisa diubah selama status Pending. Buka lagi opportunity ini dulu.", "stage");
    }

    const customer = await tx.customer.findUnique({ where: { id: input.customerId, deletedAt: null } });
    if (!customer) throw new ServiceError("Customer tidak ditemukan", "customerId");
    await ensureCompanyRole(tx, customer, "CUSTOMER");
    // Vendor item = perusahaan di master Customer; yang belum berlabel distributor/vendor/principal otomatis diberi label Vendor.
    // Vendor yang sudah dihapus dari master tetap boleh selama sudah dipakai opportunity ini (tidak diganti).
    const usedVendorIds = before
      ? new Set((await tx.salesOpportunityItem.findMany({ where: { opportunityId: before.id, vendorId: { not: null } }, select: { vendorId: true } })).map((i) => i.vendorId!))
      : new Set<string>();
    const vendorIds: (string | null)[] = [];
    for (const [index, item] of input.items.entries()) {
      // Services Internal (AMI sendiri) tanpa vendor → otomatis perusahaan sendiri (dibuat berlabel Vendor bila belum ada).
      if (!item.vendorId && item.category === "SERVICE" && item.serviceProvider === "LOCAL_AMI") {
        vendorIds.push((await amiCompany(tx, true))!.id);
        continue;
      }
      if (!item.vendorId) {
        vendorIds.push(null);
        continue;
      }
      const vendor = await tx.customer.findUnique({ where: { id: item.vendorId } });
      if (!vendor || (vendor.deletedAt && !usedVendorIds.has(vendor.id))) throw new ServiceError("Vendor tidak ditemukan", `items.${index}.vendorId`);
      if (!vendor.deletedAt && !vendor.roles.some((role) => (SUPPLIER_ROLES as readonly CompanyRole[]).includes(role))) await ensureCompanyRole(tx, vendor, "VENDOR");
      vendorIds.push(vendor.id);
    }
    if (input.contactId) {
      const contact = await tx.salesContact.findFirst({ where: { id: input.contactId, ...(await visibleContactWhere(tx, actor)) } });
      // Contact lama yang sudah tidak terlihat (mis. pindah pemilik) tetap boleh selama tidak diganti.
      const unchanged = before?.contactId === input.contactId;
      if (!contact && !unchanged) throw new ServiceError("Contact tidak ditemukan", "contactId");
      if (contact && contact.customerId !== input.customerId) throw new ServiceError(`Contact ini bukan dari ${customer.name}`, "contactId");
    }
    // Opportunity Win yang terminnya sudah lengkap tidak boleh dikosongkan lagi (2026-12-10). Win lama yang belum lengkap tetap
    // bisa diubah apa adanya.
    if (before?.status === "WON" && !findPaymentIssue(await storedPayments(tx, before.id))) {
      const issue = findPaymentIssue(input.items);
      if (issue) throw new ServiceError(`Opportunity Win wajib punya termin pembayaran lengkap. ${issue.message}`, issue.field);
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
      salesOrderNo: input.salesOrderNo,
      salesProcess: input.salesProcess,
      notes: input.notes,
    };
    const after = before
      ? await tx.salesOpportunity.update({ where: { id: before.id }, data })
      : await tx.salesOpportunity.create({ data: { ...data, number: await nextDocumentNumber(tx, "OPP"), createdById: actor.id } });

    // Tanda invoice yang sudah ada (per termin / item tanpa termin) dipindahkan ke baris barunya setelah ditulis ulang.
    const invoiced = before
      ? [
          ...(
            await tx.salesPaymentTerm.findMany({
              where: { opportunityId: before.id, itemId: { not: null }, invoicedAt: { not: null } },
              select: { dueDate: true, amount: true, invoicedAt: true, invoicedById: true, item: { select: { description: true } } },
            })
          ).map((t) => ({
            key: termKey(t.item!.description, isoOrNull(t.dueDate), Number(t.amount)),
            label: `${t.item!.description} (${t.dueDate ? toJakartaIsoDate(t.dueDate) : "tanpa tanggal"})`,
            invoicedAt: t.invoicedAt!,
            invoicedById: t.invoicedById,
          })),
          ...(
            await tx.salesOpportunityItem.findMany({
              where: { opportunityId: before.id, invoicedAt: { not: null } },
              select: { description: true, quantity: true, unitPrice: true, invoicedAt: true, invoicedById: true },
            })
          ).map((i) => ({ key: itemKey(i.description, i.quantity * Number(i.unitPrice)), label: i.description, invoicedAt: i.invoicedAt!, invoicedById: i.invoicedById })),
        ]
      : [];

    // Item & termin ditulis ulang (termin lama tanpa item ikut terhapus — formnya sudah per item).
    if (before) {
      await tx.salesPaymentTerm.deleteMany({ where: { opportunityId: after.id } });
      await tx.salesOpportunityItem.deleteMany({ where: { opportunityId: after.id } });
    }
    const created = new Map<string, { kind: "term" | "item"; id: string }[]>();
    const remember = (key: string, unit: { kind: "term" | "item"; id: string }) => created.set(key, [...(created.get(key) ?? []), unit]);
    for (const [index, item] of input.items.entries()) {
      const total = item.quantity * item.unitPrice;
      const row = await tx.salesOpportunityItem.create({
        data: {
          opportunityId: after.id,
          sortOrder: index,
          description: item.description,
          sku: item.sku,
          category: item.category,
          licenseTerm: item.licenseTerm,
          serviceProvider: item.serviceProvider,
          hardwareType: item.hardwareType,
          vendorId: vendorIds[index],
          quantity: item.quantity,
          unitPrice: BigInt(item.unitPrice),
          unitCost: item.unitCost === null ? null : BigInt(item.unitCost),
          paymentMode: item.paymentMode,
          terms: { create: termRows(after.id, item) },
        },
        select: { id: true, terms: { select: { id: true, dueDate: true, amount: true } } },
      });
      if (!row.terms.length) remember(itemKey(item.description, total), { kind: "item", id: row.id });
      for (const term of row.terms) remember(termKey(item.description, isoOrNull(term.dueDate), Number(term.amount)), { kind: "term", id: term.id });
    }
    for (const unit of invoiced) {
      const target = created.get(unit.key)?.shift();
      if (!target) {
        throw new ServiceError(
          `Tagihan "${unit.label}" sudah di-invoice — nama item, tanggal, dan nominalnya tidak bisa diubah atau dihapus. Batalkan tanda invoice-nya dulu di menu Pending Invoice.`,
          "items",
        );
      }
      const data = { invoicedAt: unit.invoicedAt, invoicedById: unit.invoicedById };
      if (target.kind === "term") await tx.salesPaymentTerm.update({ where: { id: target.id }, data });
      else await tx.salesOpportunityItem.update({ where: { id: target.id }, data });
    }

    if (!before) await recordHistory(tx, actor.id, after, "Opportunity dibuat");
    else if (before.stage !== after.stage) await recordHistory(tx, actor.id, after);

    await logAudit(tx, {
      actorId: actor.id,
      action: before ? "UPDATE" : "CREATE",
      entity: "SalesOpportunity",
      entityId: after.id,
      before,
      after: { ...after, items: input.items.map((item, index) => ({ ...item, vendorId: vendorIds[index] })) },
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

/** Win (termin pembayaran wajib lengkap, 2026-12-10) / Lost — tanggal closing tidak boleh di masa depan — atau buka lagi ke Pending. */
export async function setOpportunityStatus(db: PrismaClient, actor: Actor, opportunityId: string, input: OpportunityStatusInput) {
  return db.$transaction(async (tx) => {
    await lockOpportunity(tx, opportunityId);
    const before = await findEditable(tx, actor, opportunityId);
    if (before.status === input.status) throw new ServiceError(`Opportunity sudah berstatus ${input.status === "WON" ? "Win" : input.status === "LOST" ? "Lost" : "Pending"}`);
    if (input.status !== "PENDING" && input.closedDate > toJakartaIsoDate()) throw new ServiceError("Tanggal closing tidak boleh di masa depan", "closedDate");
    if (await invoicedUnitCount(tx, before.id)) throw new ServiceError(INVOICED_LOCK_MESSAGE);
    if (input.status === "WON") await requireWinPayments(tx, before.id, input.items);

    const data =
      input.status === "PENDING"
        ? { status: input.status, closedDate: null, lostReason: null }
        : { status: input.status, closedDate: fromIsoDate(input.closedDate), lostReason: input.status === "LOST" ? input.lostReason : null };
    const after = await tx.salesOpportunity.update({ where: { id: before.id }, data });
    const note = input.status === "LOST" ? input.lostReason : (input.note ?? (input.status === "PENDING" ? "Dibuka lagi" : null));
    await recordHistory(tx, actor.id, after, note);
    // Lost: pekerjaan engineer yang masih berjalan ikut ditutup (2026-12-11). Dibuka lagi → Sales meminta ulang.
    if (input.status === "LOST") await closeOpenEngineerJobs(tx, actor.id, after.id, { reason: "Opportunity Lost", lostReason: input.lostReason });
    const payments = input.status === "WON" ? input.items : undefined;
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesOpportunity", entityId: after.id, before, after: payments ? { ...after, payments } : after });
    return after;
  });
}

export async function deleteOpportunity(db: PrismaClient, actor: Actor, opportunityId: string) {
  return db.$transaction(async (tx) => {
    await lockOpportunity(tx, opportunityId);
    const before = await findEditable(tx, actor, opportunityId);
    if (await invoicedUnitCount(tx, before.id)) throw new ServiceError(INVOICED_LOCK_MESSAGE);
    await closeOpenEngineerJobs(tx, actor.id, before.id, { reason: "Opportunity dihapus" });
    await tx.salesOpportunity.update({ where: { id: before.id }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesOpportunity", entityId: before.id, before });
  });
}

/** Pilihan form opportunity: customer aktif, contact yang terlihat (dengan customer-nya), dan pemilik (Kepala Divisi/Admin). */
export async function opportunityFormOptions(db: Db, viewer: Actor) {
  const [customers, contacts, seeAll] = await Promise.all([
    db.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
    db.salesContact.findMany({
      where: await visibleContactWhere(db, viewer),
      orderBy: { fullName: "asc" },
      select: { id: true, fullName: true, position: true, customerId: true },
    }),
    seesAllSales(db, viewer),
  ]);
  const owners = seeAll ? (await listSalesOwners(db)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  return {
    // Perusahaan berlabel Customer lebih dulu; label lain ikut tampil (dipilih sebagai customer → otomatis diberi label Customer).
    customers: [...customers]
      .sort((a, b) => Number(b.roles.includes("CUSTOMER")) - Number(a.roles.includes("CUSTOMER")))
      .map((c) => ({ value: c.id, label: companyLabel(c) })),
    contacts: contacts.map((c) => ({ value: c.id, label: c.position ? `${c.fullName} — ${c.position}` : c.fullName, customerId: c.customerId })),
    owners,
    ...(await itemSuggestions(db)),
    /** Saran nama barang dari Database Item (2026-12-10); dipilih → SKU, jenis & vendor ikut terisi. */
    catalog: await catalogSuggestions(db),
  };
}

/**
 * Pilihan isian item: perusahaan master Customer untuk vendor (yang berlabel distributor/vendor/principal lebih dulu, label
 * ikut tampil) dan saran jenis hardware (bawaan + yang pernah dipakai).
 */
export async function itemSuggestions(db: Db) {
  const [companies, hardware, ami] = await Promise.all([
    db.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, roles: true } }),
    db.salesOpportunityItem.findMany({
      where: { hardwareType: { not: null }, opportunity: { deletedAt: null } },
      distinct: ["hardwareType"],
      select: { hardwareType: true },
      take: 200,
    }),
    amiCompany(db, false),
  ]);
  const unique = (values: string[]) => [...new Map(values.map((v) => [v.toLowerCase(), v])).values()].sort((a, b) => a.localeCompare(b, "id"));
  const isSupplier = (roles: CompanyRole[]) => roles.some((role) => (SUPPLIER_ROLES as readonly CompanyRole[]).includes(role));
  return {
    vendors: [...companies]
      .sort((a, b) => Number(isSupplier(b.roles)) - Number(isSupplier(a.roles)))
      .map((c) => ({ value: c.id, label: companyLabel(c) })),
    hardwareTypes: unique([...HARDWARE_TYPE_SUGGESTIONS, ...hardware.map((h) => h.hardwareType!)]),
    /** Vendor otomatis item Services Internal; null = belum ada di master (dibuat saat disimpan). */
    amiVendorId: ami && !ami.deletedAt ? ami.id : null,
  };
}

/**
 * Perusahaan sendiri (PT Artha Mitra Interdata) di master Customer, dicari tanpa membedakan huruf besar/kecil (yang aktif
 * lebih dulu). `create`: belum ada → dibuat berlabel Vendor; sudah dihapus → dipulihkan; belum berlabel pemasok → diberi Vendor.
 */
async function amiCompany(db: Db, create: boolean) {
  const found = await db.customer.findFirst({
    where: { name: { contains: "artha mitra interdata", mode: "insensitive" } },
    orderBy: [{ deletedAt: { sort: "desc", nulls: "first" } }, { createdAt: "asc" }],
    select: { id: true, name: true, roles: true, deletedAt: true },
  });
  if (!create) return found;
  if (!found) return db.customer.create({ data: { name: AMI_COMPANY_NAME, roles: ["VENDOR"] }, select: { id: true, name: true, roles: true, deletedAt: true } });
  const supplier = found.roles.some((role) => (SUPPLIER_ROLES as readonly CompanyRole[]).includes(role));
  if (found.deletedAt || !supplier) {
    return db.customer.update({
      where: { id: found.id },
      data: { deletedAt: null, ...(supplier ? {} : { roles: { push: "VENDOR" } }) },
      select: { id: true, name: true, roles: true, deletedAt: true },
    });
  }
  return found;
}

/** "PT ABC · Distributor, Principal". */
function companyLabel(company: { name: string; roles: CompanyRole[] }): string {
  return company.roles.length ? `${company.name} · ${company.roles.map((role) => COMPANY_ROLE_LABEL[role]).join(", ")}` : company.name;
}

/** Tambahkan label ke perusahaan bila belum ada (dipakai saat dipilih sebagai customer / vendor opportunity). */
async function ensureCompanyRole(tx: Prisma.TransactionClient, company: { id: string; roles: CompanyRole[] }, role: CompanyRole) {
  if (company.roles.includes(role)) return;
  await tx.customer.update({ where: { id: company.id }, data: { roles: { push: role } } });
}

// ---------------------------------------------------------------------
// Pending Invoice per tagihan (2026-12-04, revisi #3)
// ---------------------------------------------------------------------

/**
 * Daftar tagihan opportunity Win yang terlihat: setiap termin item, dan item tanpa termin (seluruh nilainya). Dipakai menu
 * Pending Invoice (belum / sudah di-invoice). Termin lama tanpa item (sebelum 2026-12-02) tidak ikut.
 */
export type InvoiceUnitRow = {
  kind: "term" | "item";
  id: string;
  opportunityId: string;
  number: string;
  title: string;
  salesOrderNo: string | null;
  ownerId: string;
  ownerName: string;
  closedDate: string | null;
  /** Nama tagihan = jenis barang (2026-12-10), mis. "Hardware · Server"; nama barangnya di `itemName`. */
  typeLabel: string;
  /** Kelompok jenis untuk filter: Hardware / Non Hardware / Services. */
  typeGroup: SalesItemGroup;
  itemName: string;
  /** "Termin 1/3", "Bayar penuh", "Seluruh nilai item". */
  termLabel: string;
  note: string | null;
  dueDate: string | null;
  amount: number;
  invoicedAt: string | null;
  invoicedByName: string | null;
};

export async function listInvoiceUnits(db: Db, viewer: Actor): Promise<InvoiceUnitRow[]> {
  const rows = await db.salesOpportunity.findMany({
    where: { ...(await visibleOpportunityWhere(db, viewer)), status: "WON" },
    orderBy: { closedDate: "desc" },
    select: {
      id: true,
      number: true,
      name: true,
      closedDate: true,
      salesOrderNo: true,
      customer: { select: { name: true } },
      ownerId: true,
      owner: personSelect,
      items: {
        orderBy: { sortOrder: "asc" },
        select: {
          id: true,
          description: true,
          category: true,
          licenseTerm: true,
          serviceProvider: true,
          hardwareType: true,
          quantity: true,
          unitPrice: true,
          paymentMode: true,
          invoicedAt: true,
          invoicedBy: personSelect,
          terms: {
            orderBy: { sortOrder: "asc" },
            select: { id: true, dueDate: true, amount: true, note: true, invoicedAt: true, invoicedBy: personSelect },
          },
        },
      },
    },
  });
  return rows.flatMap((opp) => {
    const base = {
      opportunityId: opp.id,
      number: opp.number,
      title: opportunityTitle(opp.customer.name, opp.name),
      salesOrderNo: opp.salesOrderNo,
      ownerId: opp.ownerId,
      ownerName: personName(opp.owner),
      closedDate: isoOrNull(opp.closedDate),
    };
    return opp.items.flatMap((item): InvoiceUnitRow[] => {
      const termCount = item.terms.length;
      const type = { typeLabel: itemCategoryLabel(item), typeGroup: itemGroup(item.category), itemName: item.description };
      if (!termCount) {
        const amount = item.quantity * Number(item.unitPrice);
        if (amount <= 0) return [];
        return [
          {
            ...base,
            kind: "item",
            id: item.id,
            ...type,
            termLabel: billLabel(item.paymentMode, 0, 0),
            note: null,
            dueDate: null,
            amount,
            invoicedAt: isoOrNull(item.invoicedAt),
            invoicedByName: item.invoicedBy ? personName(item.invoicedBy) : null,
          },
        ];
      }
      return item.terms.map((term, index) => ({
        ...base,
        kind: "term",
        id: term.id,
        ...type,
        termLabel: billLabel(item.paymentMode, index, termCount),
        note: term.note,
        dueDate: isoOrNull(term.dueDate),
        amount: Number(term.amount),
        invoicedAt: isoOrNull(term.invoicedAt),
        invoicedByName: term.invoicedBy ? personName(term.invoicedBy) : null,
      }));
    });
  });
}

/**
 * Tandai satu tagihan (termin / item tanpa termin) opportunity Win sudah di-invoice (tanggal ≤ hari ini) atau batalkan
 * tandanya. Yang sudah di-invoice dihitung revenue di tanggal invoice-nya. Tercatat di riwayat opportunity & audit.
 */
export async function setInvoiceUnit(db: PrismaClient, actor: Actor, input: InvoiceUnitInput) {
  return db.$transaction(async (tx) => {
    const find = () =>
      input.kind === "term"
        ? tx.salesPaymentTerm.findUnique({
            where: { id: input.id },
            select: { opportunityId: true, itemId: true, dueDate: true, amount: true, invoicedAt: true, item: { select: { description: true } } },
          })
        : tx.salesOpportunityItem.findUnique({
            where: { id: input.id },
            select: { opportunityId: true, description: true, invoicedAt: true, _count: { select: { terms: true } } },
          });
    const first = await find();
    if (!first) throw new ServiceError("Tagihan tidak ditemukan. Muat ulang halaman.");
    await lockOpportunity(tx, first.opportunityId);
    const unit = await find(); // dibaca ulang setelah dikunci (bisa saja baru ditulis ulang oleh Ubah opportunity)
    if (!unit) throw new ServiceError("Tagihan tidak ditemukan. Muat ulang halaman.");
    const opportunity = await findEditable(tx, actor, unit.opportunityId);
    if (opportunity.status !== "WON") throw new ServiceError("Hanya tagihan opportunity Win yang bisa ditandai sudah di-invoice");
    if ("itemId" in unit && !unit.itemId) throw new ServiceError("Termin lama tanpa item tidak bisa di-invoice. Ubah opportunity untuk mengatur termin per item.");
    if ("_count" in unit && unit._count.terms > 0) throw new ServiceError("Item ini punya termin — tandai invoice per termin.");
    if (input.invoiced && input.invoiceDate > toJakartaIsoDate()) throw new ServiceError("Tanggal invoice tidak boleh di masa depan", "invoiceDate");
    if (input.invoiced === Boolean(unit.invoicedAt)) throw new ServiceError(input.invoiced ? "Tagihan ini sudah ditandai di-invoice" : "Tagihan ini belum di-invoice");

    const data = input.invoiced ? { invoicedAt: fromIsoDate(input.invoiceDate), invoicedById: actor.id } : { invoicedAt: null, invoicedById: null };
    const after =
      input.kind === "term" ? await tx.salesPaymentTerm.update({ where: { id: input.id }, data }) : await tx.salesOpportunityItem.update({ where: { id: input.id }, data });
    const label =
      "item" in unit
        ? `${unit.item?.description ?? "Termin"} ${unit.dueDate ? toJakartaIsoDate(unit.dueDate) : "tanpa tanggal"} (Rp ${Number(unit.amount).toLocaleString("id-ID")})`
        : unit.description;
    await recordHistory(tx, actor.id, opportunity, input.invoiced ? `Tagihan di-invoice ${input.invoiceDate}: ${label}` : `Tanda invoice dibatalkan: ${label}`);
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: input.kind === "term" ? "SalesPaymentTerm" : "SalesOpportunityItem",
      entityId: input.id,
      before: unit,
      after,
    });
    return after;
  });
}

export type OpportunityFormOptions = Awaited<ReturnType<typeof opportunityFormOptions>>;
