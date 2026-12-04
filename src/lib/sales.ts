// Konstanta Portal Sales (2026-12-01) yang dipakai server & browser: stage pipeline, probabilitas (win rate), status,
// periode termin, dan hitungan nilai opportunity.
import type {
  CompanyRole,
  SalesActivityStatus,
  SalesActivityType,
  SalesItemCategory,
  SalesLicenseTerm,
  SalesOpportunityStatus,
  SalesPaymentMode,
  SalesServiceProvider,
  SalesStage,
} from "@/generated/prisma/enums";

/** Urutan stage pipeline; probabilitas naik setiap stage maju (keputusan user 2026-12-01). */
export const SALES_STAGES = ["PROSPECT", "QUALIFICATION", "PRESENTATION", "PROPOSAL", "NEGOTIATION"] as const satisfies readonly SalesStage[];

export const SALES_STAGE_LABEL: Record<SalesStage, string> = {
  PROSPECT: "Prospek",
  QUALIFICATION: "Kualifikasi",
  PRESENTATION: "Presentasi / Demo",
  PROPOSAL: "Penawaran",
  NEGOTIATION: "Negosiasi",
};

/** Probabilitas menang (%) per stage selama status Pending. Win = 100%, Lost = 0%. */
export const SALES_STAGE_PROBABILITY: Record<SalesStage, number> = {
  PROSPECT: 10,
  QUALIFICATION: 25,
  PRESENTATION: 40,
  PROPOSAL: 60,
  NEGOTIATION: 80,
};

/** Istilah user: Pending / Win / Lost. */
export const OPPORTUNITY_STATUS_LABEL: Record<SalesOpportunityStatus, string> = {
  PENDING: "Pending",
  WON: "Win",
  LOST: "Lost",
};

export const OPPORTUNITY_STATUS_VARIANT = { PENDING: "pending", WON: "success", LOST: "danger" } as const satisfies Record<SalesOpportunityStatus, string>;

/** Alasan Lost yang sering dipakai (saran; isian bebas tetap boleh). */
export const LOST_REASON_SUGGESTIONS = [
  "Harga tidak masuk",
  "Kalah dari kompetitor",
  "Budget customer tidak ada / ditunda",
  "Proyek dibatalkan customer",
  "Tidak ada keputusan dari customer",
  "Spesifikasi tidak sesuai",
] as const;

/** Win rate opportunity: Win 100%, Lost 0%, Pending = probabilitas stage-nya. */
export function winProbability(stage: SalesStage, status: SalesOpportunityStatus): number {
  if (status === "WON") return 100;
  if (status === "LOST") return 0;
  return SALES_STAGE_PROBABILITY[stage];
}

/** Nilai tertimbang (forecast) = nilai × win rate. */
export function weightedAmount(amount: number, stage: SalesStage, status: SalesOpportunityStatus): number {
  return Math.round((amount * winProbability(stage, status)) / 100);
}

/** Nilai opportunity = Σ quantity × harga satuan. Isian yang belum valid dihitung 0 (dipakai juga untuk tampilan live form). */
export function opportunityTotal(items: readonly { quantity: unknown; unitPrice: unknown }[]): number {
  return items.reduce((total, item) => {
    const quantity = Number(item.quantity);
    const unitPrice = Number(item.unitPrice);
    return Number.isFinite(quantity) && Number.isFinite(unitPrice) && quantity > 0 && unitPrice > 0 ? total + quantity * unitPrice : total;
  }, 0);
}

/** COGS opportunity = Σ quantity × harga beli (item tanpa harga beli dihitung 0). */
export function opportunityCogs(items: readonly { quantity: unknown; unitCost: unknown }[]): number {
  return opportunityTotal(items.map((item) => ({ quantity: item.quantity, unitPrice: item.unitCost })));
}

/**
 * Nama tampilan opportunity: "<Customer> - <Nama opti>" (2026-12-02). Sementara memakai nama lengkap customer; nanti bisa
 * diganti kode singkat (mis. BDI) tanpa mengubah data karena yang disimpan hanya nama opti.
 */
export function opportunityTitle(customerName: string, name: string): string {
  return `${customerName} - ${name}`;
}

// ---------------------------------------------------------------------
// Item: jenis, license, services, cara bayar (2026-12-02)
// ---------------------------------------------------------------------

export const SALES_ITEM_CATEGORY_LABEL: Record<SalesItemCategory, string> = {
  HARDWARE: "Hardware",
  LICENSE: "License",
  WARRANTY: "Warranty",
  SERVICE: "Services",
  OTHER: "Lainnya",
};

/** Istilah user (2026-12-04): yearly = Subscription, lifetime = Perpetual. */
export const SALES_LICENSE_TERM_LABEL: Record<SalesLicenseTerm, string> = { YEARLY: "Subscription", LIFETIME: "Perpetual" };

export const SALES_SERVICE_PROVIDER_LABEL: Record<SalesServiceProvider, string> = { LOCAL_AMI: "Local AMI", EXTERNAL_AMI: "External AMI" };

export const SALES_PAYMENT_MODE_LABEL: Record<SalesPaymentMode, string> = { FULL: "Bayar penuh", INSTALLMENT: "Cicil" };

/** Cara bayar item yang belum diatur (2026-12-04: pembayaran tidak wajib). */
export const PAYMENT_MODE_UNSET_LABEL = "Belum diatur";

/** Label perusahaan di master Customer (2026-12-04). */
export const COMPANY_ROLE_LABEL: Record<CompanyRole, string> = { CUSTOMER: "Customer", DISTRIBUTOR: "Distributor", VENDOR: "Vendor", PRINCIPAL: "Principal" };
/** Label yang dipakai sebagai sumber barang item opportunity. */
export const SUPPLIER_ROLES = ["DISTRIBUTOR", "VENDOR", "PRINCIPAL"] as const satisfies readonly CompanyRole[];

/** Saran jenis hardware (isian tetap bebas). */
export const HARDWARE_TYPE_SUGGESTIONS = ["Server", "Storage", "Network / Switch", "Firewall", "PC / Laptop", "Printer", "UPS", "Rack", "Aksesoris"] as const;

/** Keterangan jenis item, mis. "License · Yearly", "Services · External AMI", "Hardware · Server". */
export function itemCategoryLabel(item: {
  category: SalesItemCategory;
  licenseTerm?: SalesLicenseTerm | null;
  serviceProvider?: SalesServiceProvider | null;
  hardwareType?: string | null;
}): string {
  const detail =
    item.category === "LICENSE" && item.licenseTerm
      ? SALES_LICENSE_TERM_LABEL[item.licenseTerm]
      : item.category === "SERVICE" && item.serviceProvider
        ? SALES_SERVICE_PROVIDER_LABEL[item.serviceProvider]
        : item.category === "HARDWARE"
          ? item.hardwareType
          : null;
  return detail ? `${SALES_ITEM_CATEGORY_LABEL[item.category]} · ${detail}` : SALES_ITEM_CATEGORY_LABEL[item.category];
}

export type ScheduleEntry = { dueDate: string | null; itemLabel: string; amount: number; note: string | null; mode: SalesPaymentMode };

/**
 * Jadwal pembayaran gabungan dari termin semua item (dipakai form & detail): termin bertanggal urut tanggal, termin cicilan
 * tanpa tanggal di akhir. `unscheduled` = nilai item yang cara bayarnya belum diatur / bayar penuh tanpa tanggal / cicilan
 * tanpa termin.
 */
export function paymentSchedule(
  items: readonly {
    description: string;
    quantity: unknown;
    unitPrice: unknown;
    paymentMode: SalesPaymentMode | null;
    fullDueDate?: string | null;
    installments?: readonly { dueDate: string | null; amount: unknown; note?: string | null }[];
  }[],
): { entries: ScheduleEntry[]; unscheduled: number } {
  const entries: ScheduleEntry[] = [];
  let unscheduled = 0;
  items.forEach((item, index) => {
    const itemLabel = item.description?.trim() || `Item ${index + 1}`;
    const total = opportunityTotal([item]);
    if (item.paymentMode === "FULL" && item.fullDueDate) {
      entries.push({ dueDate: item.fullDueDate, itemLabel, amount: total, note: null, mode: "FULL" });
    } else if (item.paymentMode === "INSTALLMENT" && (item.installments ?? []).length) {
      for (const term of item.installments ?? []) {
        entries.push({ dueDate: term.dueDate || null, itemLabel, amount: Number(term.amount) || 0, note: term.note ?? null, mode: "INSTALLMENT" });
      }
    } else {
      unscheduled += total;
    }
  });
  entries.sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") || a.itemLabel.localeCompare(b.itemLabel, "id"));
  return { entries, unscheduled };
}

/**
 * Pengakuan revenue opportunity yang sudah di-invoice (2026-12-04, keputusan user: "pembayaran tahun 2027 jangan masuk
 * revenue 2026"): termin bertanggal diakui di tanggal terminnya; bagian yang belum terjadwal (cara bayar belum diatur,
 * bayar penuh / cicilan tanpa tanggal) diakui di tanggal invoice. COGS item ikut dibagi sebanding nilai terminnya.
 */
export function revenueRecognition(
  items: readonly { quantity: number; unitPrice: number; unitCost: number | null; terms: readonly { dueDate: string | null; amount: number }[] }[],
  invoiceDate: string,
): { date: string; revenue: number; cogs: number }[] {
  const parts: { date: string; revenue: number; cogs: number }[] = [];
  for (const item of items) {
    const total = item.quantity * item.unitPrice;
    const cogs = item.unitCost === null ? 0 : item.quantity * item.unitCost;
    if (total <= 0) continue;
    let recognized = 0;
    let cogsRecognized = 0;
    for (const term of item.terms) {
      if (!term.dueDate || term.amount <= 0) continue;
      const share = Math.round((cogs * term.amount) / total);
      parts.push({ date: term.dueDate, revenue: term.amount, cogs: share });
      recognized += term.amount;
      cogsRecognized += share;
    }
    if (total - recognized > 0) parts.push({ date: invoiceDate, revenue: total - recognized, cogs: cogs - cogsRecognized });
  }
  return parts;
}

// ---------------------------------------------------------------------
// Aktivitas (Tahap 4)
// ---------------------------------------------------------------------

export const SALES_ACTIVITY_TYPE_LABEL: Record<SalesActivityType, string> = {
  CALL: "Telepon",
  MEETING: "Meeting",
  VISIT: "Kunjungan",
  EMAIL: "Email",
  DEMO: "Presentasi / Demo",
  OTHER: "Lainnya",
};

export const SALES_ACTIVITY_STATUS_LABEL: Record<SalesActivityStatus, string> = {
  PLANNED: "Rencana",
  DONE: "Selesai",
  CANCELLED: "Batal",
};

export const SALES_ACTIVITY_STATUS_VARIANT = { PLANNED: "pending", DONE: "success", CANCELLED: "neutral" } as const satisfies Record<SalesActivityStatus, string>;

/** Rencana yang waktunya sudah lewat = terlambat (belum ditandai Selesai/Batal). */
export function isActivityOverdue(activity: { status: SalesActivityStatus; scheduledAt: Date | string }, now: Date = new Date()): boolean {
  return activity.status === "PLANNED" && new Date(activity.scheduledAt).getTime() < now.getTime();
}

// ---------------------------------------------------------------------
// Target & laporan (Tahap 5)
// ---------------------------------------------------------------------

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;
export const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"] as const;

const compactNumber = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

/** Rupiah ringkas untuk sumbu & label grafik: "Rp 1,2 M", "Rp 350 jt", "Rp 75 rb". Nilai lengkap tetap di tooltip/tabel. */
export function formatCompactRupiah(amount: number): string {
  const abs = Math.abs(amount);
  if (abs >= 1e12) return `Rp ${compactNumber.format(amount / 1e12)} T`;
  if (abs >= 1e9) return `Rp ${compactNumber.format(amount / 1e9)} M`;
  if (abs >= 1e6) return `Rp ${compactNumber.format(amount / 1e6)} jt`;
  if (abs >= 1e3) return `Rp ${compactNumber.format(amount / 1e3)} rb`;
  return `Rp ${compactNumber.format(amount)}`;
}

/** Batas atas sumbu yang "bulat" (1, 2, 2,5, 5 × 10^n) di atas nilai maksimum. */
export function niceAxisMax(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= max) ?? 10;
  return step * power;
}
