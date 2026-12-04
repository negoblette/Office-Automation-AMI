// Status sertifikat (URD CERT-02). Tanggal dibandingkan sebagai kalender Jakarta (YYYY-MM-DD).
import type { StatusVariant } from "@/components/shared/status-badge";

export type CertificateStatus = "ACTIVE" | "EXPIRING" | "EXPIRED" | "LIFETIME";

/** Batas "akan kadaluarsa" & reminder email (CERT-03). */
export const EXPIRY_WARNING_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Selisih hari kalender dari `today` ke `endDate` (negatif jika sudah lewat). */
export function daysUntil(endDate: string, today: string): number {
  return Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / DAY_MS);
}

/**
 * Tanpa end date → seumur hidup. Kadaluarsa jika end date sudah lewat (berlaku s/d
 * end date). Akan kadaluarsa jika sisa ≤ 30 hari.
 */
export function certificateStatus(endDate: string | null, today: string): CertificateStatus {
  if (!endDate) return "LIFETIME";
  const days = daysUntil(endDate, today);
  if (days < 0) return "EXPIRED";
  if (days <= EXPIRY_WARNING_DAYS) return "EXPIRING";
  return "ACTIVE";
}

export const CERTIFICATE_STATUS_BADGE: Record<CertificateStatus, { label: string; variant: StatusVariant }> = {
  ACTIVE: { label: "Aktif", variant: "success" },
  LIFETIME: { label: "Seumur hidup", variant: "success" },
  EXPIRING: { label: "Akan kadaluarsa", variant: "warning" },
  EXPIRED: { label: "Kadaluarsa", variant: "danger" },
};

/**
 * Urutan tampilan sertifikat (2026-12-04, permintaan user): level tertinggi dulu (Level 3 → 1, tanpa level di akhir); yang
 * sudah kadaluarsa selalu paling bawah. Dalam level yang sama: tanggal diambil terbaru dulu.
 */
export function compareCertificates(
  a: { status: CertificateStatus; level: number | null; startDate: string },
  b: { status: CertificateStatus; level: number | null; startDate: string },
): number {
  const expired = Number(a.status === "EXPIRED") - Number(b.status === "EXPIRED");
  if (expired !== 0) return expired;
  const level = (b.level ?? 0) - (a.level ?? 0);
  if (level !== 0) return level;
  return b.startDate.localeCompare(a.startDate);
}
