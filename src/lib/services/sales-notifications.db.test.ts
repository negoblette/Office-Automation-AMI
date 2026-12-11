import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { getNotifications } from "@/lib/services/notifications";
import { saveOpportunity, setInvoiceUnit, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { invoiceUnitSchema, opportunityStatusSchema, salesOpportunitySchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { salesItem } from "@/test/sales";
import { resetAndSeed } from "@/test/seed";
import { NOTIFICATION_KEY } from "@/lib/validators/notification";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });

/** "Sekarang": Senin 7 Des 2026 10:00 WIB (Q4). */
const TODAY = "2026-12-07";
const NOW = new Date("2026-12-07T10:00:00+07:00");
const salesItems = async (key: string, now = NOW, today = TODAY) => (await getNotifications(testDb, await actor(key), today, now)).filter((item) => item.kind === "payment");

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Notifikasi Portal Sales (2026-12-01)", () => {
  it("termin per item opportunity Win yang jatuh tempo hari ini s.d. 14 hari lagi: untuk pemilik, Kepala Divisi Sales & Admin", async () => {
    const darwin = await actor("darwin");
    const create = (name: string, items: unknown[]) =>
      saveOpportunity(
        testDb,
        darwin,
        null,
        salesOpportunitySchema.parse({ name, customerId, ownerId: u.sinta, stage: "NEGOTIATION", salesProcess: "NEW_CUSTOMER", expectedCloseDate: "2026-11-30", items }),
      );
    const won = await create("Kontrak Support", [
      salesItem({
        description: "Support tahunan",
        unitPrice: 400,
        paymentMode: "INSTALLMENT",
        installments: [
          { dueDate: "2026-12-01", amount: 100 }, // sudah lewat
          { dueDate: "2026-12-07", amount: 100, note: "DP" }, // hari ini
          { dueDate: "2026-12-21", amount: 100 }, // 14 hari lagi
          { dueDate: "2026-12-22", amount: 100 }, // belum
        ],
      }),
      salesItem({ description: "Server", unitPrice: 900, fullDueDate: "2026-12-10" }),
    ]);
    await setOpportunityStatus(testDb, darwin, won.id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2026-11-30" }));
    await create("Masih Pending", [salesItem({ unitPrice: 400, fullDueDate: "2026-12-08" })]); // belum Win → tidak diingatkan

    const items = await salesItems("sinta");
    expect(items.map((i) => [i.title, i.tone])).toEqual([
      [`Termin ${won.number} jatuh tempo hari ini`, "danger"],
      [`Termin ${won.number} jatuh tempo 10 Des 2026`, "warning"],
      [`Termin ${won.number} jatuh tempo 21 Des 2026`, "warning"],
    ]);
    expect(items[0]).toMatchObject({ kind: "payment", href: `/sales/opportunity/${won.id}`, detail: "PT Contoh Pelanggan - Kontrak Support · Support tahunan · Rp 100 · DP" });
    for (const item of items) expect(item.key).toMatch(NOTIFICATION_KEY);
    expect(await salesItems("darwin")).toHaveLength(3);
    expect(await salesItems("ika")).toHaveLength(3);
    expect(await salesItems("andi")).toEqual([]);

    // Termin yang sudah ditandai di-invoice (Pending Invoice per termin) tidak diingatkan lagi.
    const server = await testDb.salesPaymentTerm.findFirstOrThrow({ where: { opportunityId: won.id, item: { description: "Server" } } });
    await setInvoiceUnit(testDb, darwin, invoiceUnitSchema.parse({ kind: "term", id: server.id, invoiced: true, invoiceDate: "2026-12-03" }));
    expect((await salesItems("sinta")).map((i) => i.title)).toEqual([`Termin ${won.number} jatuh tempo hari ini`, `Termin ${won.number} jatuh tempo 21 Des 2026`]);
  });
});
