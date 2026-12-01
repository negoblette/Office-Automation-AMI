import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { saveActivity } from "@/lib/services/sales-activity";
import { saveOpportunity, setOpportunityStatus } from "@/lib/services/sales-opportunity";
import { effectiveTarget, listTargets, pipelineByStage, salesReport, saveTargets } from "@/lib/services/sales-report";
import { opportunityStatusSchema, salesActivitySchema, salesOpportunitySchema, salesTargetSchema } from "@/lib/validators/sales";
import { testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
const months = (values: Record<number, number> = {}) => Array.from({ length: 12 }, (_, i) => values[i + 1] ?? null);

/** Opportunity milik `owner` senilai `amount`, lalu ditutup Win/Lost di `closedDate` (bila diisi). */
async function opportunity(ownerKey: string, amount: number, close?: { status: "WON" | "LOST"; date: string }, stage = "PROSPECT") {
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
      expectedCloseDate: "2026-12-31",
      items: [{ description: "Paket", quantity: 1, unitPrice: amount }],
      terms: [],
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

    const year = await salesReport(testDb, darwin, 2026, 0);
    const sinta = year.rows.find((r) => r.name === "Sinta Lestari")!;
    expect(sinta).toMatchObject({ target: 400, wonAmount: 200, wonCount: 2, lostCount: 1, winRate: 67, achievement: 50, pendingAmount: 100, weightedAmount: 60, activitiesDone: 1 });
    // Pencapaian tim hanya dari sales bertarget (Darwin tanpa target tidak ikut): 200 / 400.
    expect(year.total).toMatchObject({ target: 400, wonAmount: 500, wonCount: 3, lostCount: 1, winRate: 75, achievement: 50 });

    const march = await salesReport(testDb, darwin, 2026, 3);
    expect(march.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 200, targetDerived: false, wonAmount: 150, achievement: 75, winRate: 50 });
    expect(march.lostReasons).toEqual([{ reason: "Harga tidak masuk", count: 1 }]);
    const july = await salesReport(testDb, darwin, 2026, 7);
    expect(july.rows.find((r) => r.name === "Sinta Lestari")).toMatchObject({ target: 33, targetDerived: true, wonAmount: 50 });

    // Grafik bulanan untuk satu sales.
    const focused = await salesReport(testDb, darwin, 2026, 0, u.sinta);
    expect(focused.monthly[2]).toEqual({ month: 3, wonAmount: 150, wonCount: 1, target: 200 });
    expect(focused.monthly[6]).toMatchObject({ month: 7, wonAmount: 50, target: 33 });
    expect((await salesReport(testDb, darwin, 2026, 0)).monthly[2].wonAmount).toBe(450);
  });

  it("staf hanya melihat barisnya sendiri; pipeline per stage dari opportunity Pending yang terlihat", async () => {
    await opportunity("sinta", 100, undefined, "PROPOSAL");
    await opportunity("sinta", 40, undefined, "PROPOSAL");
    await opportunity("darwin", 500, undefined, "NEGOTIATION");
    const sinta = await actor("sinta");

    const report = await salesReport(testDb, sinta, 2026, 0, u.darwin);
    expect(report.rows.map((r) => r.name)).toEqual(["Sinta Lestari"]);
    expect(report.seesAll).toBe(false);
    expect(report.focusUserId).toBeNull(); // tidak boleh mengintip sales lain

    const stages = await pipelineByStage(testDb, sinta);
    expect(stages.find((s) => s.stage === "PROPOSAL")).toEqual({ stage: "PROPOSAL", count: 2, amount: 140, weighted: 84 });
    expect(stages.find((s) => s.stage === "NEGOTIATION")?.count).toBe(0);
    expect((await pipelineByStage(testDb, await actor("darwin"))).find((s) => s.stage === "NEGOTIATION")).toMatchObject({ count: 1, amount: 500, weighted: 400 });
  });
});
