// Target & laporan hasil penjualan Portal Sales (Tahap 5, 2026-12-01).
// - Target per sales per tahun: `quarter` 0 = tahunan, 1–4 = kuartal (2026-12-10; dulu per bulan). Diatur Kepala Divisi Sales &
//   Admin (`seesAllSales`). Target efektif: tahunan = target tahunan, atau Σ kuartal bila tahunan kosong; kuartal = target
//   kuartal itu, atau tahunan ÷ 4 (ditandai turunan) bila kosong; laporan per bulan = target kuartalnya ÷ 3 (turunan).
// - Pencapaian (2026-12-10) = REVENUE ÷ target, bukan lagi nilai Win. Persentase keberhasilan = Win / (Win + Lost) di periode.
// - Staf Sales hanya melihat target & laporan dirinya; Kepala Divisi Sales & Admin melihat semua sales + total tim.
// - Revisi 2026-12-02: periode bulan/kuartal/tahun, pilih beberapa sales sekaligus, revenue/COGS/gross profit, daftar Win/Lost.
// - Revisi 2026-12-04: revenue hanya dari opportunity Win yang SUDAH di-invoice, diakui per tanggal termin (sisanya per tanggal
//   invoice) — pembayaran 2027 masuk revenue 2027 (`revenueRecognition`); rekap revenue per tahun. Nilai PO Win tetap menurut
//   tanggal closing.
// - Revisi #3 2026-12-04: invoice per tagihan (termin / item tanpa termin) — revenue = tagihan yang sudah di-invoice, diakui
//   di tanggal invoice-nya. Nilai PO Win (nilai kontrak) tetap menurut tanggal closing, ditambah pembagian menurut tahun jatuh
//   tempo termin (supaya terlihat bagian 2027 dari kontrak yang closing 2026) dan rekap per sales process.
// - Revisi #5 2026-12-21: target GP terpisah dari target revenue (`SalesTarget.kind`, grafik GP vs Target); COGS per vendor, revenue
//   per customer, dan rekap per brand; tagihan yang belum di-invoice per tahun & bulan jatuh tempo.
import type { Prisma, PrismaClient, SalesProcess, SalesTargetKind } from "@/generated/prisma/client";
import { toJakartaIsoDate } from "@/lib/format";
import { amountByDueMonth, amountByDueYear, billingUnits, billLabel, itemCategoryLabel, opportunityTitle, revenueRecognition, SALES_STAGES, weightedAmount } from "@/lib/sales";
import type { SalesTargetInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { listSalesOwners, seesAllSales } from "./portal";
import { visibleOpportunityWhere } from "./sales-opportunity";

type Db = Prisma.TransactionClient | PrismaClient;

export type YearTargets = { yearly: number | null; quarters: (number | null)[] };

/** Target revenue & GP satu sales setahun. */
type TargetSet = Record<SalesTargetKind, YearTargets>;

const emptyTargets = (): YearTargets => ({ yearly: null, quarters: [null, null, null, null] });

/** Target efektif kuartal 1–4 (`quarter` 0 = setahun). `derived` = dihitung dari target tahunan/kuartal lain. */
export function effectiveTarget(targets: YearTargets, quarter: number): { amount: number | null; derived: boolean } {
  if (quarter === 0) {
    if (targets.yearly !== null) return { amount: targets.yearly, derived: false };
    const filled = targets.quarters.filter((q): q is number => q !== null);
    return filled.length ? { amount: filled.reduce((a, b) => a + b, 0), derived: true } : { amount: null, derived: false };
  }
  const own = targets.quarters[quarter - 1];
  if (own !== null) return { amount: own, derived: false };
  return targets.yearly !== null ? { amount: Math.round(targets.yearly / 4), derived: true } : { amount: null, derived: false };
}

async function loadTargets(db: Db, year: number, userIds: string[]): Promise<Map<string, TargetSet>> {
  const rows = await db.salesTarget.findMany({ where: { year, userId: { in: userIds } } });
  const map = new Map<string, TargetSet>(userIds.map((id) => [id, { REVENUE: emptyTargets(), GROSS_PROFIT: emptyTargets() }]));
  for (const row of rows) {
    const targets = map.get(row.userId)![row.kind];
    if (row.quarter === 0) targets.yearly = Number(row.amount);
    else targets.quarters[row.quarter - 1] = Number(row.amount);
  }
  return map;
}

/** Sales yang tampil di target & laporan: semua akun Sales aktif (Kepala Divisi & Admin) atau dirinya sendiri (staf). */
async function reportPeople(db: Db, viewer: Actor, seeAll: boolean): Promise<{ id: string; name: string }[]> {
  if (seeAll) return listSalesOwners(db);
  const user = await db.user.findUniqueOrThrow({ where: { id: viewer.id }, select: { email: true, employee: { select: { fullName: true } } } });
  return [{ id: viewer.id, name: user.employee?.fullName ?? user.email }];
}

export async function listTargets(db: Db, viewer: Actor, year: number) {
  const people = await reportPeople(db, viewer, await seesAllSales(db, viewer));
  const targets = await loadTargets(db, year, people.map((p) => p.id));
  return people.map((person) => ({ ...person, targets: targets.get(person.id)!.REVENUE, gpTargets: targets.get(person.id)!.GROSS_PROFIT }));
}

/** Simpan target setahun satu sales (hanya Kepala Divisi Sales & Admin). Isian kosong menghapus target periode itu. */
export async function saveTargets(db: PrismaClient, actor: Actor, userId: string, year: number, input: SalesTargetInput) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ServiceError("Tahun tidak valid");
  return db.$transaction(async (tx) => {
    if (!(await seesAllSales(tx, actor))) throw new ServiceError("Hanya Kepala Divisi Sales dan Admin yang bisa mengatur target");
    const owners = await listSalesOwners(tx);
    if (!owners.some((owner) => owner.id === userId)) throw new ServiceError("Target hanya untuk akun Sales yang aktif");

    const orderBy = [{ kind: "asc" }, { quarter: "asc" }] satisfies Prisma.SalesTargetOrderByWithRelationInput[];
    const before = await tx.salesTarget.findMany({ where: { userId, year }, orderBy });
    const targets: [SalesTargetKind, (number | null)[]][] = [
      ["REVENUE", [input.yearly, ...input.quarters]],
      ["GROSS_PROFIT", [input.gpYearly, ...input.gpQuarters]],
    ];
    for (const [kind, values] of targets) {
      for (const [quarter, amount] of values.entries()) {
        if (amount === null) {
          await tx.salesTarget.deleteMany({ where: { userId, year, quarter, kind } });
        } else {
          await tx.salesTarget.upsert({
            where: { userId_year_quarter_kind: { userId, year, quarter, kind } },
            create: { userId, year, quarter, kind, amount: BigInt(amount), updatedById: actor.id },
            update: { amount: BigInt(amount), updatedById: actor.id },
          });
        }
      }
    }
    const after = await tx.salesTarget.findMany({ where: { userId, year }, orderBy });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesTarget", entityId: `${userId}:${year}`, before, after });
  });
}

/** Periode laporan (2026-12-02): setahun, satu kuartal, atau satu bulan. */
export type ReportPeriod = { kind: "year" } | { kind: "quarter"; quarter: number } | { kind: "month"; month: number };

/** Bulan (1–12) yang tercakup periode. */
export function periodMonths(period: ReportPeriod): number[] {
  if (period.kind === "month") return [period.month];
  if (period.kind === "quarter") return [period.quarter * 3 - 2, period.quarter * 3 - 1, period.quarter * 3];
  return Array.from({ length: 12 }, (_, i) => i + 1);
}

/** Rentang tanggal ISO periode. */
export function periodRange(year: number, period: ReportPeriod) {
  const months = periodMonths(period);
  const first = months[0];
  const last = months.at(-1)!;
  const lastDay = new Date(Date.UTC(year, last, 0)).getUTCDate();
  const mm = (m: number) => String(m).padStart(2, "0");
  return { start: `${year}-${mm(first)}-01`, end: `${year}-${mm(last)}-${String(lastDay).padStart(2, "0")}` };
}

/** Target efektif periode: setahun, kuartal, atau bulan (= target kuartalnya ÷ 3, selalu turunan). */
export function periodTarget(targets: YearTargets, period: ReportPeriod): { amount: number | null; derived: boolean } {
  if (period.kind === "year") return effectiveTarget(targets, 0);
  if (period.kind === "quarter") return effectiveTarget(targets, period.quarter);
  const { amount } = effectiveTarget(targets, Math.ceil(period.month / 3));
  return amount === null ? { amount: null, derived: false } : { amount: Math.round(amount / 3), derived: true };
}

export type ReportRow = {
  id: string;
  name: string;
  target: number | null;
  targetDerived: boolean;
  /** Nilai PO Win = nilai kontrak opportunity Win menurut tanggal closing (bukan revenue). */
  wonAmount: number;
  wonCount: number;
  lostCount: number;
  /** Persentase keberhasilan = Win / (Win + Lost); null bila belum ada yang closing di periode. */
  winRate: number | null;
  /** Pencapaian revenue (%) = revenue ÷ target; null bila tidak ada target. */
  achievement: number | null;
  /** Target gross profit periode ini & pencapaiannya (%) = gross profit ÷ target GP; null bila tidak ada target GP. */
  gpTarget: number | null;
  gpAchievement: number | null;
  /** Revenue diakui di periode: tagihan (termin / item tanpa termin) yang sudah di-invoice, menurut tanggal invoice. */
  revenue: number;
  /** COGS yang diakui bersama revenue itu (COGS item dibagi sebanding nilai terminnya). */
  cogs: number;
  grossProfit: number;
  newCount: number;
  pendingAmount: number;
  weightedAmount: number;
};

type RecognizedPart = { revenue: number; cogs: number };
type PartGroup = { /** null = belum diisi (tanpa vendor / tanpa brand). */ name: string | null; revenue: number; cogs: number };

/** Jumlah revenue & COGS per nama, tanpa membedakan huruf besar/kecil ("cisco" = "Cisco"). */
function groupParts<T extends RecognizedPart>(parts: readonly T[], nameOf: (part: T) => string | null): PartGroup[] {
  const groups = new Map<string, PartGroup>();
  for (const part of parts) {
    const name = nameOf(part);
    const key = name?.trim().toLowerCase() ?? "";
    const group = groups.get(key) ?? { name, revenue: 0, cogs: 0 };
    group.revenue += part.revenue;
    group.cogs += part.cogs;
    groups.set(key, group);
  }
  return [...groups.values()];
}

const byName = (a: PartGroup, b: PartGroup) => (a.name ?? "\uffff").localeCompare(b.name ?? "\uffff", "id");

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/**
 * Laporan hasil penjualan untuk satu periode (bulan / kuartal / tahun) dan sales terpilih (`userIds`, kosong = semua yang
 * terlihat; 2026-12-02 bisa beberapa sekaligus): per sales + total, revenue/COGS/gross profit, daftar Win/Lost, rekap
 * COGS per vendor, revenue per customer, rekap per brand, asal angka revenue per tagihan (`revenueItems`), revenue & GP vs target per
 * kuartal (grafik), dan alasan Lost.
 * Pipeline (Pending) = posisi saat ini.
 */
export async function salesReport(db: Db, viewer: Actor, year: number, period: ReportPeriod, userIds: string[] = []) {
  const seeAll = await seesAllSales(db, viewer);
  const people = await reportPeople(db, viewer, seeAll);
  const picked = people.filter((p) => userIds.includes(p.id));
  const selected = picked.length ? picked : people;
  const ids = selected.map((p) => p.id);
  const nameOf = new Map(people.map((p) => [p.id, p.name]));
  const { start, end } = periodRange(year, period);

  const [opportunities, targets] = await Promise.all([
    db.salesOpportunity.findMany({
      where: { ...(await visibleOpportunityWhere(db, viewer)), ownerId: { in: ids } },
      select: {
        id: true,
        number: true,
        name: true,
        ownerId: true,
        status: true,
        stage: true,
        amount: true,
        closedDate: true,
        createdAt: true,
        lostReason: true,
        salesOrderNo: true,
        salesProcess: true,
        customer: { select: { name: true } },
        items: {
          orderBy: { sortOrder: "asc" },
          select: {
            id: true,
            description: true,
            brand: true,
            catalogItem: { select: { brand: true } },
            category: true,
            licenseTerm: true,
            serviceProvider: true,
            hardwareType: true,
            quantity: true,
            unitPrice: true,
            unitCost: true,
            paymentMode: true,
            invoicedAt: true,
            vendor: { select: { name: true } },
            terms: { orderBy: { sortOrder: "asc" }, select: { dueDate: true, amount: true, cogsAmount: true, invoicedAt: true } },
          },
        },
      },
    }),
    loadTargets(db, year, ids),
  ]);
  const deals = opportunities.map((o) => {
    const amount = Number(o.amount);
    const cogs = o.items.reduce((sum, item) => sum + (item.unitCost === null ? 0 : item.quantity * Number(item.unitCost)), 0);
    const iso = (date: Date | null) => (date ? toJakartaIsoDate(date) : null);
    // Tagihan per item (vendor ikut, untuk rekap COGS per vendor); revenue hanya tagihan yang sudah di-invoice.
    const itemUnits = o.items.map((item) => ({
      item,
      vendor: item.vendor?.name ?? null,
      // Brand yang belum diisi di opportunity dibaca dari Database Item-nya.
      brand: item.brand ?? item.catalogItem?.brand ?? null,
      units: billingUnits({
        quantity: item.quantity,
        unitPrice: Number(item.unitPrice),
        unitCost: item.unitCost === null ? null : Number(item.unitCost),
        invoicedAt: iso(item.invoicedAt),
        terms: item.terms.map((t) => ({
          dueDate: iso(t.dueDate),
          amount: Number(t.amount),
          cogs: t.cogsAmount === null ? null : Number(t.cogsAmount),
          invoicedAt: iso(t.invoicedAt),
        })),
      }),
    }));
    const units = itemUnits.flatMap((entry) => entry.units);
    const recognized =
      o.status === "WON"
        ? itemUnits.flatMap(({ item, vendor, brand, units: bills }) =>
            bills.flatMap((bill, index) =>
              revenueRecognition([bill]).map((part) => ({
                ...part,
                vendor,
                brand,
                customer: o.customer.name,
                key: `${item.id}:${index}`,
                itemName: item.description,
                typeLabel: itemCategoryLabel(item),
                termLabel: billLabel(item.paymentMode, index, item.terms.length),
              })),
            ),
          )
        : [];
    return {
      ...o,
      amount,
      cogs,
      units,
      recognized,
      closed: o.closedDate ? toJakartaIsoDate(o.closedDate) : null,
      created: toJakartaIsoDate(o.createdAt),
    };
  });
  const inRange = (iso: string | null, from: string, to: string) => iso !== null && iso >= from && iso <= to;
  const closedInPeriod = deals.filter((o) => o.status !== "PENDING" && inRange(o.closed, start, end));

  const rows: ReportRow[] = selected.map((person) => {
    const mine = deals.filter((o) => o.ownerId === person.id);
    const won = mine.filter((o) => o.status === "WON" && inRange(o.closed, start, end));
    const lost = mine.filter((o) => o.status === "LOST" && inRange(o.closed, start, end));
    const pending = mine.filter((o) => o.status === "PENDING");
    const wonAmount = won.reduce((sum, o) => sum + o.amount, 0);
    const parts = mine.flatMap((o) => o.recognized).filter((part) => inRange(part.date, start, end));
    const revenue = parts.reduce((sum, part) => sum + part.revenue, 0);
    const cogs = parts.reduce((sum, part) => sum + part.cogs, 0);
    const target = periodTarget(targets.get(person.id)!.REVENUE, period);
    const gpTarget = periodTarget(targets.get(person.id)!.GROSS_PROFIT, period).amount;
    return {
      id: person.id,
      name: person.name,
      target: target.amount,
      targetDerived: target.derived,
      wonAmount,
      wonCount: won.length,
      lostCount: lost.length,
      winRate: pct(won.length, won.length + lost.length),
      achievement: target.amount ? pct(revenue, target.amount) : null,
      gpTarget,
      gpAchievement: gpTarget ? pct(revenue - cogs, gpTarget) : null,
      revenue,
      cogs,
      grossProfit: revenue - cogs,
      newCount: mine.filter((o) => inRange(o.created, start, end)).length,
      pendingAmount: pending.reduce((sum, o) => sum + o.amount, 0),
      weightedAmount: pending.reduce((sum, o) => sum + weightedAmount(o.amount, o.stage, o.status), 0),
    };
  });

  const sumOf = (key: keyof ReportRow) => rows.reduce((sum, row) => sum + ((row[key] as number | null) ?? 0), 0);
  const teamTarget = rows.some((row) => row.target !== null) ? sumOf("target") : null;
  const wonCount = sumOf("wonCount");
  const lostCount = sumOf("lostCount");
  const targetedRevenue = rows.filter((row) => row.target !== null).reduce((sum, row) => sum + row.revenue, 0);
  const gpRows = rows.filter((row) => row.gpTarget !== null);
  const teamGpTarget = gpRows.length ? sumOf("gpTarget") : null;
  const wonAmount = sumOf("wonAmount");
  const revenue = sumOf("revenue");
  const cogs = sumOf("cogs");
  const total = {
    target: teamTarget,
    targetDerived: rows.some((row) => row.targetDerived),
    wonAmount,
    wonCount,
    lostCount,
    winRate: pct(wonCount, wonCount + lostCount),
    // Pencapaian tim hanya dari sales yang punya target (revenue sales tanpa target tidak menggelembungkan persentase).
    targetedRevenue,
    achievement: teamTarget ? pct(targetedRevenue, teamTarget) : null,
    gpTarget: teamGpTarget,
    gpAchievement: teamGpTarget ? pct(gpRows.reduce((sum, row) => sum + row.grossProfit, 0), teamGpTarget) : null, // sama: hanya sales bertarget GP
    revenue,
    cogs,
    grossProfit: revenue - cogs,
    newCount: sumOf("newCount"),
    pendingAmount: sumOf("pendingAmount"),
    weightedAmount: sumOf("weightedAmount"),
  };

  // Revenue & GP vs target per kuartal setahun (dua grafik), PER SALES — target tiap sales tidak dijumlahkan (permintaan user 2026-12-11).
  const quarterly = selected.map((person) => {
    const mine = deals.filter((o) => o.ownerId === person.id);
    return {
      id: person.id,
      name: person.name,
      // Target setahun = angka di tabel & halaman Target (bisa beda dari Σ kuartal bila keduanya diisi).
      yearTarget: effectiveTarget(targets.get(person.id)!.REVENUE, 0).amount,
      yearGpTarget: effectiveTarget(targets.get(person.id)!.GROSS_PROFIT, 0).amount,
      points: [1, 2, 3, 4].map((quarter) => {
        const range = periodRange(year, { kind: "quarter", quarter });
        const won = mine.filter((o) => o.status === "WON" && inRange(o.closed, range.start, range.end));
        const parts = mine.flatMap((o) => o.recognized).filter((part) => inRange(part.date, range.start, range.end));
        return {
          quarter,
          revenue: parts.reduce((sum, part) => sum + part.revenue, 0),
          grossProfit: parts.reduce((sum, part) => sum + part.revenue - part.cogs, 0),
          wonAmount: won.reduce((sum, o) => sum + o.amount, 0),
          wonCount: won.length,
          target: effectiveTarget(targets.get(person.id)!.REVENUE, quarter).amount,
          gpTarget: effectiveTarget(targets.get(person.id)!.GROSS_PROFIT, quarter).amount,
        };
      }),
    };
  });

  // Asal angka revenue di periode: setiap tagihan yang sudah di-invoice (terbaru dulu). Jumlahnya = revenue di kartu & tabel.
  const revenueItems = deals
    .flatMap((o) =>
      o.recognized
        .filter((part) => inRange(part.date, start, end))
        .map((part) => ({
          key: part.key,
          date: part.date,
          opportunityId: o.id,
          number: o.number,
          title: opportunityTitle(o.customer.name, o.name),
          salesOrderNo: o.salesOrderNo,
          ownerId: o.ownerId,
          ownerName: nameOf.get(o.ownerId) ?? "—",
          itemName: part.itemName,
          typeLabel: part.typeLabel,
          termLabel: part.termLabel,
          revenue: part.revenue,
          cogs: part.cogs,
        })),
    )
    .sort((a, b) => b.date.localeCompare(a.date) || a.number.localeCompare(b.number));

  // Daftar Win / Lost di periode (terbaru dulu).
  const closedDeals = closedInPeriod
    .map((o) => ({
      id: o.id,
      number: o.number,
      title: opportunityTitle(o.customer.name, o.name),
      salesOrderNo: o.salesOrderNo,
      ownerId: o.ownerId,
      ownerName: nameOf.get(o.ownerId) ?? "—",
      /** Rincian barang penjualan ini (2026-12-10). */
      items: o.items.map((item) => ({
        id: item.id,
        name: item.description,
        brand: item.brand ?? item.catalogItem?.brand ?? null,
        typeLabel: itemCategoryLabel(item),
        vendor: item.vendor?.name ?? null,
        quantity: item.quantity,
        total: item.quantity * Number(item.unitPrice),
        cogs: item.unitCost === null ? 0 : item.quantity * Number(item.unitCost),
      })),
      status: o.status as "WON" | "LOST",
      closedDate: o.closed!,
      amount: o.amount,
      cogs: o.status === "WON" ? o.cogs : null,
      grossProfit: o.status === "WON" ? o.amount - o.cogs : null,
      salesProcess: o.salesProcess,
      // Nilai kontrak dibagi menurut tahun jatuh tempo termin (mis. kontrak 2026 dengan termin 2027).
      byDueYear: o.status === "WON" ? amountByDueYear(o.units) : [],
      invoiceProgress: o.status === "WON" ? { done: o.units.filter((u) => u.invoicedAt).length, total: o.units.length } : null,
      lostReason: o.lostReason,
    }))
    .sort((a, b) => b.closedDate.localeCompare(a.closedDate) || b.amount - a.amount);

  // Rekap revenue yang diakui di periode (2026-12-21): COGS per vendor, revenue per customer, dan per brand.
  const periodParts = deals.flatMap((o) => o.recognized).filter((part) => inRange(part.date, start, end));
  const vendorCogs = groupParts(periodParts, (part) => part.vendor)
    .filter((group) => group.cogs > 0)
    .sort((a, b) => b.cogs - a.cogs || byName(a, b))
    .map(({ name, cogs }) => ({ name, cogs }));
  const customerRevenue = groupParts(periodParts, (part) => part.customer)
    .sort((a, b) => b.revenue - a.revenue || byName(a, b))
    .map(({ name, revenue }) => ({ name, revenue }));
  const brands = groupParts(periodParts, (part) => part.brand)
    .sort((a, b) => b.revenue - a.revenue || byName(a, b))
    .map((group) => ({ ...group, grossProfit: group.revenue - group.cogs }));

  // Revenue per tahun (semua tahun) untuk sales terpilih — kontrak multi year terbagi menurut tanggal terminnya.
  const years = new Map<number, { year: number; revenue: number; cogs: number }>();
  for (const part of deals.flatMap((o) => o.recognized)) {
    const y = Number(part.date.slice(0, 4));
    const entry = years.get(y) ?? { year: y, revenue: 0, cogs: 0 };
    entry.revenue += part.revenue;
    entry.cogs += part.cogs;
    years.set(y, entry);
  }
  const revenueByYear = [...years.values()]
    .sort((a, b) => a.year - b.year)
    .map((entry) => ({ ...entry, grossProfit: entry.revenue - entry.cogs }));

  // Tagihan opportunity Win yang belum di-invoice (belum masuk revenue), semua periode.
  const pendingUnits = deals.filter((o) => o.status === "WON").flatMap((o) => o.units.filter((u) => !u.invoicedAt));

  // Win / Lost per sales process di periode (null = belum diisi, data lama).
  const processes = new Map<SalesProcess | null, { process: SalesProcess | null; wonCount: number; wonAmount: number; lostCount: number }>();
  for (const o of closedInPeriod) {
    const entry = processes.get(o.salesProcess) ?? { process: o.salesProcess, wonCount: 0, wonAmount: 0, lostCount: 0 };
    if (o.status === "WON") {
      entry.wonCount += 1;
      entry.wonAmount += o.amount;
    } else entry.lostCount += 1;
    processes.set(o.salesProcess, entry);
  }
  const byProcess = [...processes.values()].sort((a, b) => b.wonAmount - a.wonAmount || b.wonCount - a.wonCount);

  // Alasan Lost terbanyak di periode (evaluasi).
  const reasons = new Map<string, number>();
  for (const o of closedInPeriod) {
    if (o.status === "LOST" && o.lostReason) reasons.set(o.lostReason, (reasons.get(o.lostReason) ?? 0) + 1);
  }
  const lostReasons = [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, "id"));

  return {
    rows,
    total,
    quarterly,
    revenueItems,
    closedDeals,
    vendorCogs,
    customerRevenue,
    brands,
    revenueByYear,
    byProcess,
    pendingInvoice: { count: pendingUnits.length, amount: pendingUnits.reduce((sum, u) => sum + u.amount, 0), years: amountByDueMonth(pendingUnits) },
    lostReasons,
    seesAll: seeAll,
    people,
    selectedIds: picked.map((p) => p.id),
  };
}

/** Revenue vs target milik `viewer` sendiri (Dashboard Sales). Admin yang bukan akun Sales tidak punya target → kosong. */
export async function ownTargetProgress(db: Db, viewer: Actor, year: number, period: ReportPeriod) {
  // Dicari per id: untuk viewer yang bukan akun Sales, salesReport memakai semua sales.
  const own = (await salesReport(db, viewer, year, period, [viewer.id])).rows.find((row) => row.id === viewer.id);
  return { revenue: own?.revenue ?? 0, target: own?.target ?? null, achievement: own?.achievement ?? null };
}

/** Pipeline per stage milik `viewer` sendiri (opportunity Pending): jumlah, nilai, dan forecast tertimbang. */
export async function ownPipelineByStage(db: Db, viewer: Actor) {
  const pending = await db.salesOpportunity.findMany({
    where: { ...(await visibleOpportunityWhere(db, viewer)), status: "PENDING", ownerId: viewer.id },
    select: { stage: true, amount: true },
  });
  return SALES_STAGES.map((stage) => {
    const items = pending.filter((o) => o.stage === stage);
    const amount = items.reduce((sum, o) => sum + Number(o.amount), 0);
    return { stage, count: items.length, amount, weighted: weightedAmount(amount, stage, "PENDING") };
  });
}

export type SalesReport = Awaited<ReturnType<typeof salesReport>>;

/** Tahun yang bisa dipilih di laporan/target: tahun berjalan ± data yang ada. */
export async function reportYears(db: Db, currentYear: number): Promise<number[]> {
  const [firstOpp, firstTarget, lastTarget] = await Promise.all([
    db.salesOpportunity.findFirst({ where: { deletedAt: null }, orderBy: { createdAt: "asc" }, select: { createdAt: true } }),
    db.salesTarget.findFirst({ orderBy: { year: "asc" }, select: { year: true } }),
    db.salesTarget.findFirst({ orderBy: { year: "desc" }, select: { year: true } }),
  ]);
  const from = Math.min(currentYear, firstOpp ? Number(toJakartaIsoDate(firstOpp.createdAt).slice(0, 4)) : currentYear, firstTarget?.year ?? currentYear);
  const to = Math.max(currentYear + 1, lastTarget?.year ?? currentYear);
  return Array.from({ length: to - from + 1 }, (_, i) => to - i);
}
