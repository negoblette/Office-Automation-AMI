import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/lib/services/access";
import { approveRequest } from "@/lib/services/approval";
import { filterOvertimeApprovals, isNightLocked, isOvertimeApprovalRequest, isOvertimeReimbursement } from "@/lib/services/night-lock";
import { finishOvertime, startOvertime } from "@/lib/services/overtime";
import { saveCustomer, saveProject } from "@/lib/services/project";
import { saveReimbursementDraft, submitReimbursement } from "@/lib/services/reimbursement";
import { overtimeFinishSchema } from "@/lib/validators/overtime";
import { projectSchema } from "@/lib/validators/project";
import { reimbursementSchema } from "@/lib/validators/reimbursement";
import { createTestEmployee, testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
const actors: Record<string, Actor> = {};

beforeEach(async () => {
  u = await resetAndSeed();
  for (const [key, id] of Object.entries(u)) {
    const user = await testDb.user.findUniqueOrThrow({ where: { id } });
    actors[key] = { id: user.id, role: user.role, employeeId: user.employeeId };
  }
});

afterAll(async () => {
  await testDb.$disconnect();
});

const at = (iso: string) => new Date(`${iso}+07:00`);

describe("kunci jam malam Engineer (2026-12-07)", () => {
  it("hanya divisi Engineer (staf & approver), Admin & divisi lain tidak", async () => {
    const monday = at("2026-12-07T21:00:00");
    expect(await isNightLocked(testDb, actors.andi, monday)).toBe(true);
    expect(await isNightLocked(testDb, actors.yosep, monday)).toBe(true);
    expect(await isNightLocked(testDb, actors.sinta, monday)).toBe(false);
    expect(await isNightLocked(testDb, actors.darwin, monday)).toBe(false);
    expect(await isNightLocked(testDb, actors.rudy, monday)).toBe(false);
    const engineerAdmin = await createTestEmployee({ fullName: "Admin Engineer", email: "admin.eng@artha-mitra.local", division: "ENGINEER", role: "ADMIN" });
    expect(await isNightLocked(testDb, { role: "ADMIN", employeeId: engineerAdmin.employeeId }, monday)).toBe(false);
    // Akun tanpa data karyawan tidak punya divisi.
    expect(await isNightLocked(testDb, { role: "STAFF", employeeId: null }, monday)).toBe(false);
  });

  it("jam 20.00–06.00 pada malam hari kerja", async () => {
    const locked = (iso: string) => isNightLocked(testDb, actors.andi, at(iso));
    expect(await locked("2026-12-07T19:59:00")).toBe(false);
    expect(await locked("2026-12-07T20:00:00")).toBe(true);
    expect(await locked("2026-12-08T05:59:00")).toBe(true); // Selasa dini hari = malam Senin
    expect(await locked("2026-12-08T06:00:00")).toBe(false);
    expect(await locked("2026-12-11T20:00:00")).toBe(true); // Jumat malam
    expect(await locked("2026-12-12T05:00:00")).toBe(true); // Sabtu dini hari = malam Jumat
    expect(await locked("2026-12-12T21:00:00")).toBe(false); // Sabtu malam
    expect(await locked("2026-12-13T21:00:00")).toBe(false); // Minggu malam
    expect(await locked("2026-12-14T05:00:00")).toBe(false); // Senin dini hari = malam Minggu
  });

  it("malam hari libur tidak terkunci; libur yang dihapus tidak dihitung", async () => {
    await testDb.holiday.deleteMany({ where: { date: new Date("2026-12-09T00:00:00Z") } });
    const holiday = await testDb.holiday.create({ data: { date: new Date("2026-12-09T00:00:00Z"), name: "Libur Uji" } });
    expect(await isNightLocked(testDb, actors.andi, at("2026-12-09T22:00:00"))).toBe(false);
    expect(await isNightLocked(testDb, actors.andi, at("2026-12-10T05:00:00"))).toBe(false);
    expect(await isNightLocked(testDb, actors.andi, at("2026-12-10T21:00:00"))).toBe(true); // malam setelahnya hari kerja
    await testDb.holiday.update({ where: { id: holiday.id }, data: { deletedAt: new Date() } });
    expect(await isNightLocked(testDb, actors.andi, at("2026-12-09T22:00:00"))).toBe(true);
  });

  it("pengajuan yang tetap bisa diproses: overtime, planning overtime, reimburse overtime", async () => {
    const customerId = (await saveCustomer(testDb, u.ika, null, "PT Maju Selaras")).id;
    const projectId = (await saveProject(testDb, u.ika, null, projectSchema.parse({ customerId, code: "PRJ-01", name: "Core Network", type: "RUNNING", isActive: true }))).id;
    const session = await startOvertime(testDb, actors.andi, at("2026-10-20T18:00"));
    await finishOvertime(testDb, actors.andi, session.id, overtimeFinishSchema.parse({ customerId, projectId, activity: "Migrasi router" }), at("2026-10-20T19:00"));
    const overtimeRequest = await testDb.approvalRequest.findUniqueOrThrow({ where: { module_entityId: { module: "OVERTIME", entityId: session.id } } });
    await approveRequest(testDb, { requestId: overtimeRequest.id, actorId: u.yosep });

    const { reimbursementId } = await saveReimbursementDraft(testDb, actors.andi, null, reimbursementSchema.parse({ note: "", items: [], overtimeIds: [session.id] }));
    expect(await isOvertimeReimbursement(testDb, reimbursementId)).toBe(true);
    expect(await isOvertimeReimbursement(testDb, "bukan-overtime")).toBe(false);
    await submitReimbursement(testDb, actors.andi, reimbursementId);
    const reimburseRequest = await testDb.approvalRequest.findUniqueOrThrow({ where: { module_entityId: { module: "REIMBURSE", entityId: reimbursementId } } });

    expect(await isOvertimeApprovalRequest(testDb, overtimeRequest.id)).toBe(true);
    expect(await isOvertimeApprovalRequest(testDb, reimburseRequest.id)).toBe(true);
    expect(await isOvertimeApprovalRequest(testDb, "tidak-ada")).toBe(false);

    const rows = [
      { module: "OVERTIME" as const, entityId: session.id },
      { module: "OVERTIME_PLAN" as const, entityId: "plan" },
      { module: "REIMBURSE" as const, entityId: reimbursementId },
      { module: "REIMBURSE" as const, entityId: "reimburse-biasa" },
      { module: "LEAVE" as const, entityId: "cuti" },
      { module: "HEALTH" as const, entityId: "klaim" },
    ];
    expect((await filterOvertimeApprovals(testDb, rows)).map((row) => row.entityId)).toEqual([session.id, "plan", reimbursementId]);
  });
});
