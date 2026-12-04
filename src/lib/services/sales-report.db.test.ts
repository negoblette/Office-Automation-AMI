import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { saveActivity } from "@/lib/services/sales-activity";
import { listInvoiceUnits, saveOpportunity, setInvoiceUnit, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { effectiveTarget, listTargets, periodTarget, pipelineByStage, salesReport, saveTargets } from "@/lib/services/sales-report";
import { invoiceUnitSchema, opportunityStatusSchema, salesActivitySchema, salesOpportunitySchema, salesTargetSchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { salesItem } from "@/test/sales";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
const months = (values: Record<number, number> = {}) => Array.from({ length: 12 }, (_, i) => values[i + 1] ?? null);

/** Opportunity milik `owner` senilai `amount`, lalu ditutup Win/Lost di `closedDate` (bila diisi). */
/** `item` menimpa isian item (vendor, cara bayar, termin, …). */
async function opportunity(ownerKey: string, amount: number, close?: { status: "WON" | "LOST"; date: string }, stage = "PROSPECT", cost?: number, item: Record<string, unknown> = {}) {
  const darwin = await actor("darwin");
  const saved = await saveOpportunity(
    testDb,
    darwin,
    null,
    salesOpportunitySchema.parse({
      name: `Opportunity ${amount}`,
      customerId,
      ownerId: u[ownerKey],
      stage,
      salesProcess: "NEW_CUSTOMER",
      expectedCloseDate: "2026-12-31",
      items: [salesItem({ description: "Paket", unitPrice: amount, unitCost: cost ?? "", ...item })],
    }),
  );
  if (close) {
    await setOpportunityStatus(
      testDb,
      darwin,
      saved.id,
      opportunityStatusSchema.parse(close.status === "WON" ? { status: "WON", closedDate: close.date } : { status: "LOST", closedDate: close.date, lostReason: "Harga tidak masuk" }),
    );
  }
  return saved;
}

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Target & laporan Portal Sales (Tahap 5, 2026-12-01)", () => {
  it("target efektif: tahunan, Σ bulanan bila tahunan kosong, tahunan ÷ 12 bila bulan kosong", () => {
    expect(effectiveTarget({ yearly: 1_200, months: months({ 3: 500 }) }, 0)).toEqual({ amount: 1_200, derived: false });
    expect(effectiveTarget({ yearly: 1_200, months: months({ 3: 500 }) }, 3)).toEqual({ amount: 500, derived: false });
    expect(effectiveTarget({ yearly: 1_200, months: months({ 3: 500 }) }, 4)).toEqual({ amount: 100, derived: true });
    expect(effectiveTarget({ yearly: null, months: months({ 1: 300, 2: 200 }) }, 0)).toEqual({ amount: 500, derived: true });
    expect(effectiveTarget({ yearly: null, months: months() }, 5)).toEqual({ amount: null, derived: false });
  });

  it("target diatur Kepala Divisi Sales / Admin saja; isian kosong menghapus; staf hanya melihat targetnya", async () => {
    const darwin = await actor("darwin");
    const sinta = await actor("sinta");
    await saveTargets(testDb, darwin, u.sinta, 2026, salesTargetSchema.parse({ yearly: 1_200_000_000, months: months({ 1: 100_000_000, 12: 150_000_000 }) }));
    expect(await testDb.salesTarget.count({ where: { userId: u.sinta, year: 2026 } })).toBe(3);

    await saveTargets(testDb, darwin, u.sinta, 2026, salesTargetSchema.parse({ yearly: "", months: months({ 1: 100_000_000 }) }));
    const [own] = await listTargets(testDb, sinta, 2026);
    expect(own).toMatchObject({ id: u.sinta, name: "Sinta Lestari", targets: { yearly: null } });
    expect(own.targets.months[0]).toBe(100_000_000);
    expect((await listTargets(testDb, darwin, 2026)).map((p) => p.name)).toEqual(["Darwin", "Sinta Lestari"]);

    await expect(saveTargets(testDb, sinta, u.sinta, 2026, salesTargetSchema.parse({ yearly: 1, months: months() }))).rejects.toThrow("Hanya Kepala Divisi Sales dan Admin");
    await expect(saveTargets(testDb, darwin, u.andi, 2026, salesTargetSchema.parse({ yearly: 1, months: months() }))).rejects.toThrow("akun Sales yang aktif");
    expect(await testDb.auditLog.count({ where: { entity: "SalesTarget" } })).toBe(2);
  });

  it("laporan per sales: Win menurut tanggal closing, pencapaian target, persentase keberhasilan, total tim", async () => {
    const darwin = await actor("darwin");
    await saveTargets(testDb, darwin, u.sinta, 2026, salesTargetSchema.parse({ yearly: 400, months: months({ 3: 200 }) }));
    await opportunity("sinta", 150, { status: "WON", date: "2026-03-10" });
    await opportunity("sinta", 50, { status: "WON", date: "2026-07-01" });
    await opportunity("sinta", 999, { status: "LOST", date: "2026-03-20" });
    await opportunity("sinta", 70, { status: "WON", date: "2025-12-31" }); // tahun lalu
    await opportunity("sinta", 100, undefined, "PROPOSAL"); // pipeline 60%
    await opportunity("darwin", 300, { status: "WON", date: "2026-03-05" });
    await saveActivity(
      testDb,
      darwin,
      null,
      salesActivitySchema.parse({ type: "CALL", subject: "Follow up", date: "2026-03-11", time: "10:00", customerId, ownerId: u.sinta, status: "DONE", result: "Oke" }),
    );

    const year = await salesReport(testDb, darwin, 2026, { kind: "year" });
    const sinta = year.rows.find((r) => r.name === "Sinta Lestari")!;
    expect(sinta).toMatchObject({ target: 400, wonAmount: 200, wonCount: 2, lostCount: 1, winRate: 67, achievement: 50, pendingAmount: 100, weightedAmount: 60, activitiesDone: 1 });
    // Pencapaian tim hanya dari sales bertarget (Darwin tanpa target tidak ikut): 200 / 400.
    expect(year.total).toMatchObject({ target: 400, wonAmount: 500, wonCount: 3, lostCount: 1, winRate: 75, achievement: 50 });

    const march = await salesReport(testDb, darwin, 2026, { kind: "month", month: 3 });
    expect(march.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 200, targetDerived: false, wonAmount: 150, achievement: 75, winRate: 50 });
    expect(march.lostReasons).toEqual([{ reason: "Harga tidak masuk", count: 1 }]);
    const july = await salesReport(testDb, darwin, 2026, { kind: "month", month: 7 });
    expect(july.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 33, targetDerived: true, wonAmount: 50 });

    // Kuartal 1: target Jan & Feb turunan (400 ÷ 12 = 33) + Maret 200.
    const q1 = await salesReport(testDb, darwin, 2026, { kind: "quarter", quarter: 1 });
    expect(q1.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 266, targetDerived: true, wonAmount: 150, lostCount: 1 });
    expect(q1.closedDeals.map((d) => [d.status, d.amount, d.ownerName])).toEqual([
      ["LOST", 999, "Sinta Lestari"],
      ["WON", 150, "Sinta Lestari"],
      ["WON", 300, "Darwin"],
    ]);

    // Satu sales dipilih → baris, total & grafik hanya sales itu.
    const focused = await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.sinta]);
    expect(focused.rows.map((r) => r.name)).toEqual(["Sinta Lestari"]);
    expect(focused.selectedIds).toEqual([u.sinta]);
    expect(focused.monthly[2]).toEqual({ month: 3, wonAmount: 150, wonCount: 1, target: 200 });
    expect(focused.monthly[6]).toMatchObject({ month: 7, wonAmount: 50, target: 33 });
    expect((await salesReport(testDb, darwin, 2026, { kind: "year" })).monthly[2].wonAmount).toBe(450);
  });

  it("staf hanya melihat barisnya sendiri; pipeline per stage dari opportunity Pending yang terlihat", async () => {
    await opportunity("sinta", 100, undefined, "PROPOSAL");
    await opportunity("sinta", 40, undefined, "PROPOSAL");
    await opportunity("darwin", 500, undefined, "NEGOTIATION");
    const sinta = await actor("sinta");

    const report = await salesReport(testDb, sinta, 2026, { kind: "year" }, [u.darwin]);
    expect(report.rows.map((r) => r.name)).toEqual(["Sinta Lestari"]); // tidak boleh mengintip sales lain
    expect(report.seesAll).toBe(false);
    expect(report.selectedIds).toEqual([]);

    const stages = await pipelineByStage(testDb, sinta);
    expect(stages.find((s) => s.stage === "PROPOSAL")).toEqual({ stage: "PROPOSAL", count: 2, amount: 140, weighted: 84 });
    expect(stages.find((s) => s.stage === "NEGOTIATION")?.count).toBe(0);
    expect((await pipelineByStage(testDb, await actor("darwin"))).find((s) => s.stage === "NEGOTIATION")).toMatchObject({ count: 1, amount: 500, weighted: 400 });
  });

  it("revenue = termin yang sudah di-invoice (di tanggal invoice); Nilai Win dibagi per tahun jatuh tempo; per sales process; COGS per vendor", async () => {
    const darwin = await actor("darwin");
    const vendorId = (await testDb.customer.create({ data: { name: "PT Vendor", roles: ["VENDOR"] } })).id;
    /** Tandai tagihan opportunity (semua, atau yang jatuh tempo `dueDate`) sudah di-invoice. */
    const invoice = async (opportunityId: string, invoiceDate: string, dueDate?: string | null) => {
      const units = (await listInvoiceUnits(testDb, darwin)).filter((unit) => unit.opportunityId === opportunityId && (dueDate === undefined || unit.dueDate === dueDate));
      for (const unit of units) await setInvoiceUnit(testDb, darwin, invoiceUnitSchema.parse({ kind: unit.kind, id: unit.id, invoiced: true, invoiceDate }));
    };

    // Sinta: bayar penuh tanpa tanggal → satu tagihan seluruh nilai item.
    const a = await opportunity("sinta", 1_000, { status: "WON", date: "2026-05-10" }, "PROPOSAL", 600, { vendorId });
    await invoice(a.id, "2026-05-15");
    // Sinta: Win tapi belum di-invoice → belum revenue.
    await opportunity("sinta", 500, { status: "WON", date: "2026-06-01" }, "PROPOSAL");
    // Darwin: multi year — termin Juni 2026 (di-invoice) & Maret 2027 (belum).
    const c = await opportunity("darwin", 2_000, { status: "WON", date: "2026-05-20" }, "PROPOSAL", 1_500, {
      paymentMode: "INSTALLMENT",
      installments: [
        { dueDate: "2026-06-30", amount: 800 },
        { dueDate: "2027-03-31", amount: 1_200 },
      ],
    });
    await invoice(c.id, "2026-06-30", "2026-06-30");
    await opportunity("darwin", 800, { status: "LOST", date: "2026-05-21" }, "PROPOSAL", 100);

    const q2 = await salesReport(testDb, darwin, 2026, { kind: "quarter", quarter: 2 }, [u.sinta, u.darwin]);
    expect(q2.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ wonAmount: 1_500, revenue: 1_000, cogs: 600, grossProfit: 400, margin: 40 });
    // COGS Darwin dibagi sebanding termin: 1.500 × 800 / 2.000 = 600.
    expect(q2.rows.find((r) => r.name === "Darwin")).toMatchObject({ wonAmount: 2_000, revenue: 800, cogs: 600, grossProfit: 200, margin: 25 });
    expect(q2.total).toMatchObject({ wonAmount: 3_500, revenue: 1_800, cogs: 1_200, grossProfit: 600, margin: 33.3 });
    // Belum di-invoice: Win Rp 500 milik Sinta + termin 2027 milik Darwin.
    expect(q2.pendingInvoice).toEqual({ count: 2, amount: 1_700 });
    expect(q2.closedDeals.find((d) => d.id === c.id)).toMatchObject({
      amount: 2_000,
      byDueYear: [
        { year: 2026, amount: 800 },
        { year: 2027, amount: 1_200 },
      ],
      invoiceProgress: { done: 1, total: 2 },
    });
    expect(q2.closedDeals.find((d) => d.status === "LOST")).toMatchObject({ cogs: null, grossProfit: null, byDueYear: [], invoiceProgress: null });
    // Nilai Win Q2 (Rp 3.500) menurut tahun jatuh tempo: termin 2027 terlihat terpisah.
    expect(q2.wonByDueYear).toEqual([
      { year: 2026, amount: 800 },
      { year: 2027, amount: 1_200 },
      { year: null, amount: 1_500 },
    ]);
    expect(q2.byProcess).toEqual([{ process: "NEW_CUSTOMER", wonCount: 3, wonAmount: 3_500, lostCount: 1 }]);
    expect(q2.vendorCogs).toEqual([
      { vendor: "PT Vendor", revenue: 1_000, cogs: 600 },
      { vendor: "Tanpa vendor", revenue: 800, cogs: 600 },
    ]);
    expect(q2.revenueByYear).toEqual([{ year: 2026, revenue: 1_800, cogs: 1_200, grossProfit: 600, margin: 33.3 }]);

    // Termin Maret 2027 belum di-invoice → belum ada revenue 2027.
    const y2027 = await salesReport(testDb, darwin, 2027, { kind: "year" }, [u.darwin]);
    expect(y2027.total).toMatchObject({ revenue: 0, cogs: 0 });
    expect(periodTarget({ yearly: 1_200, months: months() }, { kind: "quarter", quarter: 2 })).toEqual({ amount: 300, derived: true });
  });

  it("COGS termin diatur (vendor minta bayar penuh di muka) → seluruh COGS diakui di termin pertama yang di-invoice (2026-12-04)", async () => {
    const darwin = await actor("darwin");
    const c = await opportunity("darwin", 2_000, { status: "WON", date: "2026-05-20" }, "PROPOSAL", 1_500, {
      paymentMode: "INSTALLMENT",
      installments: [
        { dueDate: "2026-06-30", amount: 800, cogs: 1_500 },
        { dueDate: "2027-03-31", amount: 1_200, cogs: 0 },
      ],
    });
    const first = (await listInvoiceUnits(testDb, darwin)).find((unit) => unit.opportunityId === c.id && unit.dueDate === "2026-06-30")!;
    await setInvoiceUnit(testDb, darwin, invoiceUnitSchema.parse({ kind: first.kind, id: first.id, invoiced: true, invoiceDate: "2026-06-30" }));

    const y2026 = await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.darwin]);
    expect(y2026.total).toMatchObject({ revenue: 800, cogs: 1_500, grossProfit: -700 });
    expect(y2026.revenueByYear).toEqual([{ year: 2026, revenue: 800, cogs: 1_500, grossProfit: -700, margin: -87.5 }]);
  });
});
