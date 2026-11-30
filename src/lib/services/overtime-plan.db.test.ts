import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { toJakartaIsoDate } from "@/lib/format";
import type { Actor } from "@/lib/services/access";
import { approveRequest, rejectRequest, revokeApproval } from "@/lib/services/approval";
import { listMyApprovalQueue } from "@/lib/services/approval-queries";
import { formatDocumentNumber } from "@/lib/services/numbering";
import { finishOvertime, startOvertime } from "@/lib/services/overtime";
import { cancelOvertimePlan, submitOvertimePlan } from "@/lib/services/overtime-plan";
import { listOvertimePlans, listUsablePlans } from "@/lib/services/overtime-plan-queries";
import { listOvertimes } from "@/lib/services/overtime-queries";
import { saveCustomer, saveProject } from "@/lib/services/project";
import { overtimeFinishSchema, overtimePlanSchema } from "@/lib/validators/overtime";
import { projectSchema } from "@/lib/validators/project";
import { testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
const actors: Record<string, Actor> = {};
let customerId: string;
let projectId: string;

beforeEach(async () => {
  u = await resetAndSeed();
  for (const [key, id] of Object.entries(u)) {
    const user = await testDb.user.findUniqueOrThrow({ where: { id } });
    actors[key] = { id: user.id, role: user.role, employeeId: user.employeeId };
  }
  customerId = (await saveCustomer(testDb, u.ika, null, "PT Maju Selaras")).id;
  projectId = (await saveProject(testDb, u.ika, null, projectSchema.parse({ customerId, code: "PRJ-01", name: "Core Network", type: "RUNNING", isActive: true }))).id;
});

afterAll(async () => {
  await testDb.$disconnect();
});

/** "Hari ini" tetap supaya tanggal planning bisa ditulis apa adanya. */
const TODAY = "2026-10-15";
const at = (iso: string) => new Date(`${iso}+07:00`);
const planInput = (overrides: Record<string, unknown> = {}) =>
  overtimePlanSchema.parse({ startDate: "2026-10-20", endDate: "2026-10-21", startTime: "19:00", endTime: "23:00", customerId, projectId, activity: "Migrasi core switch", ...overrides });
const submit = (actor: Actor, overrides: Record<string, unknown> = {}, planId: string | null = null) => submitOvertimePlan(testDb, actor, planInput(overrides), planId, TODAY);
const approvalOf = (module: "OVERTIME_PLAN" | "OVERTIME", entityId: string) => testDb.approvalRequest.findUnique({ where: { module_entityId: { module, entityId } } });
const plan = (id: string) => testDb.overtimePlan.findUniqueOrThrow({ where: { id } });
/** Nomor OVP ikut bulan pengajuan (jam server), bukan tanggal planning. */
const ovpNumber = (sequence: number) => {
  const [year, month] = toJakartaIsoDate(new Date()).split("-").map(Number);
  return formatDocumentNumber("OVP", year, month, sequence);
};

async function approvedPlan(overrides: Record<string, unknown> = {}) {
  const { planId } = await submit(actors.andi, overrides);
  await approveRequest(testDb, { requestId: (await approvalOf("OVERTIME_PLAN", planId))!.id, actorId: u.yosep });
  return planId;
}

/** Sesi Andi 20 Okt 19:00–22:00, di-clock out dengan / tanpa planning. Gagal clock out → sesinya dihapus lagi. */
async function session(planId: string | null, start = "2026-10-20T19:00", end = "2026-10-20T22:00") {
  const record = await startOvertime(testDb, actors.andi, at(start));
  try {
    await finishOvertime(testDb, actors.andi, record.id, overtimeFinishSchema.parse({ customerId, projectId, activity: "Migrasi", planId: planId ?? "" }), at(end));
  } catch (error) {
    await testDb.overtime.delete({ where: { id: record.id } });
    throw error;
  }
  return record.id;
}

describe("planning overtime (2026-11-30)", () => {
  it("diajukan engineer ke approver Planning Overtime (Ko Yosep); aturan tanggal, jam & customer", async () => {
    await expect(submit(actors.sinta)).rejects.toThrow("Overtime hanya untuk karyawan aktif divisi Engineer");
    await expect(submit(actors.andi, { startDate: "2026-10-14" })).rejects.toThrow("Tanggal mulai tidak boleh sebelum hari ini");
    expect(() => planInput({ endDate: "2026-10-19" })).toThrow("Tanggal selesai tidak boleh sebelum tanggal mulai");
    expect(() => planInput({ endDate: "2026-11-20" })).toThrow("Rentang planning maksimal 31 hari");
    expect(() => planInput({ endTime: "19:00" })).toThrow("Jam selesai tidak boleh sama dengan jam mulai");
    const other = (await saveCustomer(testDb, u.ika, null, "PT Lain")).id;
    await expect(submit(actors.andi, { customerId: other })).rejects.toThrow("Project bukan milik PT Lain");

    // Lewat tengah malam boleh (22:00–02:00).
    const result = await submit(actors.andi, { startTime: "22:00", endTime: "02:00" });
    expect(result).toMatchObject({ number: ovpNumber(1), status: "PENDING" });
    expect(result.notifications).toEqual([expect.objectContaining({ template: "approval-requested", recipientIds: [u.yosep] })]);
    const [row] = await listMyApprovalQueue(testDb, u.yosep);
    expect(row).toMatchObject({ module: "OVERTIME_PLAN", entityNumber: ovpNumber(1), canApprove: true });
    expect(row.summary).toContain("22:00–02:00 (+1 hari)");
    expect(row.summary).toContain("PT Maju Selaras · PRJ-01 - Core Network");
    expect(row.summary).toContain("Migrasi core switch");
  });

  it("disetujui → APPROVED; ditolak → revisi & ajukan ulang dengan nomor sama", async () => {
    const approved = await approvedPlan();
    expect(await plan(approved)).toMatchObject({ status: "APPROVED" });
    await expect(submit(actors.andi, {}, approved)).rejects.toThrow("Hanya planning yang ditolak yang bisa direvisi");

    const { planId: rejected, number } = await submit(actors.andi);
    await rejectRequest(testDb, { requestId: (await approvalOf("OVERTIME_PLAN", rejected))!.id, actorId: u.yosep, reason: "Pakai tanggal 22" });
    expect((await listOvertimePlans(testDb, actors.andi.employeeId, TODAY)).find((p) => p.id === rejected)).toMatchObject({
      status: "REJECTED",
      rejection: expect.objectContaining({ reason: "Pakai tanggal 22" }),
    });
    // Engineer lain tidak bisa merevisi planning orang lain.
    await expect(submit(actors.yosep, {}, rejected)).rejects.toThrow("Planning tidak ditemukan");

    const again = await submit(actors.andi, { startDate: "2026-10-22", endDate: "2026-10-22" }, rejected);
    expect(again.number).toBe(number);
    expect(await plan(rejected)).toMatchObject({ status: "PENDING", startDate: new Date("2026-10-22T00:00:00Z") });
    expect((await approvalOf("OVERTIME_PLAN", rejected))!.status).toBe("PENDING");
  });

  it("dipilih saat Clock Out: hanya planning sendiri yang disetujui & mencakup tanggal sesi; approver sesi melihatnya", async () => {
    const approved = await approvedPlan();
    const { planId: pending } = await submit(actors.andi);
    const outside = await approvedPlan({ startDate: "2026-10-25", endDate: "2026-10-26" });

    await expect(session(pending)).rejects.toThrow("belum disetujui approver");
    await expect(session(outside)).rejects.toThrow("tidak mencakup tanggal overtime ini");
    await expect(session("tidak-ada")).rejects.toThrow("Planning tidak ditemukan");

    const withPlan = await session(approved);
    const withoutPlan = await session(null, "2026-10-21T19:00", "2026-10-21T21:00");
    expect((await testDb.overtime.findUniqueOrThrow({ where: { id: withPlan } })).planId).toBe(approved);
    const rows = await listOvertimes(testDb, actors.andi.employeeId, "2026-10");
    expect(rows.find((r) => r.id === withPlan)!.plan).toMatchObject({ id: approved, label: expect.stringContaining("19:00–23:00") });
    expect(rows.find((r) => r.id === withoutPlan)!.plan).toBeNull();

    const queue = await listMyApprovalQueue(testDb, u.yosep);
    const sessionRow = (id: string) => queue.find((r) => r.module === "OVERTIME" && r.entityId === id)!;
    expect(sessionRow(withPlan).summary).toContain(`Planning ${(await plan(approved)).number}`);
    expect(sessionRow(withoutPlan).headline).toContain("Tanpa planning");

    expect((await listOvertimePlans(testDb, actors.andi.employeeId, TODAY)).find((p) => p.id === approved)!.sessionCount).toBe(1);
    expect((await listUsablePlans(testDb, actors.andi.employeeId!, "2026-10-01")).map((p) => p.value).sort()).toEqual([approved, outside].sort());
  });

  it("dibatalkan pemohon selama belum dipakai sesi; yang menunggu keluar dari antrian approver", async () => {
    const { planId: pending } = await submit(actors.andi);
    await expect(cancelOvertimePlan(testDb, actors.sinta, pending)).rejects.toThrow("Planning tidak ditemukan");
    await cancelOvertimePlan(testDb, actors.andi, pending);
    expect((await plan(pending)).cancelledAt).not.toBeNull();
    expect(await approvalOf("OVERTIME_PLAN", pending)).toBeNull();
    expect(await listMyApprovalQueue(testDb, u.yosep)).toEqual([]);
    await expect(cancelOvertimePlan(testDb, actors.andi, pending)).rejects.toThrow("Planning ini sudah dibatalkan");

    // Disetujui lalu dibatalkan → tidak bisa dipilih sesi; riwayat approval tetap ada; persetujuan tidak bisa dibatalkan.
    const cancelledApproved = await approvedPlan();
    await cancelOvertimePlan(testDb, actors.andi, cancelledApproved);
    expect((await approvalOf("OVERTIME_PLAN", cancelledApproved))!.status).toBe("APPROVED");
    await expect(session(cancelledApproved)).rejects.toThrow("sudah dibatalkan");
    await expect(
      revokeApproval(testDb, { requestId: (await approvalOf("OVERTIME_PLAN", cancelledApproved))!.id, actorId: u.yosep, reason: "Salah" }),
    ).rejects.toThrow("sudah dibatalkan pemohon");
    expect(await listUsablePlans(testDb, actors.andi.employeeId!, "2026-10-01")).toEqual([]);

    // Sudah dipakai sesi → tidak bisa dibatalkan, persetujuannya juga tidak bisa dibatalkan approver.
    const used = await approvedPlan();
    await session(used);
    await expect(cancelOvertimePlan(testDb, actors.andi, used)).rejects.toThrow("sudah dipakai sesi overtime");
    await expect(revokeApproval(testDb, { requestId: (await approvalOf("OVERTIME_PLAN", used))!.id, actorId: u.yosep, reason: "Salah" })).rejects.toThrow(
      "sudah dipakai sesi overtime",
    );

    // Belum dipakai → persetujuan bisa dibatalkan approver (kembali menunggu).
    const unused = await approvedPlan();
    await revokeApproval(testDb, { requestId: (await approvalOf("OVERTIME_PLAN", unused))!.id, actorId: u.yosep, reason: "Tanggal bentrok" });
    expect(await plan(unused)).toMatchObject({ status: "PENDING", approvedAt: null });
  });
});
