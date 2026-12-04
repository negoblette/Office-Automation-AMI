import { describe, expect, it } from "vitest";
import { certificateStatus, compareCertificates, daysUntil } from "@/lib/certificate-status";

describe("certificateStatus (CERT-02)", () => {
  const today = "2026-09-24";

  it.each([
    [null, "LIFETIME"],
    ["2027-09-24", "ACTIVE"],
    ["2026-10-25", "ACTIVE"], // 31 hari lagi
    ["2026-10-24", "EXPIRING"], // tepat 30 hari lagi
    ["2026-09-25", "EXPIRING"],
    ["2026-09-24", "EXPIRING"], // hari terakhir berlaku
    ["2026-09-23", "EXPIRED"],
    ["2020-01-01", "EXPIRED"],
  ] as const)("end date %s → %s", (endDate, expected) => {
    expect(certificateStatus(endDate, today)).toBe(expected);
  });

  it("daysUntil tahan pergantian bulan & tahun kabisat", () => {
    expect(daysUntil("2028-03-01", "2028-02-28")).toBe(2);
    expect(daysUntil("2026-09-01", "2026-09-24")).toBe(-23);
  });
});

describe("compareCertificates (urutan tampilan, 2026-12-04)", () => {
  it("level tertinggi dulu, tanpa level di akhir, kadaluarsa paling bawah; level sama → terbaru dulu", () => {
    const certs = [
      { name: "A", level: 1, status: "LIFETIME", startDate: "2026-06-02" },
      { name: "B", level: 2, status: "EXPIRED", startDate: "2025-01-01" },
      { name: "C", level: 2, status: "ACTIVE", startDate: "2026-03-13" },
      { name: "D", level: 3, status: "EXPIRING", startDate: "2024-01-01" },
      { name: "E", level: 2, status: "LIFETIME", startDate: "2026-03-31" },
      { name: "F", level: null, status: "ACTIVE", startDate: "2026-01-01" },
      { name: "G", level: 3, status: "EXPIRED", startDate: "2026-01-01" },
    ] as const;
    expect([...certs].sort(compareCertificates).map((c) => c.name)).toEqual(["D", "E", "C", "A", "F", "G", "B"]);
  });
});
