// Database Item Portal Sales (2026-12-10): master barang / jasa (nama, brand, SKU, jenis, vendor), tanpa harga.
// - Sejak 2026-12-21 dilihat & diisi SEMUA akun Portal Sales, dengan nama pembuatnya. Ubah / hapus: pembuatnya sendiri, Kepala Divisi
//   Sales, dan Admin (`seesAllSales`). Hapus = soft delete.
// - Di form opportunity isinya menjadi saran nama barang — dipilih → brand, SKU, jenis & vendor ikut terisi; nama bebas tetap boleh.
// - Barang yang diketik di opportunity otomatis masuk ke sini & ditautkan saat opportunity disimpan (`linkCatalogItems`). Opportunity
//   tetap menyimpan salinannya sendiri: mengubah Database Item tidak mengubah opportunity, kecuali brand yang masih kosong di
//   opportunity dibaca dari sini.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SalesCatalogItemInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { seesAllSales } from "./portal";
import { amiVendorId, isInternalService } from "./sales-company";

type Db = Prisma.TransactionClient | PrismaClient;

const catalogSelect = {
  id: true,
  name: true,
  brand: true,
  sku: true,
  category: true,
  licenseTerm: true,
  serviceProvider: true,
  hardwareType: true,
  updatedAt: true,
  vendor: { select: { id: true, name: true, deletedAt: true } },
  createdById: true,
  createdBy: { select: { email: true, employee: { select: { fullName: true } } } },
} satisfies Prisma.SalesCatalogItemSelect;

const orderBy = [{ name: "asc" }, { sku: "asc" }] satisfies Prisma.SalesCatalogItemOrderByWithRelationInput[];

/** Barang yang sama = nama DAN SKU sama, tanpa membedakan huruf besar/kecil (SKU berbeda = varian lain). */
const catalogKey = (name: string, sku: string | null) => `${name.trim().toLowerCase()}|${(sku ?? "").trim().toLowerCase()}`;

/** Semua item, untuk semua akun Portal Sales. `canManage` = boleh mengubah & menghapus item itu. */
export async function listCatalogItems(db: Db, viewer: Actor) {
  const [rows, manageAll] = await Promise.all([
    db.salesCatalogItem.findMany({ where: { deletedAt: null }, select: catalogSelect, orderBy }),
    seesAllSales(db, viewer),
  ]);
  return rows.map(({ createdBy, createdById, ...row }) => ({
    ...row,
    createdByName: createdBy ? (createdBy.employee?.fullName ?? createdBy.email) : null,
    canManage: manageAll || createdById === viewer.id,
  }));
}

export type CatalogItemRow = Awaited<ReturnType<typeof listCatalogItems>>[number];

async function findManageable(tx: Prisma.TransactionClient, actor: Actor, itemId: string) {
  const item = await tx.salesCatalogItem.findFirst({ where: { id: itemId, deletedAt: null } });
  if (!item) throw new ServiceError("Item tidak ditemukan");
  if (item.createdById !== actor.id && !(await seesAllSales(tx, actor))) {
    throw new ServiceError("Hanya pembuat item, Kepala Divisi Sales, dan Admin yang bisa mengubah atau menghapus item ini");
  }
  return item;
}

/** Satu penulis Database Item pada satu waktu, supaya barang yang sama tidak masuk dua kali. Lepas saat transaksi selesai. */
const lockCatalog = (tx: Prisma.TransactionClient) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('SalesCatalogItem'))`;

export async function saveCatalogItem(db: PrismaClient, actor: Actor, itemId: string | null, input: SalesCatalogItemInput) {
  return db.$transaction(async (tx) => {
    await lockCatalog(tx);
    const before = itemId ? await findManageable(tx, actor, itemId) : null;
    // Item ganda = nama DAN SKU sama (nama sama dengan SKU berbeda boleh, mis. varian barang).
    const duplicate = await tx.salesCatalogItem.findFirst({
      where: {
        deletedAt: null,
        id: itemId ? { not: itemId } : undefined,
        name: { equals: input.name, mode: "insensitive" },
        sku: input.sku === null ? null : { equals: input.sku, mode: "insensitive" },
      },
    });
    if (duplicate) throw new ServiceError(`"${duplicate.name}"${duplicate.sku ? ` dengan SKU ${duplicate.sku}` : ""} sudah ada di Database Item`, "name");
    // Services Internal → selalu perusahaan sendiri. Vendor yang sudah dihapus dari master hanya boleh bila tidak diganti.
    const vendorId = isInternalService(input) ? await amiVendorId(tx) : input.vendorId;
    if (vendorId && vendorId !== before?.vendorId) {
      const vendor = await tx.customer.findUnique({ where: { id: vendorId, deletedAt: null } });
      if (!vendor) throw new ServiceError("Vendor tidak ditemukan", "vendorId");
    }
    const data = { ...input, vendorId };
    const after = before
      ? await tx.salesCatalogItem.update({ where: { id: before.id }, data })
      : await tx.salesCatalogItem.create({ data: { ...data, createdById: actor.id } });
    await logAudit(tx, { actorId: actor.id, action: before ? "UPDATE" : "CREATE", entity: "SalesCatalogItem", entityId: after.id, before, after });
    return after;
  });
}

export async function deleteCatalogItem(db: PrismaClient, actor: Actor, itemId: string) {
  return db.$transaction(async (tx) => {
    const before = await findManageable(tx, actor, itemId);
    await tx.salesCatalogItem.update({ where: { id: before.id }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesCatalogItem", entityId: before.id, before });
  });
}

type LinkableItem = Omit<SalesCatalogItemInput, "name"> & { description: string };

/**
 * Tautan Database Item untuk setiap item opportunity yang disimpan (2026-12-21), urut seperti `items`: barang yang sudah ada
 * dipakai, yang belum ada dibuat atas nama `actor`. `previous` = item opportunity itu sebelum disimpan — tautannya dipertahankan,
 * jadi barang yang sudah dihapus dari Database Item tidak muncul lagi hanya karena opportunity lamanya disimpan ulang.
 */
export async function linkCatalogItems(
  tx: Prisma.TransactionClient,
  actor: Actor,
  items: readonly LinkableItem[],
  previous: readonly { description: string; sku: string | null; catalogItemId: string | null }[],
): Promise<string[]> {
  const ids = new Map<string, string>();
  for (const item of previous) if (item.catalogItemId) ids.set(catalogKey(item.description, item.sku), item.catalogItemId);
  const missing = items.filter((item) => !ids.has(catalogKey(item.description, item.sku)));
  if (missing.length) {
    await lockCatalog(tx);
    const existing = await tx.salesCatalogItem.findMany({
      where: { deletedAt: null, OR: missing.map((item) => ({ name: { equals: item.description, mode: "insensitive" as const } })) },
      select: { id: true, name: true, sku: true },
    });
    for (const item of existing) {
      const key = catalogKey(item.name, item.sku);
      if (!ids.has(key)) ids.set(key, item.id);
    }
  }
  const linked: string[] = [];
  for (const item of items) {
    const key = catalogKey(item.description, item.sku);
    let id = ids.get(key);
    if (!id) {
      const after = await tx.salesCatalogItem.create({
        data: {
          name: item.description,
          brand: item.brand,
          sku: item.sku,
          category: item.category,
          licenseTerm: item.licenseTerm,
          serviceProvider: item.serviceProvider,
          hardwareType: item.hardwareType,
          vendorId: item.vendorId,
          createdById: actor.id,
        },
      });
      await logAudit(tx, { actorId: actor.id, action: "CREATE", entity: "SalesCatalogItem", entityId: after.id, after });
      id = after.id;
      ids.set(key, id);
    }
    linked.push(id);
  }
  return linked;
}

/** Saran item untuk form opportunity (semua akun Portal Sales). Label "Nama · SKU"; vendor yang sudah dihapus tidak ikut. */
export async function catalogSuggestions(db: Db) {
  const items = await db.salesCatalogItem.findMany({ where: { deletedAt: null }, select: catalogSelect, orderBy });
  return items.map((item) => ({
    label: item.sku ? `${item.name} · ${item.sku}` : item.name,
    name: item.name,
    brand: item.brand,
    sku: item.sku,
    category: item.category,
    licenseTerm: item.licenseTerm,
    serviceProvider: item.serviceProvider,
    hardwareType: item.hardwareType,
    vendorId: item.vendor && !item.vendor.deletedAt ? item.vendor.id : null,
  }));
}
