import { describe, expect, it } from "vitest";
import { amountByDueMonth, billingUnits, formatPercent, grossProfitPercent, revenueRecognition, sharePercent, termCogsSplit } from "@/lib/sales";
import { salesOpportunitySchema } from "@/lib/validators/sales";
import { salesItem } from "@/test/sales";

describe("% GP (2026-12-10)", () => {
  it("GP ÷ total, satu desimal, boleh minus; total 0 = null", () => {
    expect([grossProfitPercent(400, 1_000), grossProfitPercent(600, 1_800), grossProfitPercent(-700, 800), grossProfitPercent(0, 0)]).toEqual([40, 33.3, -87.5, null]);
    expect([formatPercent(33.3), formatPercent(null)]).toEqual(["33,3%", "—"]);
  });
});

describe("Laporan Sales (2026-12-21)", () => {
  it("% Distribution = bagian ÷ total, satu desimal; total 0 = null", () => {
    expect([sharePercent(1, 3), sharePercent(5, 5), sharePercent(0, 10), sharePercent(0, 0)]).toEqual([33.3, 100, 0, null]);
  });

  it("tagihan per tahun lalu per bulan jatuh tempo, urut; tanpa tanggal di akhir", () => {
    const units = [
      { dueDate: null, amount: 5 },
      { dueDate: "2027-01-31", amount: 100 },
      { dueDate: "2026-12-01", amount: 20 },
      { dueDate: "2026-03-10", amount: 30 },
      { dueDate: "2026-12-31", amount: 40 },
    ];
    expect(amountByDueMonth(units)).toEqual([
      {
        year: 2026,
        count: 3,
        amount: 90,
        months: [
          { month: 3, count: 1, amount: 30 },
          { month: 12, count: 2, amount: 60 },
        ],
      },
      { year: 2027, count: 1, amount: 100, months: [{ month: 1, count: 1, amount: 100 }] },
      { year: null, count: 1, amount: 5, months: [] },
    ]);
    expect(amountByDueMonth([])).toEqual([]);
  });
});

describe("COGS per termin (2026-12-04)", () => {
  it("kosong = dibagi sebanding nominal; sisa pembulatan di termin kosong terakhir", () => {
    expect(termCogsSplit(1_000, [{ amount: 300 }, { amount: 300 }, { amount: 400 }])).toEqual([300, 300, 400]);
    expect(termCogsSplit(100, [{ amount: 1 }, { amount: 1 }, { amount: 1 }])).toEqual([33, 33, 34]);
  });

  it("COGS yang diisi dipakai apa adanya, sisanya dibagi ke termin kosong", () => {
    // Vendor minta bayar penuh di muka: termin 1 = seluruh COGS, termin lain 0.
    expect(termCogsSplit(99_000, [{ amount: 75_000, cogs: 99_000 }, { amount: 75_000, cogs: 0 }])).toEqual([99_000, 0]);
    expect(termCogsSplit(1_000, [{ amount: 500, cogs: 800 }, { amount: 300, cogs: null }, { amount: 200, cogs: "" }])).toEqual([800, 120, 80]);
  });

  it("billingUnits & revenueRecognition memakai COGS termin", () => {
    const units = billingUnits({
      quantity: 1,
      unitPrice: 150,
      unitCost: 99,
      invoicedAt: null,
      terms: [
        { dueDate: "2026-12-04", amount: 75, cogs: 99, invoicedAt: "2026-12-04" },
        { dueDate: "2027-01-05", amount: 75, cogs: 0, invoicedAt: null },
      ],
    });
    expect(units.map((u) => u.cogs)).toEqual([99, 0]);
    expect(revenueRecognition(units)).toEqual([{ date: "2026-12-04", revenue: 75, cogs: 99 }]);
  });

  it("validasi: COGS termin butuh harga beli, tidak boleh melebihi COGS item, dan bila semua diisi totalnya = COGS item", () => {
    const parse = (unitCost: unknown, cogs: unknown[]) =>
      salesOpportunitySchema.safeParse({
        name: "Router",
        customerId: "c1",
        stage: "PROSPECT",
        salesProcess: "NEW_CUSTOMER",
        expectedCloseDate: "2026-12-31",
        items: [
          salesItem({
            unitPrice: 150,
            unitCost,
            paymentMode: "INSTALLMENT",
            installments: cogs.map((value) => ({ dueDate: "", amount: 75, cogs: value, note: "" })),
          }),
        ],
      });
    const message = (result: ReturnType<typeof parse>) => (result.success ? null : result.error.issues.map((i) => i.message).join(" | "));
    expect(parse(99, [99, 0]).success).toBe(true);
    expect(parse(99, [50, ""]).success).toBe(true);
    expect(parse(99, ["", ""]).success).toBe(true);
    expect(message(parse("", [10, ""]))).toContain("Isi harga beli dulu");
    expect(message(parse(99, [80, 30]))).toContain("melebihi COGS item");
    expect(message(parse(99, [50, 40]))).toContain("harus sama dengan COGS item");
    // Simpan: COGS termin ikut, 0 tetap 0 (bukan kosong).
    const ok = parse(99, [99, 0]);
    expect(ok.success && ok.data.items[0].installments.map((t) => t.cogs)).toEqual([99, 0]);
  });
});
