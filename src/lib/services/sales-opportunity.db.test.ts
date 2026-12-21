import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { itemCategoryLabel, opportunityTotal, paymentSchedule, weightedAmount, winProbability } from "@/lib/sales";
import { ServiceError } from "@/lib/services/errors";
import { saveContact } from "@/lib/services/sales-contact";
import {
  changeOpportunityStage,
  deleteOpportunity,
  getOpportunity,
  listOpportunities,
  opportunityFormOptions,
  saveOpportunity,
  listInvoiceUnits,
  setInvoiceUnit,
  setOpportunityStatus,
  summarizeOpportunities,
} from "@/lib/services/sales-opportunity";
import { invoiceUnitSchema, opportunityStatusSchema, salesContactSchema, salesOpportunitySchema } from "@/lib/validators/sales";
import { createTestEmployee, testDb } from "@/test/db";
import { salesItem } from "@/test/sales";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
let customerId: string;
let vendorId: string;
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
    salesProcess: "NEW_CUSTOMER",
    expectedCloseDate: "2027-03-31",
    notes: "",
    items: [
      salesItem({ description: "Server rack 2U", category: "HARDWARE", hardwareType: "Server", vendorId, sku: "SRV-2U", quantity: "2", unitPrice: 50_000_000, unitCost: 40_000_000, fullDueDate: "2027-01-31" }),
      salesItem({ description: "Lisensi tahunan", category: "LICENSE", licenseTerm: "YEARLY", quantity: 10, unitPrice: "1.500.000", fullDueDate: "2027-01-31" }),
    ],
    ...values,
  });

beforeEach(async () => {
  u = await resetAndSeed();
  customerId = (await testDb.customer.create({ data: { name: "PT Contoh Pelanggan" } })).id;
  // Vendor dari master Customer & Project (2026-12-04); belum berlabel distributor/vendor/principal.
  vendorId = (await testDb.customer.create({ data: { name: "PT Distribusi" } })).id;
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

  it("item: jenis & rinciannya, vendor, harga beli (COGS); item opsional; nama tampil \"Customer - Nama\"", async () => {
    const sinta = await actor("sinta");
    const saved = await saveOpportunity(testDb, sinta, null, input());
    const detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.title).toBe("PT Contoh Pelanggan - Pengadaan Server 2027");
    expect(detail.items.map((i) => [itemCategoryLabel(i), i.vendor?.name ?? null, i.sku, i.cogs])).toEqual([
      ["Hardware · Server", "PT Distribusi", "SRV-2U", 80_000_000],
      ["Non Hardware · Subscription", null, null, null],
    ]);
    // Dipilih sebagai vendor → diberi label Vendor; customer opportunity tetap berlabel Customer.
    expect((await testDb.customer.findUniqueOrThrow({ where: { id: vendorId } })).roles).toEqual(["CUSTOMER", "VENDOR"]);
    expect((await testDb.customer.findUniqueOrThrow({ where: { id: customerId } })).roles).toEqual(["CUSTOMER"]);
    expect(detail.cogs).toBe(80_000_000);

    expect(itemCategoryLabel({ category: "LICENSE", licenseTerm: "LIFETIME" })).toBe("Non Hardware · Perpetual");
    expect(itemCategoryLabel({ category: "WARRANTY" })).toBe("Non Hardware · Principal Warranty");
    expect(itemCategoryLabel({ category: "SERVICE", serviceProvider: "LOCAL_AMI" })).toBe("Services · Internal");
    // Non Hardware & Services wajib dipilih rinciannya; rincian jenis lain dikosongkan.
    const item = (values: Record<string, unknown>) => salesOpportunitySchema.safeParse({ ...input(), items: [salesItem(values)] });
    expect(item({ category: "LICENSE" }).success).toBe(false);
    expect(item({ category: "SERVICE" }).success).toBe(false);
    const service = item({ category: "SERVICE", serviceProvider: "EXTERNAL_AMI", licenseTerm: "LIFETIME", hardwareType: "Server" });
    expect(service.data?.items[0]).toMatchObject({ serviceProvider: "EXTERNAL_AMI", licenseTerm: null, hardwareType: null });
    expect(item({ quantity: "0" }).success).toBe(false);

    // Tanpa item boleh → nilai Rp 0.
    const empty = await saveOpportunity(testDb, sinta, null, input({ name: "Masih penjajakan", items: [] }));
    expect(Number(empty.amount)).toBe(0);

    const options = await opportunityFormOptions(testDb, sinta);
    // Vendor berlabel distributor/vendor/principal di atas, lalu perusahaan lain; label ikut tampil.
    expect(options.vendors.map((v) => v.label)).toEqual(["PT Distribusi · Customer, Vendor", "PT Contoh Pelanggan · Customer"]);
    const missingVendor = await saveOpportunity(testDb, sinta, null, input({ items: [salesItem({ vendorId: "tidak-ada" })] })).catch((e: unknown) => e);
    expect((missingVendor as Error).message).toBe("Vendor tidak ditemukan");
    expect(options.hardwareTypes).toContain("Server");
  });

  it("termin per item: bayar penuh (tanggal opsional) atau cicil dengan tanggal bebas, total cicilan = nilai item", async () => {
    const sinta = await actor("sinta");
    const cicil = (installments: unknown[]) =>
      salesItem({ description: "Kontrak support", quantity: 1, unitPrice: 300, paymentMode: "INSTALLMENT", installments });
    const parse = (items: unknown[]) => salesOpportunitySchema.safeParse({ ...input(), items });

    expect(parse([cicil([{ dueDate: "2027-01-15", amount: 100 }, { dueDate: "2027-06-20", amount: 200 }])]).success).toBe(true);
    const mismatch = parse([cicil([{ dueDate: "2027-01-15", amount: 100 }])]);
    expect(mismatch.error!.issues[0].message).toContain("harus sama dengan nilai item");
    expect(parse([cicil([])]).success).toBe(true); // cicil tanpa termin = belum dijadwalkan (2026-12-04)

    const saved = await saveOpportunity(
      testDb,
      sinta,
      null,
      input({
        items: [
          salesItem({ description: "Server", quantity: 1, unitPrice: 500, paymentMode: "FULL", fullDueDate: "2027-02-01" }),
          cicil([
            { dueDate: "2027-09-30", amount: 200, note: "Pelunasan" },
            { dueDate: "2027-03-31", amount: 100, note: "DP" },
          ]),
          salesItem({ description: "Kabel", quantity: 2, unitPrice: 50 }), // bayar penuh tanpa tanggal
        ],
      }),
    );
    let detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.amount).toBe(900);
    expect(detail.items.map((i) => i.terms.map((t) => [t.dueDate, t.amount, t.note]))).toEqual([
      [["2027-02-01", 500, null]],
      [
        ["2027-03-31", 100, "DP"],
        ["2027-09-30", 200, "Pelunasan"],
      ],
      [],
    ]);
    const schedule = paymentSchedule(
      detail.items.map((i) => ({ ...i, fullDueDate: i.paymentMode === "FULL" ? (i.terms[0]?.dueDate ?? null) : null, installments: i.terms })),
    );
    expect(schedule.entries.map((e) => [e.dueDate, e.itemLabel, e.amount])).toEqual([
      ["2027-02-01", "Server", 500],
      ["2027-03-31", "Kontrak support", 100],
      ["2027-09-30", "Kontrak support", 200],
    ]);
    expect(schedule.unscheduled).toBe(100);

    // Ubah: item & termin ditulis ulang.
    await saveOpportunity(testDb, sinta, saved.id, input({ items: [salesItem({ description: "Server", quantity: 1, unitPrice: 800 })] }));
    detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.amount).toBe(800);
    expect(detail.items).toHaveLength(1);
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

  it("pembayaran opsional (belum diatur / cicil tanpa tanggal) & nomor SO (2026-12-04)", async () => {
    const sinta = await actor("sinta");
    const saved = await saveOpportunity(
      testDb,
      sinta,
      null,
      input({
        salesOrderNo: "SO-2026-001",
        items: [
          salesItem({ description: "Belum diatur", unitPrice: 300, paymentMode: "" }),
          salesItem({ description: "Cicil", unitPrice: 300, paymentMode: "INSTALLMENT", installments: [{ dueDate: "", amount: 100 }, { dueDate: "2027-05-01", amount: 200 }] }),
          salesItem({ description: "Cicil kosong", unitPrice: 50, paymentMode: "INSTALLMENT", installments: [] }),
        ],
      }),
    );
    const detail = (await getOpportunity(testDb, sinta, saved.id))!;
    expect(detail.salesOrderNo).toBe("SO-2026-001");
    expect(detail.items.map((i) => [i.paymentMode, i.terms.map((t) => [t.dueDate, t.amount])])).toEqual([
      [null, []],
      ["INSTALLMENT", [["2027-05-01", 200], [null, 100]]],
      ["INSTALLMENT", []],
    ]);
  });

  it("sales process wajib dipilih dan tersimpan", async () => {
    expect(() => input({ salesProcess: "" })).toThrow("Sales process wajib dipilih");
    const sinta = await actor("sinta");
    const { id } = await saveOpportunity(testDb, sinta, null, input({ salesProcess: "RENEWAL" }));
    expect((await getOpportunity(testDb, sinta, id))!.salesProcess).toBe("RENEWAL");
  });

  it("Pending Invoice per termin: hanya Win; tanggal ≤ hari ini; tanda bertahan saat diubah; terkunci sampai dibatalkan", async () => {
    const sinta = await actor("sinta");
    const items = (firstTerm = 40, secondTerm = 60) => [
      salesItem({ description: "Lisensi 2 tahun", unitPrice: 100, paymentMode: "INSTALLMENT", installments: [{ dueDate: "2026-11-25", amount: firstTerm, note: "Tahun 1" }, { dueDate: "2027-06-01", amount: secondTerm, note: "" }] }),
      salesItem({ description: "Instalasi", unitPrice: 15, paymentMode: "" }),
    ];
    const { id } = await saveOpportunity(testDb, sinta, null, input({ items: items() }));
    expect(await listInvoiceUnits(testDb, sinta)).toEqual([]);
    const termIds = (await testDb.salesPaymentTerm.findMany({ where: { opportunityId: id }, orderBy: { dueDate: "asc" }, select: { id: true } })).map((t) => t.id);
    const mark = (unit: { kind: string; id: string }, invoiceDate?: string) =>
      setInvoiceUnit(testDb, sinta, invoiceUnitSchema.parse(invoiceDate ? { ...unit, invoiced: true, invoiceDate } : { ...unit, invoiced: false }));
    await expect(mark({ kind: "term", id: termIds[0] }, "2026-11-30")).rejects.toThrow("Hanya tagihan opportunity Win");

    // Data lama: Win sebelum 2026-12-10 boleh punya item tanpa termin (sekarang ditolak `requireWinPayments`), jadi ditulis langsung.
    await testDb.salesOpportunity.update({ where: { id }, data: { status: "WON", closedDate: new Date("2026-11-20T00:00:00Z") } });
    const units = await listInvoiceUnits(testDb, sinta);
    expect(units[0]).toMatchObject({ typeLabel: "Lainnya", typeGroup: "OTHER", ownerId: sinta.id });
    expect(units.map((unit) => [unit.kind, unit.itemName, unit.termLabel, unit.dueDate, unit.amount, unit.invoicedAt])).toEqual([
      ["term", "Lisensi 2 tahun", "Termin 1/2", "2026-11-25", 40, null],
      ["term", "Lisensi 2 tahun", "Termin 2/2", "2027-06-01", 60, null],
      ["item", "Instalasi", "Seluruh nilai item", null, 15, null],
    ]);
    const itemWithTerms = await testDb.salesOpportunityItem.findFirstOrThrow({ where: { opportunityId: id, description: "Lisensi 2 tahun" } });
    await expect(mark({ kind: "item", id: itemWithTerms.id }, "2026-11-30")).rejects.toThrow("tandai invoice per termin");
    await expect(mark({ kind: "term", id: termIds[0] }, "2999-01-01")).rejects.toThrow("tidak boleh di masa depan");

    await mark({ kind: "term", id: termIds[0] }, "2026-11-30");
    await mark({ kind: "item", id: units[2].id }, "2026-12-01");
    await expect(mark({ kind: "term", id: termIds[0] }, "2026-11-30")).rejects.toThrow("sudah ditandai");
    let detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.items.map((item) => [item.invoicedAt, item.terms.map((t) => t.invoicedAt)])).toEqual([
      [null, ["2026-11-30", null]],
      ["2026-12-01", []],
    ]);
    expect(detail.history.slice(0, 2).map((h) => h.note)).toEqual(["Tagihan di-invoice 2026-12-01: Instalasi", "Tagihan di-invoice 2026-11-30: Lisensi 2 tahun 2026-11-25 (Rp 40)"]);

    // Ubah opportunity (item & termin ditulis ulang) → tanda invoice tetap di termin/item yang sama.
    await saveOpportunity(testDb, sinta, id, input({ items: items(), notes: "Catatan baru", stage: "PROSPECT" }));
    detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.items.map((item) => [item.invoicedAt, item.terms.map((t) => t.invoicedAt)])).toEqual([
      [null, ["2026-11-30", null]],
      ["2026-12-01", []],
    ]);
    // Termin yang sudah di-invoice tidak boleh diubah nominalnya.
    await expect(saveOpportunity(testDb, sinta, id, input({ items: items(50, 50) }))).rejects.toThrow('Tagihan "Lisensi 2 tahun (2026-11-25)" sudah di-invoice');

    await expect(setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "PENDING" }))).rejects.toThrow("Batalkan tandanya dulu");
    await expect(deleteOpportunity(testDb, sinta, id)).rejects.toThrow("Batalkan tandanya dulu");
    await mark({ kind: "term", id: (await listInvoiceUnits(testDb, sinta))[0].id });
    await mark({ kind: "item", id: (await listInvoiceUnits(testDb, sinta))[2].id });
    await expect(setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "PENDING" }))).resolves.toBeTruthy();
  });

  it("Win wajib punya termin pembayaran lengkap; diisi lewat dialog Win (2026-12-10)", async () => {
    const sinta = await actor("sinta");
    const win = (id: string, items?: unknown[]) => setOpportunityStatus(testDb, sinta, id, opportunityStatusSchema.parse({ status: "WON", closedDate: "2026-11-30", items }));

    const empty = await saveOpportunity(testDb, sinta, null, input({ name: "Tanpa item", items: [] }));
    await expect(win(empty.id)).rejects.toThrow("Isi item dan termin pembayarannya dulu");

    const { id } = await saveOpportunity(
      testDb,
      sinta,
      null,
      input({
        items: [
          salesItem({ description: "Server", unitPrice: 500, paymentMode: "" }),
          salesItem({ description: "Support", category: "SERVICE", serviceProvider: "EXTERNAL_AMI", unitPrice: 300, paymentMode: "INSTALLMENT", installments: [{ dueDate: "", amount: 300 }] }),
        ],
      }),
    );
    await expect(win(id)).rejects.toThrow("Server: Cara bayar wajib dipilih");
    expect((await getOpportunity(testDb, sinta, id))!.status).toBe("PENDING");

    const [server, support] = (await getOpportunity(testDb, sinta, id))!.items;
    const full = { id: server.id, quantity: 1, unitPrice: 500, unitCost: "", paymentMode: "FULL", fullDueDate: "2026-12-31", installments: [] };
    const terms = (installments: unknown[], unitPrice = 300) => ({ id: support.id, quantity: 1, unitPrice, unitCost: "", paymentMode: "INSTALLMENT", fullDueDate: "", installments });
    // Dicek di browser: tanggal wajib & total = nilai item.
    const messages = (items: unknown[]) => opportunityStatusSchema.safeParse({ status: "WON", closedDate: "2026-11-30", items }).error?.issues.map((issue) => [issue.path.join("."), issue.message]);
    expect(messages([{ ...full, fullDueDate: "" }])).toEqual([["items.0.fullDueDate", "Tanggal bayar wajib diisi"]]);
    expect(messages([terms([{ dueDate: "", amount: 300 }])])).toEqual([["items.0.installments.0.dueDate", "Tanggal termin wajib diisi"]]);
    expect(messages([terms([])])).toEqual([["items.0.installments", "Termin pembayaran wajib diisi"]]);
    // Server memakai harga di database, bukan harga kiriman browser.
    await expect(win(id, [full, terms([{ dueDate: "2027-01-01", amount: 100 }], 100)])).rejects.toThrow("harus sama dengan nilai item");
    await expect(win(id, [full])).rejects.toThrow("baru saja berubah");

    await win(id, [full, terms([{ dueDate: "2027-06-01", amount: 200, note: "Pelunasan" }, { dueDate: "2027-01-01", amount: 100, note: "DP" }])]);
    const detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.status).toBe("WON");
    expect(detail.items.map((item) => [item.paymentMode, item.terms.map((t) => [t.dueDate, t.amount, t.note])])).toEqual([
      ["FULL", [["2026-12-31", 500, null]]],
      ["INSTALLMENT", [["2027-01-01", 100, "DP"], ["2027-06-01", 200, "Pelunasan"]]],
    ]);
    expect((await listInvoiceUnits(testDb, sinta)).map((unit) => [unit.typeLabel, unit.termLabel])).toEqual([
      ["Lainnya", "Bayar penuh"],
      ["Services · External", "Termin 1/2"],
      ["Services · External", "Termin 2/2"],
    ]);

    // Setelah Win, termin yang sudah lengkap tidak bisa dikosongkan lagi lewat Ubah.
    await expect(saveOpportunity(testDb, sinta, id, input({ items: [salesItem({ description: "Server", unitPrice: 500, paymentMode: "" })] }))).rejects.toThrow(
      "Opportunity Win wajib punya termin pembayaran lengkap",
    );
    // Win lama yang terminnya memang belum lengkap tetap bisa diubah.
    await testDb.salesOpportunity.update({ where: { id: empty.id }, data: { status: "WON", closedDate: new Date("2026-11-01T00:00:00Z") } });
    await expect(saveOpportunity(testDb, sinta, empty.id, input({ name: "Tanpa item", items: [], salesOrderNo: "SO-1" }))).resolves.toBeTruthy();
  });

  it("Services Internal → vendor selalu PT Artha Mitra Interdata, terkunci (dibuat sekali, lalu dipakai ulang) (2026-12-21)", async () => {
    const sinta = await actor("sinta");
    const amiItem = (values: Record<string, unknown> = {}) => salesItem({ description: "Instalasi", category: "SERVICE", serviceProvider: "LOCAL_AMI", ...values });

    const first = await saveOpportunity(testDb, sinta, null, input({ items: [amiItem(), amiItem({ serviceProvider: "EXTERNAL_AMI" })] }));
    const ami = await testDb.customer.findFirstOrThrow({ where: { name: "PT Artha Mitra Interdata" } });
    expect(ami.roles).toEqual(["VENDOR"]);
    let detail = (await getOpportunity(testDb, sinta, first.id))!;
    // Hanya Internal yang diisi otomatis; External tetap tanpa vendor.
    expect(detail.items.map((item) => item.vendor?.name ?? null)).toEqual(["PT Artha Mitra Interdata", null]);

    // Simpan kedua memakai perusahaan yang sama (tidak membuat duplikat); vendor lain yang dikirim browser diabaikan.
    const second = await saveOpportunity(testDb, sinta, null, input({ items: [amiItem(), amiItem({ vendorId })] }));
    detail = (await getOpportunity(testDb, sinta, second.id))!;
    expect(detail.items.map((item) => item.vendor?.id)).toEqual([ami.id, ami.id]);
    expect(await testDb.customer.count({ where: { name: { contains: "Artha Mitra Interdata", mode: "insensitive" } } })).toBe(1);

    // Dihapus dari master → dipulihkan saat dipakai lagi.
    await testDb.customer.update({ where: { id: ami.id }, data: { deletedAt: new Date() } });
    await saveOpportunity(testDb, sinta, null, input({ items: [amiItem()] }));
    expect((await testDb.customer.findUniqueOrThrow({ where: { id: ami.id } })).deletedAt).toBeNull();
  });

  it("barang yang disimpan otomatis masuk & tertaut ke Database Item; yang dihapus dari sana tidak muncul lagi (2026-12-21)", async () => {
    const sinta = await actor("sinta");
    const { id } = await saveOpportunity(testDb, sinta, null, input({ items: [salesItem({ description: "Switch 24 port", brand: "Cisco", sku: "C9200" }), salesItem({ description: "switch 24 PORT", sku: "c9200" }), salesItem({ description: "Switch 24 port", sku: "" })] }));
    const catalog = await testDb.salesCatalogItem.findMany({ orderBy: { sku: { sort: "asc", nulls: "last" } } });
    // Nama + SKU sama tanpa beda huruf besar/kecil = satu barang.
    expect(catalog.map((item) => [item.name, item.brand, item.sku, item.createdById])).toEqual([
      ["Switch 24 port", "Cisco", "C9200", u.sinta],
      ["Switch 24 port", null, null, u.sinta],
    ]);
    const links = async (opportunityId: string) => (await testDb.salesOpportunityItem.findMany({ where: { opportunityId }, orderBy: { sortOrder: "asc" } })).map((item) => item.catalogItemId);
    expect(await links(id)).toEqual([catalog[0].id, catalog[0].id, catalog[1].id]);
    // Brand kosong di opportunity dibaca dari Database Item.
    expect((await getOpportunity(testDb, sinta, id))!.items.map((item) => item.brand)).toEqual(["Cisco", "Cisco", null]);

    // Opportunity lain (sales lain) memakai barang yang sama → tidak dibuat ulang.
    const other = await saveOpportunity(testDb, await actor("darwin"), null, input({ items: [salesItem({ description: "Switch 24 port", sku: "C9200" })] }));
    expect(await links(other.id)).toEqual([catalog[0].id]);

    // Dihapus dari Database Item, lalu opportunity lama disimpan ulang → tautan lama tetap, barang tidak dibuat lagi.
    await testDb.salesCatalogItem.update({ where: { id: catalog[0].id }, data: { deletedAt: new Date() } });
    await saveOpportunity(testDb, sinta, id, input({ items: [salesItem({ description: "Switch 24 port", sku: "C9200" })] }));
    expect(await links(id)).toEqual([catalog[0].id]);
    expect(await testDb.salesCatalogItem.count()).toBe(2);
  });

  it("vendor yang dihapus dari master: opportunity lama tetap bisa disimpan, opportunity baru ditolak (2026-12-04)", async () => {
    const sinta = await actor("sinta");
    const { id } = await saveOpportunity(testDb, sinta, null, input());
    await testDb.customer.update({ where: { id: vendorId }, data: { deletedAt: new Date() } });

    const detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.items[0].vendor).toMatchObject({ id: vendorId, name: "PT Distribusi" });
    expect(detail.items[0].vendor?.deletedAt).toBeTruthy();
    await expect(saveOpportunity(testDb, sinta, id, input({ notes: "Diubah" }))).resolves.toBeTruthy();
    expect((await testDb.salesOpportunityItem.findFirstOrThrow({ where: { opportunityId: id, description: "Server rack 2U" } })).vendorId).toBe(vendorId);
    // Label tidak ditambahkan ke perusahaan yang sudah dihapus.
    expect((await testDb.customer.findUniqueOrThrow({ where: { id: vendorId } })).deletedAt).not.toBeNull();

    await expect(saveOpportunity(testDb, sinta, null, input())).rejects.toThrow("Vendor tidak ditemukan");
  });

  it("COGS per termin tersimpan; kosong = dibagi otomatis (2026-12-04)", async () => {
    const sinta = await actor("sinta");
    const item = (cogs: unknown[]) =>
      salesItem({
        description: "Lisensi",
        unitPrice: 150,
        unitCost: 99,
        paymentMode: "INSTALLMENT",
        installments: cogs.map((value, i) => ({ dueDate: `2027-0${i + 1}-01`, amount: 75, cogs: value, note: "" })),
      });
    const { id } = await saveOpportunity(testDb, sinta, null, input({ items: [item([99, 0])] }));
    let detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.items[0].terms.map((term) => term.cogsAmount)).toEqual([99, 0]);

    await saveOpportunity(testDb, sinta, id, input({ items: [item(["", ""])] }));
    detail = (await getOpportunity(testDb, sinta, id))!;
    expect(detail.items[0].terms.map((term) => term.cogsAmount)).toEqual([null, null]);
    expect(() => input({ items: [item([80, 30])] })).toThrow("melebihi COGS item");
  });
});
