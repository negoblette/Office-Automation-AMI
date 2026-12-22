import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deleteCatalogItem, listCatalogItems, saveCatalogItem } from "@/lib/services/sales-catalog";
import { opportunityFormOptions } from "@/lib/services/sales-opportunity";
import { salesCatalogItemSchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
const input = (values: Record<string, unknown> = {}) =>
  salesCatalogItemSchema.parse({ name: "Microsoft 365 E3", sku: "M365-E3", category: "LICENSE", licenseTerm: "YEARLY", serviceProvider: "", hardwareType: "", vendorId: "", ...values });

beforeEach(async () => {
  u = await resetAndSeed();
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Database Item Portal Sales (2026-12-10)", () => {
  it("semua sales melihat & mengisi, dengan nama pembuatnya; ubah / hapus hanya pembuat, Kepala Divisi, Admin (2026-12-21)", async () => {
    const [ika, darwin, sinta] = [await actor("ika"), await actor("darwin"), await actor("sinta")];
    const byIka = await saveCatalogItem(testDb, ika, null, input({ brand: "Microsoft" }));
    const bySinta = await saveCatalogItem(testDb, sinta, null, input({ name: "Kabel UTP", sku: "", category: "HARDWARE" }));

    const rows = await listCatalogItems(testDb, sinta);
    expect(rows.map((row) => [row.name, row.brand, row.createdByName, row.canManage])).toEqual([
      ["Kabel UTP", null, "Sinta Lestari", true],
      ["Microsoft 365 E3", "Microsoft", rows[1].createdByName, false],
    ]);
    expect(rows[1].createdByName).toBeTruthy();
    await expect(saveCatalogItem(testDb, sinta, byIka.id, input({ name: "Lain" }))).rejects.toThrow("Hanya pembuat item");
    await expect(deleteCatalogItem(testDb, sinta, byIka.id)).rejects.toThrow("Hanya pembuat item");
    expect((await listCatalogItems(testDb, darwin)).every((row) => row.canManage)).toBe(true);
    await saveCatalogItem(testDb, darwin, bySinta.id, input({ name: "Kabel UTP Cat6", sku: "", category: "HARDWARE" }));
    // Pembuat tidak berubah saat diubah orang lain.
    expect((await testDb.salesCatalogItem.findUniqueOrThrow({ where: { id: bySinta.id } })).createdById).toBe(sinta.id);
    await deleteCatalogItem(testDb, sinta, bySinta.id);
  });

  it("Services Internal → vendor selalu PT Artha Mitra Interdata (2026-12-21)", async () => {
    const vendor = await testDb.customer.create({ data: { name: "PT Distribusi", roles: ["DISTRIBUTOR"] } });
    const saved = await saveCatalogItem(testDb, await actor("sinta"), null, input({ name: "Instalasi", sku: "", category: "SERVICE", serviceProvider: "LOCAL_AMI", vendorId: vendor.id }));
    expect((await testDb.customer.findUniqueOrThrow({ where: { id: saved.vendorId! } })).name).toBe("PT Artha Mitra Interdata");
  });

  it("tambah, ubah, hapus (soft delete) tercatat di audit; nama + SKU ganda ditolak; vendor dari master", async () => {
    const ika = await actor("ika");
    const vendor = await testDb.customer.create({ data: { name: "PT Distribusi", roles: ["DISTRIBUTOR"] } });
    const saved = await saveCatalogItem(testDb, ika, null, input({ vendorId: vendor.id, hardwareType: "Server" }));
    expect(saved).toMatchObject({ licenseTerm: "YEARLY", hardwareType: null, vendorId: vendor.id });

    await expect(saveCatalogItem(testDb, ika, null, input({ name: "microsoft 365 e3", sku: "m365-e3" }))).rejects.toThrow("sudah ada di Database Item");
    await expect(saveCatalogItem(testDb, ika, null, input({ sku: "" }))).resolves.toBeTruthy(); // SKU berbeda = item lain
    await expect(saveCatalogItem(testDb, ika, null, input({ name: "X1", vendorId: "tidak-ada" }))).rejects.toThrow("Vendor tidak ditemukan");
    expect(salesCatalogItemSchema.safeParse({ name: "Instalasi", category: "SERVICE" }).success).toBe(false);

    // Vendor dihapus dari master: item tetap bisa diubah tanpa mengganti vendornya.
    await testDb.customer.update({ where: { id: vendor.id }, data: { deletedAt: new Date() } });
    await saveCatalogItem(testDb, ika, saved.id, input({ name: "Microsoft 365 E5", vendorId: vendor.id }));
    await deleteCatalogItem(testDb, ika, saved.id);
    expect((await listCatalogItems(testDb, ika)).map((item) => [item.name, item.sku])).toEqual([["Microsoft 365 E3", null]]);
    expect((await testDb.salesCatalogItem.findUniqueOrThrow({ where: { id: saved.id } })).deletedAt).not.toBeNull();
    const audits = await testDb.auditLog.findMany({ where: { entity: "SalesCatalogItem", entityId: saved.id }, orderBy: { createdAt: "asc" } });
    expect(audits.map((audit) => audit.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it("menjadi saran item di form opportunity untuk semua sales; vendor yang sudah dihapus tidak ikut", async () => {
    const ika = await actor("ika");
    const vendor = await testDb.customer.create({ data: { name: "PT Distribusi" } });
    await saveCatalogItem(testDb, ika, null, input({ brand: "Microsoft", vendorId: vendor.id }));
    const sinta = await actor("sinta");
    expect((await opportunityFormOptions(testDb, sinta)).catalog).toEqual([
      { label: "Microsoft 365 E3 · M365-E3", name: "Microsoft 365 E3", brand: "Microsoft", sku: "M365-E3", category: "LICENSE", licenseTerm: "YEARLY", serviceProvider: null, hardwareType: null, vendorId: vendor.id },
    ]);
    await testDb.customer.update({ where: { id: vendor.id }, data: { deletedAt: new Date() } });
    expect((await opportunityFormOptions(testDb, sinta)).catalog[0].vendorId).toBeNull();
  });
});
