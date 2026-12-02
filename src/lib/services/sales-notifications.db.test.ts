import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { dismissNotification, getNotifications } from "@/lib/services/notifications";
import { cancelActivity, saveActivity } from "@/lib/services/sales-activity";
import { currentQuarter } from "@/lib/services/sales-notifications";
import { saveOpportunity, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { opportunityStatusSchema, salesActivitySchema, salesOpportunitySchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });

/** "Sekarang": Senin 7 Des 2026 10:00 WIB (Q4). */
const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T10:00:00+07:00");
const salesItems = async (key: string, now = NOW, today = TODAY) =>
  (await getNotifications(testDb, await actor(key), today, now)).filter((item) => item.kind === "activity" || item.kind === "payment");

const activity = async (date: string, time: string, subject = "Kunjungan") =>
  saveActivity(testDb, await actor("sinta"), null, salesActivitySchema.parse({ type: "VISIT", subject, date, time, customerId, status: "PLANNED" }), NOW);

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Notifikasi Portal Sales (2026-12-01)", () => {
  it("aktivitas terlambat & hari ini untuk pemiliknya; besok / batal tidak ikut", async () => {
    await activity("2026-12-04", "09:00", "Telepon follow up");
    await activity("2026-12-07", "08:00", "Meeting pagi");
    await activity("2026-12-07", "14:00", "Demo siang");
    await activity("2026-12-08", "09:00", "Besok");
    const cancelled = await activity("2026-12-03", "09:00", "Dibatalkan");
    await cancelActivity(testDb, await actor("sinta"), cancelled.id);

    const items = await salesItems("sinta");
    expect(items.map((i) => [i.key, i.title, i.tone])).toEqual([
      ["salesoverdue", "2 aktivitas sales terlambat", "danger"],
      ["salestoday:2026-12-07", "1 aktivitas sales hari ini", "info"],
    ]);
    expect(items[1].detail).toBe("Demo siang");
    // Kepala Divisi tidak dibanjiri notifikasi aktivitas milik orang lain.
    expect(await salesItems("darwin")).toEqual([]);
  });

  it("notifikasi terlambat yang dihapus muncul lagi hanya bila ada aktivitas terlambat baru", async () => {
    await activity("2026-12-04", "09:00");
    const sinta = await actor("sinta");
    const [overdue] = await salesItems("sinta");
    await dismissNotification(testDb, sinta, { key: overdue.key, seen: overdue.seen }, TODAY, NOW);
    expect(await salesItems("sinta")).toEqual([]);

    await activity("2026-12-05", "09:00", "Baru terlambat");
    expect((await salesItems("sinta")).map((i) => i.title)).toEqual(["2 aktivitas sales terlambat"]);
  });

  it("termin opportunity Win yang jatuh di kuartal / tahun berjalan: untuk pemilik, Kepala Divisi Sales & Admin", async () => {
    expect([currentQuarter("2026-01-31"), currentQuarter("2026-04-01"), currentQuarter("2026-12-07")]).toEqual([1, 2, 4]);
    const darwin = await actor("darwin");
    const create = (name: string, terms: unknown[]) =>
      saveOpportunity(
        testDb,
        darwin,
        null,
        salesOpportunitySchema.parse({ name, customerId, ownerId: u.sinta, stage: "NEGOTIATION", expectedCloseDate: "2026-11-30", items: [{ description: "Paket", quantity: 1, unitPrice: 400 }], terms }),
      );
    const won = await create("Kontrak Multi Year", [
      { year: 2026, period: "Q3", amount: 100 },
      { year: 2026, period: "Q4", amount: 100, note: "Setelah instalasi" },
      { year: 2027, period: "FULL", amount: 200 },
    ]);
    await setOpportunityStatus(testDb, darwin, won.id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2026-11-30" }));
    await create("Masih Pending", [{ year: 2026, period: "Q4", amount: 400 }]); // belum Win → tidak diingatkan

    const items = await salesItems("sinta");
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "payment", tone: "warning", href: `/sales/opportunity/${won.id}`, title: `Termin ${won.number} jatuh kuartal ini` });
    expect(items[0].detail).toBe("PT Contoh Pelanggan · 2026 · Q4 (Okt–Des) · Rp 100 · Setelah instalasi");
    expect((await salesItems("darwin")).map((i) => i.kind)).toEqual(["payment"]);
    expect((await salesItems("ika")).map((i) => i.kind)).toEqual(["payment"]);
    expect(await salesItems("andi")).toEqual([]);

    // Tahun berikutnya: termin setahun penuh 2027 muncul sepanjang 2027.
    const next = await salesItems("sinta", new Date("2027-05-02T09:00:00+07:00"), "2027-05-02");
    expect(next.map((i) => i.title)).toEqual([`Termin ${won.number} jatuh tahun ini`]);
  });
});
