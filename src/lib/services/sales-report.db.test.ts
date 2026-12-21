import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { listInvoiceUnits, saveOpportunity, setInvoiceUnit, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { effectiveTarget, listTargets, ownPipelineByStage, ownTargetProgress, periodTarget, salesReport, saveTargets } from "@/lib/services/sales-report";
import { invoiceUnitSchema, opportunityStatusSchema, salesOpportunitySchema, salesTargetSchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { salesItem } from "@/test/sales";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
/** Isian target; target GP kosong bila tidak disebut. */
const targetInput = (values: Record<string, unknown>) => salesTargetSchema.parse({ gpYearly: "", gpQuarters: [null, null, null, null], ...values });
const quarters = (values: Record<number, number> = {}) => [1, 2, 3, 4].map((quarter) => values[quarter] ?? null);

/** Tandai tagihan opportunity (semua, atau yang jatuh tempo `dueDate`) sudah di-invoice. */
async function invoice(opportunityId: string, invoiceDate: string, dueDate?: string) {
  const darwin = await actor("darwin");
  const units = (await listInvoiceUnits(testDb, darwin)).filter((unit) => unit.opportunityId === opportunityId && (dueDate === undefined || unit.dueDate === dueDate));
  for (const unit of units) await setInvoiceUnit(testDb, darwin, invoiceUnitSchema.parse({ kind: unit.kind, id: unit.id, invoiced: true, invoiceDate }));
}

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
      items: [salesItem({ description: "Paket", unitPrice: amount, unitCost: cost ?? "", fullDueDate: close?.date ?? "", ...item })],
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
  it("target efektif (per kuartal, 2026-12-10): tahunan, Σ kuartal bila tahunan kosong, tahunan ÷ 4 bila kuartal kosong, bulan = kuartal ÷ 3", () => {
    const targets = { yearly: 1_200, quarters: quarters({ 3: 600 }) };
    expect(effectiveTarget(targets, 0)).toEqual({ amount: 1_200, derived: false });
    expect(effectiveTarget(targets, 3)).toEqual({ amount: 600, derived: false });
    expect(effectiveTarget(targets, 4)).toEqual({ amount: 300, derived: true });
    expect(effectiveTarget({ yearly: null, quarters: quarters({ 1: 300, 2: 200 }) }, 0)).toEqual({ amount: 500, derived: true });
    expect(effectiveTarget({ yearly: null, quarters: quarters() }, 2)).toEqual({ amount: null, derived: false });
    expect(periodTarget(targets, { kind: "quarter", quarter: 2 })).toEqual({ amount: 300, derived: true });
    expect(periodTarget(targets, { kind: "month", month: 7 })).toEqual({ amount: 200, derived: true });
    expect(periodTarget({ yearly: null, quarters: quarters({ 1: 300 }) }, { kind: "month", month: 4 })).toEqual({ amount: null, derived: false });
  });

  it("target diatur Kepala Divisi Sales / Admin saja; isian kosong menghapus; staf hanya melihat targetnya", async () => {
    const darwin = await actor("darwin");
    const sinta = await actor("sinta");
    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: 1_200_000_000, quarters: quarters({ 1: 100_000_000, 4: 150_000_000 }) }));
    expect(await testDb.salesTarget.count({ where: { userId: u.sinta, year: 2026 } })).toBe(3);

    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: "", quarters: quarters({ 1: 100_000_000 }) }));
    const [own] = await listTargets(testDb, sinta, 2026);
    expect(own).toMatchObject({ id: u.sinta, name: "Sinta Lestari", targets: { yearly: null } });
    expect(own.targets.quarters[0]).toBe(100_000_000);
    expect((await listTargets(testDb, darwin, 2026)).map((p) => p.name)).toEqual(["Darwin", "Sinta Lestari"]);

    await expect(saveTargets(testDb, sinta, u.sinta, 2026, targetInput({ yearly: 1, quarters: quarters() }))).rejects.toThrow("Hanya Kepala Divisi Sales dan Admin");
    await expect(saveTargets(testDb, darwin, u.andi, 2026, targetInput({ yearly: 1, quarters: quarters() }))).rejects.toThrow("akun Sales yang aktif");
    expect(await testDb.auditLog.count({ where: { entity: "SalesTarget" } })).toBe(2);
  });

  it("laporan per sales: Nilai PO Win menurut tanggal closing, pencapaian = revenue ÷ target, % Win, total tim", async () => {
    const darwin = await actor("darwin");
    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: 400, quarters: quarters({ 1: 200 }) }));
    const march150 = await opportunity("sinta", 150, { status: "WON", date: "2026-03-10" });
    await invoice(march150.id, "2026-03-15");
    await opportunity("sinta", 50, { status: "WON", date: "2026-07-01" });
    await opportunity("sinta", 999, { status: "LOST", date: "2026-03-20" });
    await opportunity("sinta", 70, { status: "WON", date: "2025-12-31" }); // tahun lalu
    await opportunity("sinta", 100, undefined, "PROPOSAL"); // pipeline 60%
    const darwin300 = await opportunity("darwin", 300, { status: "WON", date: "2026-03-05" });
    await invoice(darwin300.id, "2026-03-06");

    const year = await salesReport(testDb, darwin, 2026, { kind: "year" });
    const sinta = year.rows.find((r) => r.name === "Sinta Lestari")!;
    expect(sinta).toMatchObject({ target: 400, wonAmount: 200, wonCount: 2, lostCount: 1, winRate: 67, revenue: 150, achievement: 38, pendingAmount: 100, weightedAmount: 60 });
    // Pencapaian tim hanya dari sales bertarget (revenue Darwin tanpa target tidak ikut): 150 / 400.
    expect(year.total).toMatchObject({ target: 400, wonAmount: 500, wonCount: 3, lostCount: 1, winRate: 75, revenue: 450, targetedRevenue: 150, achievement: 38 });

    const march = await salesReport(testDb, darwin, 2026, { kind: "month", month: 3 });
    expect(march.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 67, targetDerived: true, wonAmount: 150, revenue: 150, achievement: 224, winRate: 50 });
    expect(march.lostReasons).toEqual([{ reason: "Harga tidak masuk", count: 1 }]);
    const july = await salesReport(testDb, darwin, 2026, { kind: "month", month: 7 });
    expect(july.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 33, targetDerived: true, wonAmount: 50, revenue: 0, achievement: 0 });

    const q1 = await salesReport(testDb, darwin, 2026, { kind: "quarter", quarter: 1 });
    expect(q1.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 200, targetDerived: false, wonAmount: 150, achievement: 75, lostCount: 1 });
    expect(q1.closedDeals.map((d) => [d.status, d.amount, d.ownerName])).toEqual([
      ["LOST", 999, "Sinta Lestari"],
      ["WON", 150, "Sinta Lestari"],
      ["WON", 300, "Darwin"],
    ]);

    // Satu sales dipilih → baris, total & grafik hanya sales itu.
    const focused = await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.sinta]);
    expect(focused.rows.map((r) => r.name)).toEqual(["Sinta Lestari"]);
    expect(focused.selectedIds).toEqual([u.sinta]);
    expect(focused.quarterly.map((s) => s.name)).toEqual(["Sinta Lestari"]);
    expect(focused.quarterly[0].points[0]).toEqual({ quarter: 1, revenue: 150, grossProfit: 150, wonAmount: 150, wonCount: 1, target: 200, gpTarget: null });
    expect(focused.quarterly[0].points[2]).toEqual({ quarter: 3, revenue: 0, grossProfit: 0, wonAmount: 50, wonCount: 1, target: 100, gpTarget: null });
    // Grafik per sales: target & revenue tiap sales terpisah (tidak dijumlahkan).
    const perSales = Object.fromEntries(year.quarterly.map((s) => [s.name, s.points[0]]));
    expect(perSales["Sinta Lestari"]).toMatchObject({ revenue: 150, target: 200 });
    expect(perSales["Darwin"]).toMatchObject({ revenue: 300, wonAmount: 300, target: null });
  });

  it("Laporan: staf hanya dirinya, Kepala Divisi (Approver) semua sales; Dashboard selalu milik sendiri", async () => {
    await opportunity("sinta", 100, undefined, "PROPOSAL");
    await opportunity("sinta", 40, undefined, "PROPOSAL");
    await opportunity("darwin", 500, undefined, "NEGOTIATION");
    const sinta = await actor("sinta");

    const report = await salesReport(testDb, sinta, 2026, { kind: "year" }, [u.darwin]);
    expect(report.rows.map((r) => r.name)).toEqual(["Sinta Lestari"]); // tidak boleh mengintip sales lain
    expect(report.seesAll).toBe(false);
    expect(report.selectedIds).toEqual([]);

    const stages = await ownPipelineByStage(testDb, sinta);
    expect(stages.find((s) => s.stage === "PROPOSAL")).toEqual({ stage: "PROPOSAL", count: 2, amount: 140, weighted: 84 });
    expect(stages.find((s) => s.stage === "NEGOTIATION")?.count).toBe(0);

    const darwin = await actor("darwin");
    const ika = await actor("ika"); // Admin, bukan akun Sales
    expect((await salesReport(testDb, darwin, 2026, { kind: "year" })).rows.map((r) => r.name)).toEqual(["Darwin", "Sinta Lestari"]);
    const filled = async (viewer: typeof darwin) => (await ownPipelineByStage(testDb, viewer)).filter((s) => s.count).map((s) => [s.stage, s.amount]);
    expect(await filled(darwin)).toEqual([["NEGOTIATION", 500]]);
    expect(await filled(ika)).toEqual([]);

    await saveTargets(testDb, darwin, u.darwin, 2026, targetInput({ yearly: 1_000, quarters: [null, null, null, null] }));
    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: 400, quarters: [null, null, null, null] }));
    expect(await ownTargetProgress(testDb, darwin, 2026, { kind: "year" })).toEqual({ revenue: 0, target: 1_000, achievement: 0 });
    expect(await ownTargetProgress(testDb, sinta, 2026, { kind: "quarter", quarter: 1 })).toEqual({ revenue: 0, target: 100, achievement: 0 });
    expect(await ownTargetProgress(testDb, ika, 2026, { kind: "year" })).toEqual({ revenue: 0, target: null, achievement: null });
  });

  it("revenue = termin yang sudah di-invoice (di tanggal invoice); pending invoice per tahun jatuh tempo; per sales process; COGS per vendor", async () => {
    const darwin = await actor("darwin");
    const vendorId = (await testDb.customer.create({ data: { name: "PT Vendor", roles: ["VENDOR"] } })).id;

    // Sinta: bayar penuh → satu tagihan seluruh nilai item.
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
    expect(q2.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ wonAmount: 1_500, revenue: 1_000, cogs: 600, grossProfit: 400 });
    // COGS Darwin dibagi sebanding termin: 1.500 × 800 / 2.000 = 600.
    expect(q2.rows.find((r) => r.name === "Darwin")).toMatchObject({ wonAmount: 2_000, revenue: 800, cogs: 600, grossProfit: 200 });
    expect(q2.total).toMatchObject({ wonAmount: 3_500, revenue: 1_800, cogs: 1_200, grossProfit: 600 });
    // Belum di-invoice: Win Rp 500 milik Sinta + termin 2027 milik Darwin.
    const pendingInvoice = {
      count: 2,
      amount: 1_700,
      years: [
        { year: 2026, count: 1, amount: 500, months: [{ month: 6, count: 1, amount: 500 }] },
        { year: 2027, count: 1, amount: 1_200, months: [{ month: 3, count: 1, amount: 1_200 }] },
      ],
    };
    expect(q2.pendingInvoice).toEqual(pendingInvoice);
    // Keadaan saat ini: tidak mengikuti periode, tetapi mengikuti sales yang dipilih.
    expect((await salesReport(testDb, darwin, 2026, { kind: "quarter", quarter: 1 })).pendingInvoice).toEqual(pendingInvoice);
    expect((await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.sinta])).pendingInvoice).toEqual({ count: 1, amount: 500, years: [pendingInvoice.years[0]] });
    expect(q2.closedDeals.find((d) => d.id === c.id)).toMatchObject({
      amount: 2_000,
      byDueYear: [
        { year: 2026, amount: 800 },
        { year: 2027, amount: 1_200 },
      ],
      invoiceProgress: { done: 1, total: 2 },
    });
    expect(q2.closedDeals.find((d) => d.status === "LOST")).toMatchObject({ cogs: null, grossProfit: null, byDueYear: [], invoiceProgress: null });
    // Rincian asal revenue (2026-12-10): jumlahnya = revenue total & per sales.
    expect(q2.revenueItems.map((item) => [item.date, item.ownerName, item.itemName, item.termLabel, item.revenue, item.cogs])).toEqual([
      ["2026-06-30", "Darwin", "Paket", "Termin 1/2", 800, 600],
      ["2026-05-15", "Sinta Lestari", "Paket", "Bayar penuh", 1_000, 600],
    ]);
    // Rincian barang setiap penjualan.
    expect(q2.closedDeals.find((d) => d.id === a.id)).toMatchObject({ ownerId: u.sinta, items: [{ name: "Paket", typeLabel: "Lainnya", vendor: "PT Vendor", quantity: 1, total: 1_000, cogs: 600 }] });
    expect(q2.byProcess).toEqual([{ process: "NEW_CUSTOMER", wonCount: 3, wonAmount: 3_500, lostCount: 1 }]);
    expect(q2.vendorCogs).toEqual([
      { name: "PT Vendor", cogs: 600 },
      { name: null, cogs: 600 },
    ]);
    expect(q2.customerRevenue).toEqual([{ name: "PT Contoh Pelanggan", revenue: 1_800 }]);
    expect(q2.brands).toEqual([{ name: null, revenue: 1_800, cogs: 1_200, grossProfit: 600 }]);
    expect(q2.revenueByYear).toEqual([{ year: 2026, revenue: 1_800, cogs: 1_200, grossProfit: 600 }]);

    // Termin Maret 2027 belum di-invoice → belum ada revenue 2027.
    const y2027 = await salesReport(testDb, darwin, 2027, { kind: "year" }, [u.darwin]);
    expect(y2027.total).toMatchObject({ revenue: 0, cogs: 0 });
  });

  it("target GP terpisah dari target revenue; grafik GP per kuartal (2026-12-21)", async () => {
    const darwin = await actor("darwin");
    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: 400, quarters: quarters(), gpYearly: 100, gpQuarters: quarters({ 1: 40 }) }));
    const sold = await opportunity("sinta", 150, { status: "WON", date: "2026-03-10" }, "PROPOSAL", 90);
    await invoice(sold.id, "2026-03-15");

    const [own] = await listTargets(testDb, await actor("sinta"), 2026);
    expect(own).toMatchObject({ targets: { yearly: 400 }, gpTargets: { yearly: 100, quarters: [40, null, null, null] } });
    const report = await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.sinta]);
    expect(report.rows[0]).toMatchObject({ target: 400, achievement: 38, gpTarget: 100, gpAchievement: 60 }); // pencapaian revenue tetap dari target revenue
    expect((await salesReport(testDb, darwin, 2026, { kind: "quarter", quarter: 1 }, [u.sinta])).rows[0]).toMatchObject({ gpTarget: 40, gpAchievement: 150 });
    // Total tim: GP Darwin (tanpa target GP) tidak ikut dihitung di pencapaian GP.
    const other = await opportunity("darwin", 500, { status: "WON", date: "2026-03-10" }, "PROPOSAL", 100);
    await invoice(other.id, "2026-03-15");
    expect((await salesReport(testDb, darwin, 2026, { kind: "year" })).total).toMatchObject({ grossProfit: 460, gpTarget: 100, gpAchievement: 60 });
    expect(report.quarterly[0].points.map((p) => [p.revenue, p.target, p.grossProfit, p.gpTarget])).toEqual([
      [150, 100, 60, 40],
      [0, 100, 0, 25],
      [0, 100, 0, 25],
      [0, 100, 0, 25],
    ]);
    expect(report.quarterly[0]).toMatchObject({ yearTarget: 400, yearGpTarget: 100 });
    // Target GP dikosongkan → terhapus, target revenue tetap.
    await saveTargets(testDb, darwin, u.sinta, 2026, targetInput({ yearly: 400, quarters: quarters() }));
    expect((await salesReport(testDb, darwin, 2026, { kind: "year" }, [u.sinta])).total).toMatchObject({ target: 400, gpTarget: null, gpAchievement: null });
    expect(await testDb.salesTarget.findMany({ where: { userId: u.sinta }, select: { kind: true, quarter: true } })).toEqual([{ kind: "REVENUE", quarter: 0 }]);
  });

  it("rekap per brand: beda huruf besar/kecil digabung; brand kosong di opportunity dibaca dari Database Item (2026-12-21)", async () => {
    const darwin = await actor("darwin");
    const sell = async (amount: number, cost: number, item: Record<string, unknown>) => invoice((await opportunity("sinta", amount, { status: "WON", date: "2026-05-10" }, "PROPOSAL", cost, item)).id, "2026-05-15");
    await sell(600, 400, { description: "Switch", brand: "Cisco" });
    await sell(300, 100, { description: "Router", brand: "cisco" });
    await sell(100, 50, { description: "Kabel" });
    await testDb.salesCatalogItem.updateMany({ where: { name: "Kabel" }, data: { brand: "Belden" } });

    const report = await salesReport(testDb, darwin, 2026, { kind: "year" });
    expect(report.brands.map((b) => [b.name?.toLowerCase(), b.revenue, b.cogs, b.grossProfit])).toEqual([
      ["cisco", 900, 500, 400],
      ["belden", 100, 50, 50],
    ]);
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
    expect(y2026.revenueByYear).toEqual([{ year: 2026, revenue: 800, cogs: 1_500, grossProfit: -700 }]);
  });
});
