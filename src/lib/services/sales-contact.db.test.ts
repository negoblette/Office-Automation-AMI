import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { ServiceError } from "@/lib/services/errors";
import { listSalesOwners, seesAllSales } from "@/lib/services/portal";
import { deleteContact, getContact, listContacts, saveContact } from "@/lib/services/sales-contact";
import { salesContactSchema } from "@/lib/validators/sales";
import { createTestEmployee, testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
const input = (values: Record<string, unknown>) => salesContactSchema.parse({ customerId, fullName: "Budi Santoso", ...values });

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Contact Portal Sales (Tahap 2, 2026-12-01)", () => {
  it("Kepala Divisi Sales & Admin melihat semua; staf Sales hanya miliknya", async () => {
    expect(await seesAllSales(testDb, await actor("darwin"))).toBe(true);
    expect(await seesAllSales(testDb, await actor("ika"))).toBe(true);
    expect(await seesAllSales(testDb, await actor("sinta"))).toBe(false);
    expect(await seesAllSales(testDb, await actor("yosep"))).toBe(false); // Approver divisi lain

    const sinta = await actor("sinta");
    const other = await createTestEmployee({ fullName: "Rina Sales", email: "rina@artha-mitra.local", division: "SALES" });
    const rina = await testDb.user.findUniqueOrThrow({ where: { id: other.userId }, select: { id: true, role: true, employeeId: true } });

    const mine = await saveContact(testDb, sinta, null, input({ fullName: "Budi Santoso" }));
    await saveContact(testDb, rina, null, input({ fullName: "Citra Dewi" }));

    expect((await listContacts(testDb, sinta)).map((c) => c.fullName)).toEqual(["Budi Santoso"]);
    expect((await listContacts(testDb, await actor("darwin"))).map((c) => c.fullName)).toEqual(["Budi Santoso", "Citra Dewi"]);
    expect(await getContact(testDb, rina, mine.id)).toBeNull(); // bukan miliknya
    await expect(saveContact(testDb, rina, mine.id, input({ fullName: "Budi S" }))).rejects.toThrow("Contact tidak ditemukan");
    await expect(deleteContact(testDb, rina, mine.id)).rejects.toThrow("Contact tidak ditemukan");
  });

  it("staf selalu pemiliknya sendiri; Kepala Divisi Sales memilih pemilik dari akun Sales aktif", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    // Staf tidak bisa menitipkan contact ke orang lain.
    const own = await saveContact(testDb, sinta, null, input({ ownerId: u.darwin }));
    expect(own.ownerId).toBe(sinta.id);

    const assigned = await saveContact(testDb, darwin, null, input({ fullName: "Dedi", ownerId: sinta.id }));
    expect(assigned.ownerId).toBe(sinta.id);
    expect((await listContacts(testDb, sinta)).map((c) => c.fullName).sort()).toEqual(["Budi Santoso", "Dedi"]);

    // Pemilik harus akun Sales: Engineer ditolak.
    const error = await saveContact(testDb, darwin, null, input({ fullName: "Eka", ownerId: u.andi })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect((error as ServiceError).field).toBe("ownerId");
    expect((await listSalesOwners(testDb)).map((o) => o.name)).toEqual(["Darwin", "Sinta Lestari"]);
  });

  it("contact ganda di customer yang sama ditolak (nama / email), menyebut pemiliknya", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    await saveContact(testDb, sinta, null, input({ email: "budi@contoh.co.id" }));

    await expect(saveContact(testDb, darwin, null, input({ fullName: "budi santoso" }))).rejects.toThrow('Contact "Budi Santoso" sudah terdaftar di PT Contoh Pelanggan (milik Sinta Lestari)');
    await expect(saveContact(testDb, darwin, null, input({ fullName: "Andre", email: "BUDI@contoh.co.id" }))).rejects.toThrow("Email budi@contoh.co.id sudah terdaftar");

    // Customer lain dengan nama yang sama boleh.
    const other = await testDb.customer.create({ data: { name: "PT Lain" } });
    await expect(saveContact(testDb, sinta, null, input({ customerId: other.id }))).resolves.toBeTruthy();
  });

  it("ubah, hapus (soft delete) & audit; nama boleh dipakai lagi setelah dihapus", async () => {
    const sinta = await actor("sinta");
    const created = await saveContact(testDb, sinta, null, input({ position: "IT Manager", phone: "021-555 1234" }));
    const updated = await saveContact(testDb, sinta, created.id, input({ position: "Head of IT", phone: "" }));
    expect(updated.position).toBe("Head of IT");
    expect(updated.phone).toBeNull();

    await deleteContact(testDb, sinta, created.id);
    expect(await listContacts(testDb, sinta)).toEqual([]);
    expect((await testDb.salesContact.findUniqueOrThrow({ where: { id: created.id } })).deletedAt).not.toBeNull();
    const audits = await testDb.auditLog.findMany({ where: { entity: "SalesContact", entityId: created.id }, orderBy: { createdAt: "asc" } });
    expect(audits.map((a) => a.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);

    await expect(saveContact(testDb, sinta, null, input({}))).resolves.toBeTruthy();
  });

  it("customer yang sudah dihapus tidak bisa dipilih", async () => {
    await testDb.customer.update({ where: { id: customerId }, data: { deletedAt: new Date() } });
    await expect(saveContact(testDb, await actor("sinta"), null, input({}))).rejects.toThrow("Customer tidak ditemukan");
  });

  it("validasi form: nama dirapikan, telepon bebas format kantor, email dikecilkan, isian kosong = null", () => {
    const parsed = salesContactSchema.parse({ customerId: "c1", ownerId: "", fullName: "  budi   santoso ", position: " ", phone: "(021) 555-1234 / 5678", email: "Budi@Contoh.CO.ID", notes: "" });
    expect(parsed).toMatchObject({ fullName: "Budi Santoso", ownerId: null, position: null, email: "budi@contoh.co.id", notes: null });
    expect(salesContactSchema.safeParse({ customerId: "c1", fullName: "Budi", phone: "0812-3456-7890" }).success).toBe(true);
    expect(salesContactSchema.safeParse({ customerId: "c1", fullName: "Budi", phone: "telp kantor" }).success).toBe(false);
    expect(salesContactSchema.safeParse({ customerId: "", fullName: "Budi" }).success).toBe(false);
  });
});
