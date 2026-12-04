import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { isActivityOverdue } from "@/lib/sales";
import { ServiceError } from "@/lib/services/errors";
import {
  activityFormOptions,
  cancelActivity,
  completeActivity,
  deleteActivity,
  listActivities,
  saveActivity,
  summarizeActivities,
} from "@/lib/services/sales-activity";
import { saveContact } from "@/lib/services/sales-contact";
import { saveOpportunity } from "@/lib/services/sales-opportunity";
import { completeActivitySchema, salesActivitySchema, salesContactSchema, salesOpportunitySchema } from "@/lib/validators/sales";
import { createTestEmployee, testDb } from "@/test/db";
import { salesItem } from "@/test/sales";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });

/** "Sekarang" tetap di test: Senin 7 Des 2026 10:00 WIB. */
const NOW = new Date("2026-12-07T10:00:00+07:00");

const input = (values: Record<string, unknown> = {}) =>
  salesActivitySchema.parse({
    type: "VISIT",
    subject: "Kunjungan ke tim IT",
    date: "2026-12-08",
    time: "09:30",
    customerId,
    contactId: "",
    opportunityId: "",
    ownerId: "",
    status: "PLANNED",
    notes: "",
    result: "",
    ...values,
  });

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Aktivitas Portal Sales (Tahap 4, 2026-12-01)", () => {
  it("rencana disimpan dengan jam Jakarta; terlambat bila lewat waktu tanpa hasil", async () => {
    const sinta = await actor("sinta");
    const saved = await saveActivity(testDb, sinta, null, input(), NOW);
    expect(saved.scheduledAt.toISOString()).toBe("2026-12-08T02:30:00.000Z");
    expect(saved).toMatchObject({ status: "PLANNED", ownerId: sinta.id, result: null, completedAt: null });

    const [row] = await listActivities(testDb, sinta);
    expect(row).toMatchObject({ date: "2026-12-08", time: "09:30" });
    expect(isActivityOverdue(row, NOW)).toBe(false);
    expect(isActivityOverdue(row, new Date("2026-12-08T09:31:00+07:00"))).toBe(true);
  });

  it("langsung Selesai wajib hasil dan tidak boleh di masa depan", async () => {
    const sinta = await actor("sinta");
    expect(salesActivitySchema.safeParse({ ...input(), status: "DONE", result: "" }).success).toBe(false);
    await expect(saveActivity(testDb, sinta, null, input({ status: "DONE", result: "Sudah presentasi" }), NOW)).rejects.toThrow("tidak boleh dijadwalkan di masa depan");

    const done = await saveActivity(testDb, sinta, null, input({ date: "2026-12-04", status: "DONE", result: "Customer minta penawaran" }), NOW);
    expect(done).toMatchObject({ status: "DONE", result: "Customer minta penawaran" });
    expect(done.completedAt).toEqual(NOW);
  });

  it("Rencana → Selesai (hasil wajib) atau Batal; dikerjakan lebih awal → tanggal ikut hari itu", async () => {
    const sinta = await actor("sinta");
    const early = await saveActivity(testDb, sinta, null, input(), NOW);
    expect(completeActivitySchema.safeParse({ result: " " }).success).toBe(false);
    const completed = await completeActivity(testDb, sinta, early.id, "Meeting dimajukan, demo berjalan lancar", NOW);
    expect(completed).toMatchObject({ status: "DONE", completedAt: NOW, scheduledAt: NOW });
    await expect(completeActivity(testDb, sinta, early.id, "lagi", NOW)).rejects.toThrow("Hanya aktivitas berstatus Rencana");
    await expect(cancelActivity(testDb, sinta, early.id)).rejects.toThrow("Hanya aktivitas berstatus Rencana");

    const later = await saveActivity(testDb, sinta, null, input({ subject: "Telepon follow up", type: "CALL" }), NOW);
    await cancelActivity(testDb, sinta, later.id);
    expect((await testDb.salesActivity.findUniqueOrThrow({ where: { id: later.id } })).status).toBe("CANCELLED");

    await deleteActivity(testDb, sinta, later.id);
    expect((await listActivities(testDb, sinta)).map((a) => a.id)).toEqual([early.id]);
    const audits = await testDb.auditLog.findMany({ where: { entity: "SalesActivity", entityId: later.id } });
    expect(audits.map((a) => a.action).sort()).toEqual(["CREATE", "DELETE", "UPDATE"]);
  });

  it("contact & opportunity harus dari customer yang sama dan terlihat oleh sales-nya", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    const other = await testDb.customer.create({ data: { name: "PT Lain" } });
    const contact = await saveContact(testDb, sinta, null, salesContactSchema.parse({ customerId, fullName: "Budi" }));
    const otherContact = await saveContact(testDb, sinta, null, salesContactSchema.parse({ customerId: other.id, fullName: "Citra" }));
    const opportunity = await saveOpportunity(
      testDb,
      sinta,
      null,
      salesOpportunitySchema.parse({ name: "Server 2027", customerId, stage: "PROSPECT", salesProcess: "NEW_CUSTOMER", expectedCloseDate: "2027-01-31", items: [salesItem({ description: "Server" })] }),
    );
    const darwinOpp = await saveOpportunity(
      testDb,
      darwin,
      null,
      salesOpportunitySchema.parse({ name: "Milik Darwin", customerId, ownerId: darwin.id, stage: "PROSPECT", salesProcess: "NEW_CUSTOMER", expectedCloseDate: "2027-01-31", items: [salesItem({ description: "Server" })] }),
    );

    const linked = await saveActivity(testDb, sinta, null, input({ contactId: contact.id, opportunityId: opportunity.id }), NOW);
    expect(linked).toMatchObject({ contactId: contact.id, opportunityId: opportunity.id });
    await expect(saveActivity(testDb, sinta, null, input({ contactId: otherContact.id }), NOW)).rejects.toThrow("Contact ini bukan dari PT Contoh Pelanggan");
    const error = await saveActivity(testDb, sinta, null, input({ opportunityId: darwinOpp.id }), NOW).catch((e: unknown) => e);
    expect((error as ServiceError).field).toBe("opportunityId");

    expect((await listActivities(testDb, sinta, { contactId: contact.id })).map((a) => a.id)).toEqual([linked.id]);
    expect((await listActivities(testDb, sinta, { opportunityId: opportunity.id })).map((a) => a.id)).toEqual([linked.id]);

    const options = await activityFormOptions(testDb, sinta);
    expect(options.opportunities.map((o) => o.label)).toEqual([`PT Contoh Pelanggan - Server 2027 (${opportunity.number})`]);
    expect(options.opportunities[0]).toMatchObject({ customerId, contactId: null });
  });

  it("hak lihat: staf hanya miliknya, Kepala Divisi Sales & Admin semua; Kepala Divisi memilih pemilik", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    const rina = await createTestEmployee({ fullName: "Rina Sales", email: "rina@artha-mitra.local", division: "SALES" });
    const mine = await saveActivity(testDb, sinta, null, input(), NOW);
    await saveActivity(testDb, darwin, null, input({ subject: "Untuk Rina", ownerId: rina.userId }), NOW);

    expect((await listActivities(testDb, sinta)).map((a) => a.subject)).toEqual(["Kunjungan ke tim IT"]);
    expect(await listActivities(testDb, darwin)).toHaveLength(2);
    expect(await listActivities(testDb, await actor("ika"))).toHaveLength(2);
    const rinaActor = await testDb.user.findUniqueOrThrow({ where: { id: rina.userId }, select: { id: true, role: true, employeeId: true } });
    await expect(completeActivity(testDb, rinaActor, mine.id, "bukan milik saya", NOW)).rejects.toThrow("Aktivitas tidak ditemukan");
  });

  it("ringkasan: terlambat, hari ini, akan datang, selesai bulan ini", async () => {
    const sinta = await actor("sinta");
    await saveActivity(testDb, sinta, null, input({ date: "2026-12-05", time: "08:00" }), NOW); // terlambat
    await saveActivity(testDb, sinta, null, input({ date: "2026-12-07", time: "08:00" }), NOW); // hari ini tapi sudah lewat = terlambat
    await saveActivity(testDb, sinta, null, input({ date: "2026-12-07", time: "15:00" }), NOW); // hari ini
    await saveActivity(testDb, sinta, null, input({ date: "2026-12-10" }), NOW); // akan datang
    await saveActivity(testDb, sinta, null, input({ date: "2026-12-01", status: "DONE", result: "Selesai" }), NOW);
    await saveActivity(testDb, sinta, null, input({ date: "2026-11-28", status: "DONE", result: "Bulan lalu" }), NOW);

    const rows = await listActivities(testDb, sinta);
    expect(summarizeActivities(rows, NOW)).toEqual({ overdue: 2, today: 1, upcoming: 1, doneThisMonth: 1 });
    // Rencana dulu (terdekat), lalu yang selesai terbaru.
    expect(rows.map((r) => `${r.status} ${r.date}`)).toEqual([
      "PLANNED 2026-12-05",
      "PLANNED 2026-12-07",
      "PLANNED 2026-12-07",
      "PLANNED 2026-12-10",
      "DONE 2026-12-01",
      "DONE 2026-11-28",
    ]);
  });
});
