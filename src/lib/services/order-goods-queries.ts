// Query halaman Inventaris → Barang Pesanan (2026-12-11), untuk Operational & Admin. Tanpa harga, COGS & termin.
import type { SelectOption } from "@/components/form/select-field";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { daysUntilDue } from "@/lib/demo-loan";
import { clockDateOf, GOODS_STAGE, goodsStage, isOpenJob, isWorkableJob, OPEN_JOB_STATUSES } from "@/lib/engineer";
import { toJakartaIsoDate } from "@/lib/format";
import { matchOrderItems, PHYSICAL_ITEM_CATEGORIES } from "@/lib/order-goods";
import { itemCategoryLabel, opportunityTitle, SUPPLIER_ROLES } from "@/lib/sales";
import { orderReceiptsSelect, toGoods, toReceipt } from "./engineer-job";
import { getGoodsReceiptFormOptions, type GoodsReceiptFormOptions } from "./goods-receipt-queries";
import { orderGoodsHistory } from "./order-goods-history";

const personSelect = { select: { email: true, employee: { select: { id: true, fullName: true } } } } as const;
const personName = (user: { email: string; employee: { fullName: string } | null }) => user.employee?.fullName ?? user.email;
const isoOrNull = (date: Date | null | undefined) => (date ? toJakartaIsoDate(date) : null);

const physicalItems = {
  where: { category: { in: [...PHYSICAL_ITEM_CATEGORIES] } },
  orderBy: { sortOrder: "asc" },
  select: { id: true, description: true, sku: true, quantity: true, category: true, hardwareType: true, vendor: { select: { name: true } } },
} satisfies Prisma.SalesOpportunity$itemsArgs;

const receivedItems = {
  where: { deletedAt: null },
  orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }],
  select: { id: true, complete: true, receivedDate: true, items: { orderBy: { sortOrder: "asc" }, select: { deviceName: true, quantity: true } } },
} satisfies Prisma.SalesOpportunity$orderReceiptsArgs;

const orderSelect = {
  id: true,
  name: true,
  customer: { select: { name: true } },
  owner: personSelect,
  items: physicalItems,
  orderReceipts: receivedItems,
} satisfies Prisma.SalesOpportunitySelect;

/** Pekerjaan Implementation yang belum ditutup. */
const openImplementation = { type: "IMPLEMENTATION", status: { in: [...OPEN_JOB_STATUSES] }, opportunity: { deletedAt: null } } satisfies Prisma.EngineerJobWhereInput;
const arrivalPending = { steps: { some: { code: "ARRIVAL", status: "PENDING" } } } satisfies Prisma.EngineerJobWhereInput;

const itemText = (items: { name: string; quantity: number }[]) => items.map((item) => `${item.name} ×${item.quantity.toLocaleString("id-ID")}`);

/** Pekerjaan yang masih berjalan: yang menunggu barang, dan yang barangnya sudah ada (menunggu jadwal, siap dikirim, terkirim). */
export async function listOpenOrders(db: PrismaClient) {
  const rows = await db.engineerJob.findMany({
    where: openImplementation,
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      status: true,
      dueDate: true,
      assignees: { orderBy: { assignedAt: "asc" }, select: { user: personSelect } },
      steps: { select: { code: true, status: true, date: true, plannedDate: true } },
      opportunity: { select: orderSelect },
    },
  });
  return rows.map(({ opportunity, ...job }) => {
    const step = (code: string) => job.steps.find((item) => item.code === code);
    const delivery = step("DELIVERY");
    const stage = goodsStage(job.steps, opportunity.orderReceipts.length);
    return {
      jobId: job.id,
      opportunityId: opportunity.id,
      title: opportunityTitle(opportunity.customer.name, opportunity.name),
      salesName: personName(opportunity.owner),
      engineers: job.assignees.map(({ user }) => personName(user)),
      assigned: job.status !== "REQUESTED",
      stage,
      badge: GOODS_STAGE[stage],
      ordered: itemText(opportunity.items.map((item) => ({ name: item.description, quantity: item.quantity }))),
      received: itemText(opportunity.orderReceipts.flatMap((receipt) => receipt.items.map((item) => ({ name: item.deviceName, quantity: item.quantity })))),
      arrivalPending: step("ARRIVAL")?.status === "PENDING",
      arrivedDate: isoOrNull(step("ARRIVAL")?.date),
      stagingPending: step("STAGING")?.status === "PENDING",
      deliveryStatus: delivery?.status ?? "SKIPPED",
      deliveryPlan: isoOrNull(delivery?.plannedDate),
      sentDate: isoOrNull(delivery?.date),
      installPlan: isoOrNull(step("INSTALLATION")?.plannedDate),
      installed: step("INSTALLATION")?.status === "DONE",
      dueDate: isoOrNull(job.dueDate),
    };
  });
}

export type OpenOrder = Awaited<ReturnType<typeof listOpenOrders>>[number];

/**
 * Detail satu pesanan (`id` = opportunity): barang dipesan & datang, tiap penerimaan, dan riwayatnya. Hanya opportunity yang sudah
 * jadi pesanan (Win, atau pernah ada barang / Implementation-nya); selain itu `null`.
 */
export async function getOrderDetail(db: PrismaClient, opportunityId: string) {
  const row = await db.salesOpportunity.findFirst({
    where: {
      id: opportunityId,
      deletedAt: null,
      OR: [{ status: "WON" }, { orderReceipts: { some: { deletedAt: null } } }, { engineerJobs: { some: { type: "IMPLEMENTATION" } } }],
    },
    select: {
      ...orderSelect,
      status: true,
      orderReceipts: orderReceiptsSelect,
      engineerJobs: {
        where: { type: "IMPLEMENTATION" },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          status: true,
          dueDate: true,
          submittedAt: true,
          assignees: { orderBy: { assignedAt: "asc" }, select: { user: personSelect } },
          steps: { select: { id: true, code: true, status: true, date: true, plannedDate: true } },
        },
      },
    },
  });
  if (!row) return null;
  const job = row.engineerJobs.find((item) => item.status !== "CANCELLED");
  const goods = job && toGoods(job.steps.map((step) => ({ ...step, date: isoOrNull(step.date), plannedDate: isoOrNull(step.plannedDate) })), row.orderReceipts);
  const complete = row.orderReceipts.some((receipt) => receipt.complete);
  const dueDate = isoOrNull(job?.dueDate);
  return {
    opportunityId: row.id,
    title: opportunityTitle(row.customer.name, row.name),
    salesName: personName(row.owner),
    items: row.items.map((item) => ({ id: item.id, description: item.description, sku: item.sku, quantity: item.quantity, categoryLabel: itemCategoryLabel(item) })),
    receipts: row.orderReceipts.map(toReceipt),
    complete,
    /** Masih bisa menerima barang. */
    receivable: row.status === "WON" && !complete && (row.items.length > 0 || Boolean(job && isOpenJob(job.status) && goods?.arrival.status === "PENDING")),
    /** Pekerjaan Implementation-nya; `null` = customer hanya membeli barang. */
    job:
      job && goods
        ? {
            id: job.id,
            engineers: job.assignees.map(({ user }) => personName(user)),
            goods,
            dueDate,
            // Selama pekerjaannya diperiksa, timer berhenti di tanggal diajukan.
            dueLeft: dueDate && isOpenJob(job.status) ? daysUntilDue(dueDate, clockDateOf(job.status, isoOrNull(job.submittedAt), toJakartaIsoDate())) : null,
            canSend: isWorkableJob(job.status) && goods.arrival.status !== "PENDING" && goods.delivery.status === "PENDING" && goods.delivery.plannedDate !== null,
            canCancelSent: isWorkableJob(job.status) && goods.delivery.status === "DONE" && goods.installation.status !== "DONE",
          }
        : null,
    history: await orderGoodsHistory(db, { receiptIds: row.orderReceipts.map((receipt) => receipt.id), jobs: row.engineerJobs }),
  };
}

/** Semua penerimaan barang pesanan, terbaru dulu. */
export async function listOrderReceipts(db: PrismaClient) {
  const rows = await db.orderReceipt.findMany({
    where: { deletedAt: null },
    orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }],
    include: {
      preparedBy: personSelect,
      items: { orderBy: { sortOrder: "asc" } },
      opportunity: { select: { id: true, name: true, customer: { select: { name: true } } } },
    },
  });
  const completeOrders = new Set(rows.filter((row) => row.complete).map((row) => row.opportunityId));
  const seen = new Set<string>();
  return rows.map((row) => {
    // Tanda lengkap / belum lengkap hanya diubah dari penerimaan terakhir pesanannya.
    const latest = !seen.has(row.opportunityId);
    seen.add(row.opportunityId);
    return {
      id: row.id,
      hafNumber: row.hafNumber,
      ownerName: row.ownerName,
      contactName: row.contactName,
      receivedDate: toJakartaIsoDate(row.receivedDate),
      preparedByName: personName(row.preparedBy),
      opportunityId: row.opportunityId,
      title: opportunityTitle(row.opportunity.customer.name, row.opportunity.name),
      items: row.items.map((item) => ({ id: item.id, name: item.deviceName, quantity: item.quantity, condition: item.condition, note: item.note })),
      orderComplete: completeOrders.has(row.opportunityId),
      latest,
    };
  });
}

export type OrderReceiptRow = Awaited<ReturnType<typeof listOrderReceipts>>[number];

/**
 * Pesanan yang bisa diterima barangnya: opportunity Win yang belum ditandai lengkap dan punya barang fisik, atau yang
 * Implementation-nya sedang menunggu barang. Yang ditunggu engineer ditaruh di atas.
 */
export async function listReceivableOrders(db: PrismaClient): Promise<SelectOption[]> {
  const rows = await db.salesOpportunity.findMany({
    where: {
      deletedAt: null,
      status: "WON",
      orderReceipts: { none: { deletedAt: null, complete: true } },
      OR: [{ items: { some: physicalItems.where } }, { engineerJobs: { some: { ...openImplementation, ...arrivalPending } } }],
    },
    orderBy: { closedDate: "desc" },
    select: { id: true, name: true, customer: { select: { name: true } }, engineerJobs: { where: { ...openImplementation, ...arrivalPending }, select: { id: true } } },
  });
  return rows
    .sort((a, b) => Number(b.engineerJobs.length > 0) - Number(a.engineerJobs.length > 0))
    .map((row) => ({ value: row.id, label: opportunityTitle(row.customer.name, row.name) }));
}

/** Isian awal form Terima Barang: barang yang belum datang (dipesan − sudah diterima, dicocokkan dengan namanya), asal & PIC. */
export async function getOrderReceiptDefaults(db: PrismaClient, opportunityId: string) {
  const order = await db.salesOpportunity.findFirst({
    where: { id: opportunityId, deletedAt: null, status: "WON" },
    select: {
      ...orderSelect,
      engineerJobs: { where: openImplementation, select: { assignees: { orderBy: { assignedAt: "asc" }, select: { user: personSelect } } } },
    },
  });
  if (!order) return null;
  const { rows } = matchOrderItems(order.items, order.orderReceipts.flatMap((receipt) => receipt.items));
  const remaining = rows.filter((item) => item.quantity > item.received).map((item) => ({ deviceName: item.description, quantity: item.quantity - item.received }));
  const vendors = [...new Set(order.items.flatMap((item) => (item.vendor ? [item.vendor.name] : [])))];
  return {
    title: opportunityTitle(order.customer.name, order.name),
    ordered: itemText(order.items.map((item) => ({ name: item.description, quantity: item.quantity }))),
    received: itemText(order.orderReceipts.flatMap((receipt) => receipt.items.map((item) => ({ name: item.deviceName, quantity: item.quantity })))),
    remaining,
    ownerName: vendors.length === 1 ? vendors[0] : "",
    // PIC bawaan: engineer yang ditunjuk, atau sales-nya bila tanpa Implementation.
    picId: order.engineerJobs.flatMap((job) => job.assignees)[0]?.user.employee?.id ?? order.owner.employee?.id ?? "",
  };
}

/** Pilihan form: PIC, penerima, dan saran nama principal / distributor (yang pernah dipakai + master perusahaan). */
export async function getOrderReceiptFormOptions(db: PrismaClient): Promise<GoodsReceiptFormOptions> {
  const [options, suppliers, used] = await Promise.all([
    getGoodsReceiptFormOptions(db),
    db.customer.findMany({ where: { deletedAt: null, roles: { hasSome: [...SUPPLIER_ROLES] } }, select: { name: true } }),
    db.orderReceipt.findMany({ where: { deletedAt: null }, distinct: ["ownerName"], select: { ownerName: true } }),
  ]);
  const owners = new Set([...options.owners, ...suppliers.map((row) => row.name), ...used.map((row) => row.ownerName)]);
  return { ...options, owners: [...owners].sort((a, b) => a.localeCompare(b, "id")) };
}

/** Satu penerimaan untuk dicetak sebagai HAF. */
export async function getOrderReceipt(db: PrismaClient, id: string) {
  const row = await db.orderReceipt.findFirst({
    where: { id, deletedAt: null },
    include: {
      pic: { select: { fullName: true } },
      receiver: { select: { fullName: true } },
      preparedBy: personSelect,
      items: { orderBy: { sortOrder: "asc" } },
      opportunity: { select: { customer: { select: { name: true } } } },
    },
  });
  if (!row) return null;
  const { pic, receiver, preparedBy, opportunity, receivedDate, ...receipt } = row;
  return {
    ...receipt,
    receivedDate: toJakartaIsoDate(receivedDate),
    picName: pic.fullName,
    receiverName: receiver.fullName,
    preparedByName: personName(preparedBy),
    customerName: opportunity.customer.name,
  };
}

/** Antrian lonceng Operational: pekerjaan yang menunggu barang, dan yang sudah dijadwalkan kirim oleh engineer. */
export async function orderQueues(db: PrismaClient) {
  const [waiting, scheduled] = await Promise.all([
    db.engineerJob.findMany({ where: { ...openImplementation, ...arrivalPending }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    db.engineerJobStep.findMany({
      where: {
        code: "DELIVERY",
        status: "PENDING",
        plannedDate: { not: null },
        job: { ...openImplementation, steps: { none: { code: "ARRIVAL", status: "PENDING" } } },
      },
      orderBy: { plannedDate: "asc" },
      select: { jobId: true, plannedDate: true },
    }),
  ]);
  return { waiting: waiting.map((job) => job.id), scheduled: scheduled.map((step) => ({ jobId: step.jobId, date: toJakartaIsoDate(step.plannedDate!) })) };
}
