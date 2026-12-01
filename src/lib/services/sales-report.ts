// Target & laporan hasil penjualan Portal Sales (Tahap 5, 2026-12-01).
// - Target per sales per tahun: `month` 0 = tahunan, 1–12 = bulanan. Diatur Kepala Divisi Sales & Admin (`seesAllSales`).
//   Target efektif: tahunan = target tahunan, atau Σ bulanan bila tahunan kosong; bulanan = target bulan itu, atau
//   tahunan ÷ 12 (ditandai turunan) bila bulan itu kosong.
// - Pencapaian = Σ nilai opportunity Win menurut tanggal closing. Persentase keberhasilan = Win / (Win + Lost) di periode.
// - Staf Sales hanya melihat target & laporan dirinya; Kepala Divisi Sales & Admin melihat semua sales + total tim.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { jakartaDateTime } from "@/lib/attendance";
import { toJakartaIsoDate } from "@/lib/format";
import { SALES_STAGES, weightedAmount } from "@/lib/sales";
import type { SalesTargetInput } from "@/lib/validators/sales";
import type { Actor } from "./access";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";
import { listSalesOwners, seesAllSales } from "./portal";
import { visibleActivityWhere } from "./sales-activity";
import { visibleOpportunityWhere } from "./sales-opportunity";

type Db = Prisma.TransactionClient | PrismaClient;

export type YearTargets = { yearly: number | null; months: (number | null)[] };

const emptyTargets = (): YearTargets => ({ yearly: null, months: Array.from({ length: 12 }, () => null) });

/** Target efektif sebuah periode (`month` 0 = setahun). `derived` = dihitung dari target tahunan/bulanan lain. */
export function effectiveTarget(targets: YearTargets, month: number): { amount: number | null; derived: boolean } {
  if (month === 0) {
    if (targets.yearly !== null) return { amount: targets.yearly, derived: false };
    const filled = targets.months.filter((m): m is number => m !== null);
    return filled.length ? { amount: filled.reduce((a, b) => a + b, 0), derived: true } : { amount: null, derived: false };
  }
  const own = targets.months[month - 1];
  if (own !== null) return { amount: own, derived: false };
  return targets.yearly !== null ? { amount: Math.round(targets.yearly / 12), derived: true } : { amount: null, derived: false };
}

async function loadTargets(db: Db, year: number, userIds: string[]): Promise<Map<string, YearTargets>> {
  const rows = await db.salesTarget.findMany({ where: { year, userId: { in: userIds } } });
  const map = new Map<string, YearTargets>(userIds.map((id) => [id, emptyTargets()]));
  for (const row of rows) {
    const targets = map.get(row.userId)!;
    if (row.month === 0) targets.yearly = Number(row.amount);
    else targets.months[row.month - 1] = Number(row.amount);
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
  return people.map((person) => ({ ...person, targets: targets.get(person.id)! }));
}

/** Simpan target setahun satu sales (hanya Kepala Divisi Sales & Admin). Isian kosong menghapus target periode itu. */
export async function saveTargets(db: PrismaClient, actor: Actor, userId: string, year: number, input: SalesTargetInput) {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ServiceError("Tahun tidak valid");
  return db.$transaction(async (tx) => {
    if (!(await seesAllSales(tx, actor))) throw new ServiceError("Hanya Kepala Divisi Sales dan Admin yang bisa mengatur target");
    const owners = await listSalesOwners(tx);
    if (!owners.some((owner) => owner.id === userId)) throw new ServiceError("Target hanya untuk akun Sales yang aktif");

    const before = await tx.salesTarget.findMany({ where: { userId, year }, orderBy: { month: "asc" } });
    const values = [input.yearly, ...input.months];
    for (const [month, amount] of values.entries()) {
      if (amount === null) {
        await tx.salesTarget.deleteMany({ where: { userId, year, month } });
      } else {
        await tx.salesTarget.upsert({
          where: { userId_year_month: { userId, year, month } },
          create: { userId, year, month, amount: BigInt(amount), updatedById: actor.id },
          update: { amount: BigInt(amount), updatedById: actor.id },
        });
      }
    }
    const after = await tx.salesTarget.findMany({ where: { userId, year }, orderBy: { month: "asc" } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "SalesTarget", entityId: `${userId}:${year}`, before, after });
  });
}

/** Rentang periode: setahun (`month` 0) atau satu bulan, sebagai tanggal ISO. */
function periodRange(year: number, month: number) {
  if (month === 0) return { start: `${year}-01-01`, end: `${year}-12-31` };
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

export type ReportRow = {
  id: string;
  name: string;
  target: number | null;
  targetDerived: boolean;
  wonAmount: number;
  wonCount: number;
  lostCount: number;
  /** Persentase keberhasilan = Win / (Win + Lost); null bila belum ada yang closing di periode. */
  winRate: number | null;
  /** Pencapaian target (%); null bila tidak ada target. */
  achievement: number | null;
  newCount: number;
  pendingAmount: number;
  weightedAmount: number;
  activitiesDone: number;
};

const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/**
 * Laporan hasil penjualan per sales untuk satu periode (`month` 0 = setahun), plus total tim, rincian bulanan setahun
 * (untuk grafik Win vs target; `focusUserId` = satu sales, tanpa itu seluruh yang terlihat), dan alasan Lost terbanyak.
 * Pipeline (Pending) selalu posisi saat ini, bukan per periode.
 */
export async function salesReport(db: Db, viewer: Actor, year: number, month: number, focusUserId?: string) {
  const seeAll = await seesAllSales(db, viewer);
  const people = await reportPeople(db, viewer, seeAll);
  const ids = people.map((p) => p.id);
  const focus = focusUserId && ids.includes(focusUserId) ? focusUserId : undefined;
  const { start, end } = periodRange(year, month);
  const yearRange = periodRange(year, 0);

  const [opportunities, activities, targets] = await Promise.all([
    db.salesOpportunity.findMany({
      where: { ...(await visibleOpportunityWhere(db, viewer)), ownerId: { in: ids } },
      select: { ownerId: true, status: true, stage: true, amount: true, closedDate: true, createdAt: true, lostReason: true },
    }),
    db.salesActivity.findMany({
      where: {
        ...(await visibleActivityWhere(db, viewer)),
        ownerId: { in: ids },
        status: "DONE",
        scheduledAt: { gte: jakartaDateTime(yearRange.start, "00:00"), lte: jakartaDateTime(yearRange.end, "23:59") },
      },
      select: { ownerId: true, scheduledAt: true },
    }),
    loadTargets(db, year, ids),
  ]);
  const closed = opportunities.map((o) => ({ ...o, amount: Number(o.amount), closed: o.closedDate ? toJakartaIsoDate(o.closedDate) : null, created: toJakartaIsoDate(o.createdAt) }));
  const inRange = (iso: string | null, from: string, to: string) => iso !== null && iso >= from && iso <= to;

  const rows: ReportRow[] = people.map((person) => {
    const mine = closed.filter((o) => o.ownerId === person.id);
    const won = mine.filter((o) => o.status === "WON" && inRange(o.closed, start, end));
    const lost = mine.filter((o) => o.status === "LOST" && inRange(o.closed, start, end));
    const pending = mine.filter((o) => o.status === "PENDING");
    const wonAmount = won.reduce((sum, o) => sum + o.amount, 0);
    const target = effectiveTarget(targets.get(person.id)!, month);
    return {
      id: person.id,
      name: person.name,
      target: target.amount,
      targetDerived: target.derived,
      wonAmount,
      wonCount: won.length,
      lostCount: lost.length,
      winRate: pct(won.length, won.length + lost.length),
      achievement: target.amount ? pct(wonAmount, target.amount) : null,
      newCount: mine.filter((o) => inRange(o.created, start, end)).length,
      pendingAmount: pending.reduce((sum, o) => sum + o.amount, 0),
      weightedAmount: pending.reduce((sum, o) => sum + weightedAmount(o.amount, o.stage, o.status), 0),
      activitiesDone: activities.filter((a) => a.ownerId === person.id && inRange(toJakartaIsoDate(a.scheduledAt), start, end)).length,
    };
  });

  const sumOf = (key: keyof ReportRow) => rows.reduce((sum, row) => sum + ((row[key] as number | null) ?? 0), 0);
  const teamTarget = rows.some((row) => row.target !== null) ? sumOf("target") : null;
  const wonCount = sumOf("wonCount");
  const lostCount = sumOf("lostCount");
  const targetedWonAmount = rows.filter((row) => row.target !== null).reduce((sum, row) => sum + row.wonAmount, 0);
  const total = {
    target: teamTarget,
    wonAmount: sumOf("wonAmount"),
    wonCount,
    lostCount,
    winRate: pct(wonCount, wonCount + lostCount),
    // Pencapaian tim hanya dari sales yang punya target (Win sales tanpa target tidak menggelembungkan persentase).
    targetedWonAmount,
    achievement: teamTarget ? pct(targetedWonAmount, teamTarget) : null,
    newCount: sumOf("newCount"),
    pendingAmount: sumOf("pendingAmount"),
    weightedAmount: sumOf("weightedAmount"),
    activitiesDone: sumOf("activitiesDone"),
  };

  // Rincian bulanan (grafik): Win & target per bulan untuk satu sales atau semua yang terlihat.
  const chartIds = focus ? [focus] : ids;
  const monthly = Array.from({ length: 12 }, (_, index) => {
    const m = index + 1;
    const range = periodRange(year, m);
    const won = closed.filter((o) => chartIds.includes(o.ownerId) && o.status === "WON" && inRange(o.closed, range.start, range.end));
    const monthTargets = chartIds.map((id) => effectiveTarget(targets.get(id)!, m).amount).filter((t): t is number => t !== null);
    return { month: m, wonAmount: won.reduce((sum, o) => sum + o.amount, 0), wonCount: won.length, target: monthTargets.length ? monthTargets.reduce((a, b) => a + b, 0) : null };
  });

  // Alasan Lost terbanyak di periode (evaluasi).
  const reasons = new Map<string, number>();
  for (const o of closed) {
    if (o.status === "LOST" && inRange(o.closed, start, end) && o.lostReason) reasons.set(o.lostReason, (reasons.get(o.lostReason) ?? 0) + 1);
  }
  const lostReasons = [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, "id"));

  return { rows, total, monthly, lostReasons, seesAll: seeAll, focusUserId: focus ?? null };
}

/** Pipeline per stage (opportunity Pending yang terlihat): jumlah, nilai, dan forecast tertimbang. */
export async function pipelineByStage(db: Db, viewer: Actor) {
  const pending = await db.salesOpportunity.findMany({
    where: { ...(await visibleOpportunityWhere(db, viewer)), status: "PENDING" },
    select: { stage: true, amount: true },
  });
  return SALES_STAGES.map((stage) => {
    const items = pending.filter((o) => o.stage === stage);
    const amount = items.reduce((sum, o) => sum + Number(o.amount), 0);
    return { stage, count: items.length, amount, weighted: weightedAmount(amount, stage, "PENDING") };
  });
}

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
