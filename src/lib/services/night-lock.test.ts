import { describe, expect, it } from "vitest";
import { nightLockDate } from "@/lib/services/night-lock";

const at = (iso: string) => new Date(`${iso}+07:00`);

describe("nightLockDate (kunci jam malam 20.00–06.00 WIB)", () => {
  it("≥ 20.00 → tanggal hari itu", () => {
    expect(nightLockDate(at("2026-12-07T20:00:00"))).toBe("2026-12-07");
    expect(nightLockDate(at("2026-12-07T23:59:59"))).toBe("2026-12-07");
  });

  it("< 06.00 → malam milik hari sebelumnya (juga lintas bulan/tahun)", () => {
    expect(nightLockDate(at("2026-12-08T00:00:00"))).toBe("2026-12-07");
    expect(nightLockDate(at("2026-12-08T05:59:59"))).toBe("2026-12-07");
    expect(nightLockDate(at("2027-01-01T03:00:00"))).toBe("2026-12-31");
  });

  it("06.00–19.59 → tidak terkunci", () => {
    expect(nightLockDate(at("2026-12-08T06:00:00"))).toBeNull();
    expect(nightLockDate(at("2026-12-07T12:00:00"))).toBeNull();
    expect(nightLockDate(at("2026-12-07T19:59:59"))).toBeNull();
  });
});
