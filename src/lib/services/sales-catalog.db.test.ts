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
  it("hanya Admin yang melihat & mengisi; Kepala Divisi dan staf Sales ditolak", async () => {
    const saved = await saveCatalogItem(testDb, await actor("ika"), null, input());
    for (const key of ["darwin", "sinta"]) {
      const sales = await actor(key);
      await expect(listCatalogItems(testDb, sales)).rejects.toThrow("Hanya Admin");
      await expect(saveCatalogItem(testDb, sales, null, input({ name: "Lain" }))).rejects.toThrow("Hanya Admin");
      await expect(deleteCatalogItem(testDb, sales, saved.id)).rejects.toThrow("Hanya Admin");
    }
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
    await saveCatalogItem(testDb, ika, null, input({ vendorId: vendor.id }));
    const sinta = await actor("sinta");
    expect((await opportunityFormOptions(testDb, sinta)).catalog).toEqual([
      { label: "Microsoft 365 E3 · M365-E3", name: "Microsoft 365 E3", sku: "M365-E3", category: "LICENSE", licenseTerm: "YEARLY", serviceProvider: null, hardwareType: null, vendorId: vendor.id },
    ]);
    await testDb.customer.update({ where: { id: vendor.id }, data: { deletedAt: new Date() } });
    expect((await opportunityFormOptions(testDb, sinta)).catalog[0].vendorId).toBeNull();
  });
});
