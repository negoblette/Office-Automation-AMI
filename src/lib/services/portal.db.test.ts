import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { canUseSalesPortal, isPortal, isSalesEmployee } from "@/lib/services/portal";
import { testDb } from "@/test/db";
import { resetAndSeed } from "@/test/seed";

let u: Record<string, string>;
const viewer = async (key: string) => testDb.user.findUniqueOrThrow({ where: { id: u[key] }, select: { role: true, employeeId: true } });

beforeEach(async () => {
  u = await resetAndSeed();
});

afterAll(async () => {
  await testDb.$disconnect();
});

describe("Portal Sales (2026-12-01)", () => {
  it("hanya divisi Sales (Staf maupun Approver) dan Admin; Engineer & Umum ditolak", async () => {
    expect(await canUseSalesPortal(testDb, await viewer("sinta"))).toBe(true); // Staf Sales
    expect(await canUseSalesPortal(testDb, await viewer("darwin"))).toBe(true); // Approver Sales
    expect(await canUseSalesPortal(testDb, await viewer("ika"))).toBe(true); // Admin (divisi Umum)
    expect(await canUseSalesPortal(testDb, await viewer("andi"))).toBe(false); // Engineer
    expect(await canUseSalesPortal(testDb, await viewer("devi"))).toBe(false); // Umum
    expect(await canUseSalesPortal(testDb, { role: "STAFF", employeeId: null })).toBe(false);
    expect(await canUseSalesPortal(testDb, { role: "ADMIN", employeeId: null })).toBe(true); // super admin tanpa data karyawan
  });

  it("menu Portal Sales di Dashboard Umum hanya untuk akun Sales, bukan Admin", async () => {
    expect(await isSalesEmployee(testDb, (await viewer("sinta")).employeeId)).toBe(true);
    expect(await isSalesEmployee(testDb, (await viewer("darwin")).employeeId)).toBe(true);
    expect(await isSalesEmployee(testDb, (await viewer("ika")).employeeId)).toBe(false); // Admin: tetap bisa lewat Login Sales
    expect(await isSalesEmployee(testDb, (await viewer("andi")).employeeId)).toBe(false);
    expect(await isSalesEmployee(testDb, null)).toBe(false);
  });

  it("karyawan Sales yang sudah resign ditolak", async () => {
    const sinta = await viewer("sinta");
    await testDb.employee.update({ where: { id: sinta.employeeId! }, data: { status: "RESIGNED" } });
    expect(await canUseSalesPortal(testDb, sinta)).toBe(false);
  });

  it("portal yang dikenal hanya sales (Engineer belum ada)", () => {
    expect(isPortal("sales")).toBe(true);
    expect(isPortal("engineer")).toBe(false);
    expect(isPortal(undefined)).toBe(false);
  });
});
