import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { opportunityTotal, weightedAmount, winProbability } from "@/lib/sales";
import { ServiceError } from "@/lib/services/errors";
import { saveContact } from "@/lib/services/sales-contact";
import {
  changeOpportunityStage,
  deleteOpportunity,
  getOpportunity,
  listOpportunities,
  opportunityFormOptions,
  saveOpportunity,
  setOpportunityStatus,
  summarizeOpportunities,
} from "@/lib/services/sales-opportunity";
import { opportunityStatusSchema, salesContactSchema, salesOpportunitySchema } from "@/lib/validators/sales";
import { createTestEmployee, testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
const actor = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { id: true, role: true, employeeId: true } });
const actorById = async (id: string) => testDb.user.findUniqueOrThrow({ where: { id }, select: { id: true, role: true, employeeId: true } });

/** 2 × Rp 50.000.000 + 10 × Rp 1.500.000 = Rp 115.000.000. */
const input = (values: Record<string, unknown> = {}) =>
  salesOpportunitySchema.parse({
    name: "Pengadaan Server 2027",
    customerId,
    contactId: "",
    ownerId: "",
    stage: "PROSPECT",
    expectedCloseDate: "2027-03-31",
    notes: "",
    items: [
      { description: "Server rack 2U", quantity: "2", unitPrice: 50_000_000 },
      { description: "Lisensi tahunan", quantity: 10, unitPrice: "1.500.000" },
    ],
    terms: [],
    ...values,
  });

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Opportunity Portal Sales (Tahap 3, 2026-12-01)", () => {
  it("nilai = Σ qty × harga dihitung server; nomor OPP; riwayat awal dicatat", async () => {
    const sinta = await actor("sinta");
    const saved = await saveOpportunity(testDb, sinta, null, input());
    expect(Number(saved.amount)).toBe(115_000_000);
    expect(saved.number).toMatch(/^OPP\/\d{4}\/\d{2}\/0001$/);
    expect(saved.ownerId).toBe(sinta.id);

    const detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.items.map((i) => i.total)).toEqual([100_000_000, 15_000_000]);
    expect(detail.probability).toBe(10);
    expect(detail.weighted).toBe(11_500_000);
    expect(detail.history).toHaveLength(1);
    expect(detail.history[0]).toMatchObject({ stage: "PROSPECT", status: "PENDING", note: "Opportunity dibuat" });
  });

  it("win rate naik setiap stage; Win 100%, Lost 0%", () => {
    expect(["PROSPECT", "QUALIFICATION", "PRESENTATION", "PROPOSAL", "NEGOTIATION"].map((s) => winProbability(s as never, "PENDING"))).toEqual([10, 25, 40, 60, 80]);
    expect(winProbability("PROSPECT", "WON")).toBe(100);
    expect(winProbability("NEGOTIATION", "LOST")).toBe(0);
    expect(weightedAmount(1_000_000, "PROPOSAL", "PENDING")).toBe(600_000);
    expect(opportunityTotal([{ quantity: "3", unitPrice: 1000 }, { quantity: "", unitPrice: 5 }])).toBe(3000);
  });

  it("termin per tahun / kuartal: total harus sama dengan nilai, periode tidak boleh ganda atau dicampur", () => {
    const base = { name: "Multi year", customerId: "c", stage: "PROSPECT", expectedCloseDate: "2027-01-31", items: [{ description: "Kontrak", quantity: 1, unitPrice: 300 }] };
    // Multi year per tahun.
    expect(salesOpportunitySchema.safeParse({ ...base, terms: [{ year: 2027, period: "FULL", amount: 100 }, { year: 2028, period: "FULL", amount: 200 }] }).success).toBe(true);
    // Bertahap per kuartal, nominal berbeda.
    expect(
      salesOpportunitySchema.safeParse({
        ...base,
        terms: [
          { year: 2027, period: "Q1", amount: 50 },
          { year: 2027, period: "Q2", amount: 100 },
          { year: 2027, period: "Q4", amount: 150 },
        ],
      }).success,
    ).toBe(true);

    const mismatch = salesOpportunitySchema.safeParse({ ...base, terms: [{ year: 2027, period: "FULL", amount: 100 }] });
    expect(mismatch.success).toBe(false);
    expect(mismatch.error!.issues[0].message).toContain("harus sama dengan nilai opportunity");

    const duplicate = salesOpportunitySchema.safeParse({ ...base, terms: [{ year: 2027, period: "Q1", amount: 150 }, { year: 2027, period: "Q1", amount: 150 }] });
    expect(duplicate.error!.issues.some((i) => i.message === "Periode ini sudah ada di baris lain")).toBe(true);

    const mixed = salesOpportunitySchema.safeParse({ ...base, terms: [{ year: 2027, period: "FULL", amount: 150 }, { year: 2027, period: "Q2", amount: 150 }] });
    expect(mixed.error!.issues.some((i) => i.message.includes("sudah dibagi per kuartal"))).toBe(true);

    expect(salesOpportunitySchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(salesOpportunitySchema.safeParse({ ...base, items: [{ description: "X barang", quantity: "0", unitPrice: 5 }], terms: [] }).success).toBe(false);
  });

  it("termin tersimpan urut per tahun lalu kuartal; ubah mengganti item & termin", async () => {
    const sinta = await actor("sinta");
    const saved = await saveOpportunity(
      testDb,
      sinta,
      null,
      input({
        terms: [
          { year: 2028, period: "FULL", amount: 15_000_000 },
          { year: 2027, period: "Q3", amount: 60_000_000 },
          { year: 2027, period: "Q1", amount: 40_000_000 },
        ],
      }),
    );
    let detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.terms.map((t) => [t.year, t.quarter, t.amount])).toEqual([
      [2027, 1, 40_000_000],
      [2027, 3, 60_000_000],
      [2028, null, 15_000_000],
    ]);

    await saveOpportunity(testDb, sinta, saved.id, input({ items: [{ description: "Server rack 2U", quantity: 1, unitPrice: 80_000_000 }], terms: [] }));
    detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.amount).toBe(80_000_000);
    expect(detail.items).toHaveLength(1);
    expect(detail.terms).toEqual([]);
    expect(await testDb.salesPaymentTerm.count()).toBe(0);
  });

  it("pindah stage, Win, Lost (alasan wajib), buka lagi — tercatat di riwayat; stage terkunci setelah Win/Lost", async () => {
    const sinta = await actor("sinta");
    const { id } = await saveOpportunity(testDb, sinta, null, input());

    await changeOpportunityStage(testDb, sinta, id, "PROPOSAL");
    await setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2026-11-30", note: "PO diterima" }));
    let detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail).toMatchObject({ status: "WON", stage: "PROPOSAL", probability: 100, closedDate: "2026-11-30" });

    await expect(changeOpportunityStage(testDb, sinta, id, "NEGOTIATION")).rejects.toThrow("hanya bisa diubah selama status Pending");
    await expect(saveOpportunity(testDb, sinta, id, input({ stage: "NEGOTIATION" }))).rejects.toThrow("Buka lagi opportunity ini dulu");
    // Data lain tetap bisa dikoreksi tanpa mengubah stage.
    await expect(saveOpportunity(testDb, sinta, id, input({ stage: "PROPOSAL", name: "Pengadaan Server 2027 (revisi)" }))).resolves.toBeTruthy();

    await setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "PENDING" }));
    expect(opportunityStatusSchema.safeParse({ status: "LOST", closedDate: "2026-11-30", lostReason: "" }).success).toBe(false);
    await setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "LOST", closedDate: "2026-11-30", lostReason: "Kalah dari kompetitor" }));
    detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail).toMatchObject({ status: "LOST", probability: 0, lostReason: "Kalah dari kompetitor" });
    expect(detail.history.map((h) => [h.status, h.stage, h.note])).toEqual([
      ["LOST", "PROPOSAL", "Kalah dari kompetitor"],
      ["PENDING", "PROPOSAL", "Dibuka lagi"],
      ["WON", "PROPOSAL", "PO diterima"],
      ["PENDING", "PROPOSAL", null],
      ["PENDING", "PROSPECT", "Opportunity dibuat"],
    ]);

    await expect(
      setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "LOST", closedDate: "2026-11-30", lostReason: "Harga tidak masuk" })),
    ).rejects.toThrow("Opportunity sudah berstatus Lost");
  });

  it("tanggal closing tidak boleh di masa depan", async () => {
    const sinta = await actor("sinta");
    const { id } = await saveOpportunity(testDb, sinta, null, input());
    await expect(setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2999-01-01" }))).rejects.toThrow(
      "Tanggal closing tidak boleh di masa depan",
    );
  });

  it("hak lihat: staf hanya miliknya, Kepala Divisi Sales & Admin semua; Kepala Divisi bisa memilih pemilik", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    const other = await createTestEmployee({ fullName: "Rina Sales", email: "rina@artha-mitra.local", division: "SALES" });
    const rina = await actorById(other.userId);

    const mine = await saveOpportunity(testDb, sinta, null, input());
    await saveOpportunity(testDb, darwin, null, input({ name: "Upgrade Jaringan", ownerId: rina.id }));

    expect((await listOpportunities(testDb, sinta)).map((o) => o.name)).toEqual(["Pengadaan Server 2027"]);
    expect((await listOpportunities(testDb, rina)).map((o) => o.name)).toEqual(["Upgrade Jaringan"]);
    expect(await listOpportunities(testDb, darwin)).toHaveLength(2);
    expect(await listOpportunities(testDb, await actor("ika"))).toHaveLength(2);
    expect(await getOpportunity(testDb, rina, mine.id)).toBeNull();
    await expect(deleteOpportunity(testDb, rina, mine.id)).rejects.toThrow("Opportunity tidak ditemukan");
    await expect(changeOpportunityStage(testDb, rina, mine.id, "PROPOSAL")).rejects.toThrow("Opportunity tidak ditemukan");

    const error = await saveOpportunity(testDb, darwin, null, input({ ownerId: u.andi })).catch((e: unknown) => e);
    expect((error as ServiceError).field).toBe("ownerId");
  });

  it("contact harus dari customer yang sama dan terlihat oleh sales tersebut", async () => {
    const sinta = await actor("sinta");
    const darwin = await actor("darwin");
    const otherCustomer = await testDb.customer.create({ data: { name: "PT Lain" } });
    const contact = await saveContact(testDb, sinta, null, salesContactSchema.parse({ customerId, fullName: "Budi" }));
    const wrongCustomer = await saveContact(testDb, sinta, null, salesContactSchema.parse({ customerId: otherCustomer.id, fullName: "Citra" }));
    const darwinContact = await saveContact(testDb, darwin, null, salesContactSchema.parse({ customerId, fullName: "Dedi", ownerId: darwin.id }));

    await expect(saveOpportunity(testDb, sinta, null, input({ contactId: contact.id }))).resolves.toBeTruthy();
    await expect(saveOpportunity(testDb, sinta, null, input({ contactId: wrongCustomer.id }))).rejects.toThrow("Contact ini bukan dari PT Contoh Pelanggan");
    await expect(saveOpportunity(testDb, sinta, null, input({ contactId: darwinContact.id }))).rejects.toThrow("Contact tidak ditemukan");

    const options = await opportunityFormOptions(testDb, sinta);
    expect(options.contacts.map((c) => c.label).sort()).toEqual(["Budi", "Citra"]);
    expect(options.owners).toBeUndefined();
    expect((await opportunityFormOptions(testDb, darwin)).owners?.map((o) => o.label)).toEqual(["Darwin", "Sinta Lestari"]);
    expect(await listOpportunities(testDb, sinta, { contactId: contact.id })).toHaveLength(1);
  });

  it("ringkasan: pipeline Pending, forecast tertimbang, Win tahun ini & persentase keberhasilan", async () => {
    const sinta = await actor("sinta");
    const a = await saveOpportunity(testDb, sinta, null, input({ stage: "PROPOSAL" })); // 115 jt, 60%
    const b = await saveOpportunity(testDb, sinta, null, input({ name: "Opportunity B" }));
    const c = await saveOpportunity(testDb, sinta, null, input({ name: "Opportunity C" }));
    await saveOpportunity(testDb, sinta, null, input({ name: "Opportunity D" })); // 115 jt, 10%
    await setOpportunityStatus(testDb, sinta, b.id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2026-06-01" }));
    await setOpportunityStatus(testDb, sinta, c.id, opportunityStatusSchema.parse({ status: "LOST", closedDate: "2026-06-02", lostReason: "Harga tidak masuk" }));

    const summary = summarizeOpportunities(await listOpportunities(testDb, sinta), 2026);
    expect(summary).toEqual({
      pendingCount: 2,
      pendingAmount: 230_000_000,
      weightedAmount: 69_000_000 + 11_500_000,
      wonCount: 1,
      wonAmount: 115_000_000,
      lostCount: 1,
      winRate: 50,
    });
    expect(summarizeOpportunities(await listOpportunities(testDb, sinta), 2025).winRate).toBeNull();

    await deleteOpportunity(testDb, sinta, a.id);
    expect(await listOpportunities(testDb, sinta)).toHaveLength(3);
    const audits = await testDb.auditLog.findMany({ where: { entity: "SalesOpportunity", entityId: a.id } });
    expect(audits.map((x) => x.action).sort()).toEqual(["CREATE", "DELETE"]);
  });
});
