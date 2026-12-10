// Database Item Portal Sales (2026-12-10): master barang / jasa (nama, SKU, jenis, vendor) yang hanya dilihat & diisi Admin.
// Di form opportunity isinya menjadi saran nama barang — dipilih → SKU, jenis & vendor ikut terisi; nama bebas tetap boleh, dan
// opportunity menyimpan salinannya sendiri (mengubah Database Item tidak mengubah opportunity). Hapus = soft delete.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { SalesCatalogItemInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";

type Db = Prisma.TransactionClient | PrismaClient;

const catalogSelect = {
  id: true,
  name: true,
  sku: true,
  category: true,
  licenseTerm: true,
  serviceProvider: true,
  hardwareType: true,
  updatedAt: true,
  vendor: { select: { id: true, name: true, deletedAt: true } },
} satisfies Prisma.SalesCatalogItemSelect;

export type CatalogItemRow = Prisma.SalesCatalogItemGetPayload<{ select: typeof catalogSelect }>;

function assertAdmin(actor: Actor) {
  if (actor.role !== "ADMIN") throw new ServiceError("Hanya Admin yang bisa membuka Database Item");
}

export async function listCatalogItems(db: Db, viewer: Actor): Promise<CatalogItemRow[]> {
  assertAdmin(viewer);
  return db.salesCatalogItem.findMany({ where: { deletedAt: null }, select: catalogSelect, orderBy: [{ name: "asc" }, { sku: "asc" }] });
}

export async function saveCatalogItem(db: PrismaClient, actor: Actor, itemId: string | null, input: SalesCatalogItemInput) {
  assertAdmin(actor);
  return db.$transaction(async (tx) => {
    const before = itemId ? await tx.salesCatalogItem.findFirst({ where: { id: itemId, deletedAt: null } }) : null;
    if (itemId && !before) throw new ServiceError("Item tidak ditemukan");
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
    // Vendor yang sudah dihapus dari master hanya boleh bila tidak diganti.
    if (input.vendorId && input.vendorId !== before?.vendorId) {
      const vendor = await tx.customer.findUnique({ where: { id: input.vendorId, deletedAt: null } });
      if (!vendor) throw new ServiceError("Vendor tidak ditemukan", "vendorId");
    }
    const after = before ? await tx.salesCatalogItem.update({ where: { id: before.id }, data: input }) : await tx.salesCatalogItem.create({ data: input });
    await logAudit(tx, { actorId: actor.id, action: before ? "UPDATE" : "CREATE", entity: "SalesCatalogItem", entityId: after.id, before, after });
    return after;
  });
}

export async function deleteCatalogItem(db: PrismaClient, actor: Actor, itemId: string) {
  assertAdmin(actor);
  return db.$transaction(async (tx) => {
    const before = await tx.salesCatalogItem.findFirst({ where: { id: itemId, deletedAt: null } });
    if (!before) throw new ServiceError("Item tidak ditemukan");
    await tx.salesCatalogItem.update({ where: { id: before.id }, data: { deletedAt: new Date() } });
    await logAudit(tx, { actorId: actor.id, action: "DELETE", entity: "SalesCatalogItem", entityId: before.id, before });
  });
}

/** Saran item untuk form opportunity (semua akun Portal Sales). Label "Nama · SKU"; vendor yang sudah dihapus tidak ikut. */
export async function catalogSuggestions(db: Db) {
  const items = await db.salesCatalogItem.findMany({ where: { deletedAt: null }, select: catalogSelect, orderBy: [{ name: "asc" }, { sku: "asc" }] });
  return items.map((item) => ({
    label: item.sku ? `${item.name} · ${item.sku}` : item.name,
    name: item.name,
    sku: item.sku,
    category: item.category,
    licenseTerm: item.licenseTerm,
    serviceProvider: item.serviceProvider,
    hardwareType: item.hardwareType,
    vendorId: item.vendor && !item.vendor.deletedAt ? item.vendor.id : null,
  }));
}
