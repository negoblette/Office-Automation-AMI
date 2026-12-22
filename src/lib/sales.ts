// Konstanta Portal Sales (2026-12-01) yang dipakai server & browser: stage pipeline, probabilitas (win rate), status,
// periode termin, dan hitungan nilai opportunity.
import type {
  CompanyRole,
  SalesItemCategory,
  SalesLicenseTerm,
  SalesOpportunityStatus,
  SalesPaymentMode,
  SalesProcess,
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

/** Sales process opportunity (2026-12-04, istilah user). */
export const SALES_PROCESS_LABEL: Record<SalesProcess, string> = {
  NEW_CUSTOMER: "New Customer",
  NEW_SOLUTION: "New Solution",
  EXPANSION: "Expansion",
  RENEWAL: "Renewal",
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

/** Bagian ÷ total dalam persen, satu desimal; null bila total 0. */
export function sharePercent(part: number, total: number): number | null {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : null;
}

/** Persentase gross profit = GP ÷ total (2026-12-10). */
export const grossProfitPercent = sharePercent;

/** "25,5%" / "—". */
export function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("id-ID")}%`;
}

// ---------------------------------------------------------------------
// Item: jenis, license, services, cara bayar (2026-12-02)
// ---------------------------------------------------------------------

/**
 * Jenis item di tampilan (2026-12-10, istilah user): Hardware, Non Hardware (Perpetual / Subscription / Principal Warranty),
 * Services (Internal / External). Di database Non Hardware tetap `LICENSE` + `licenseTerm` atau `WARRANTY`. "Lainnya" hanya untuk
 * item lama; tidak ditawarkan lagi untuk item baru.
 */
export type SalesItemGroup = "HARDWARE" | "NON_HARDWARE" | "SERVICE" | "OTHER";

export const SALES_ITEM_GROUP_LABEL: Record<SalesItemGroup, string> = {
  HARDWARE: "Hardware",
  NON_HARDWARE: "Non Hardware",
  SERVICE: "Services",
  OTHER: "Lainnya",
};

export function itemGroup(category: SalesItemCategory): SalesItemGroup {
  return category === "LICENSE" || category === "WARRANTY" ? "NON_HARDWARE" : category;
}

export const PRINCIPAL_WARRANTY_LABEL = "Principal Warranty";

/** Istilah user (2026-12-04): yearly = Subscription, lifetime = Perpetual. */
export const SALES_LICENSE_TERM_LABEL: Record<SalesLicenseTerm, string> = { YEARLY: "Subscription", LIFETIME: "Perpetual" };

export const SALES_SERVICE_PROVIDER_LABEL: Record<SalesServiceProvider, string> = { LOCAL_AMI: "Internal", EXTERNAL_AMI: "External" };

export const SALES_PAYMENT_MODE_LABEL: Record<SalesPaymentMode, string> = { FULL: "Bayar penuh", INSTALLMENT: "Cicil" };

/** Cara bayar item yang belum diatur (2026-12-04: pembayaran tidak wajib sampai opportunity ditandai Win). */
export const PAYMENT_MODE_UNSET_LABEL = "Belum diatur";

/** Nama tagihan: "Bayar penuh", "Termin 2/3", atau "Seluruh nilai item" (item tanpa termin, `termCount` 0). */
export function billLabel(paymentMode: SalesPaymentMode | null, index: number, termCount: number): string {
  if (paymentMode === "FULL") return "Bayar penuh";
  return termCount ? `Termin ${index + 1}/${termCount}` : "Seluruh nilai item";
}

/** Label perusahaan di master Customer (2026-12-04). */
export const COMPANY_ROLE_LABEL: Record<CompanyRole, string> = { CUSTOMER: "Customer", DISTRIBUTOR: "Distributor", VENDOR: "Vendor", PRINCIPAL: "Principal" };
/** Label yang dipakai sebagai sumber barang item opportunity. */
export const SUPPLIER_ROLES = ["DISTRIBUTOR", "VENDOR", "PRINCIPAL"] as const satisfies readonly CompanyRole[];

/**
 * Perusahaan sendiri (2026-12-04): vendor item Services "Internal" selalu perusahaan ini dan tidak bisa diganti (2026-12-21;
 * `services/sales-company.ts`).
 */
export const AMI_COMPANY_NAME = "PT Artha Mitra Interdata";

/** Saran jenis hardware (isian tetap bebas). */
export const HARDWARE_TYPE_SUGGESTIONS = ["Server", "Storage", "Network / Switch", "Firewall", "PC / Laptop", "Printer", "UPS", "Rack", "Aksesoris"] as const;

/** Keterangan jenis item, mis. "Non Hardware · Subscription", "Services · Internal", "Hardware · Server". */
export function itemCategoryLabel(item: {
  category: SalesItemCategory;
  licenseTerm?: SalesLicenseTerm | null;
  serviceProvider?: SalesServiceProvider | null;
  hardwareType?: string | null;
}): string {
  const detail =
    item.category === "LICENSE" && item.licenseTerm
      ? SALES_LICENSE_TERM_LABEL[item.licenseTerm]
      : item.category === "WARRANTY"
        ? PRINCIPAL_WARRANTY_LABEL
        : item.category === "SERVICE" && item.serviceProvider
          ? SALES_SERVICE_PROVIDER_LABEL[item.serviceProvider]
          : item.category === "HARDWARE"
            ? item.hardwareType
            : null;
  const group = SALES_ITEM_GROUP_LABEL[itemGroup(item.category)];
  return detail ? `${group} · ${detail}` : group;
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

export type BillingUnit = { dueDate: string | null; amount: number; cogs: number; invoicedAt: string | null };

/**
 * COGS per termin (2026-12-04): termin yang COGS-nya diisi memakai nilai itu (mis. vendor minta bayar penuh di muka → termin 1
 * = seluruh COGS, termin lain 0); sisa COGS dibagi ke termin yang kosong sebanding nominalnya (sisa pembulatan di termin
 * kosong terakhir). Isian yang belum valid dihitung 0 (dipakai juga untuk tampilan live form).
 */
export function termCogsSplit(totalCogs: number, terms: readonly { amount: unknown; cogs?: unknown }[]): number[] {
  const explicit = terms.map((term) => {
    if (term.cogs === null || term.cogs === undefined || term.cogs === "") return null;
    const value = Number(term.cogs);
    return Number.isFinite(value) && value >= 0 ? value : null;
  });
  const amounts = terms.map((term) => (Number.isFinite(Number(term.amount)) && Number(term.amount) > 0 ? Number(term.amount) : 0));
  const left = Math.max(totalCogs - explicit.reduce<number>((sum, value) => sum + (value ?? 0), 0), 0);
  const open = explicit.map((value, index) => (value === null ? index : -1)).filter((index) => index >= 0);
  const openAmount = open.reduce((sum, index) => sum + amounts[index], 0);
  let remaining = left;
  return explicit.map((value, index) => {
    if (value !== null) return value;
    const share = index === open.at(-1) ? remaining : openAmount > 0 ? Math.round((left * amounts[index]) / openAmount) : 0;
    remaining -= share;
    return share;
  });
}

/**
 * Tagihan sebuah item (invoice per termin, 2026-12-04 revisi #3): setiap termin = satu tagihan; item tanpa termin (cara bayar
 * belum diatur / bayar penuh tanpa tanggal / cicil belum dijadwalkan) = satu tagihan seluruh nilai item. COGS item dibagi
 * sebanding nilai terminnya, kecuali COGS termin diatur sendiri (`termCogsSplit`).
 */
export function billingUnits(item: {
  quantity: number;
  unitPrice: number;
  unitCost: number | null;
  invoicedAt: string | null;
  terms: readonly { dueDate: string | null; amount: number; cogs?: number | null; invoicedAt: string | null }[];
}): BillingUnit[] {
  const total = item.quantity * item.unitPrice;
  const cogs = item.unitCost === null ? 0 : item.quantity * item.unitCost;
  if (!item.terms.length) return total > 0 ? [{ dueDate: null, amount: total, cogs, invoicedAt: item.invoicedAt }] : [];
  const shares = termCogsSplit(cogs, item.terms);
  return item.terms.map((term, index) => ({ dueDate: term.dueDate, amount: term.amount, cogs: shares[index], invoicedAt: term.invoicedAt }));
}

/**
 * Pengakuan revenue (2026-12-04 revisi #3): hanya tagihan (termin / item tanpa termin) yang sudah di-invoice, diakui di
 * tanggal invoice tagihan itu — termin 2027 baru jadi revenue 2027 saat di-invoice. COGS ikut tagihannya.
 */
export function revenueRecognition(units: readonly BillingUnit[]): { date: string; revenue: number; cogs: number }[] {
  return units.filter((unit) => unit.invoicedAt !== null).map((unit) => ({ date: unit.invoicedAt!, revenue: unit.amount, cogs: unit.cogs }));
}

/** Pembagian nilai menurut tahun jatuh tempo tagihan ("Tanpa tanggal" = `year` null, di akhir). */
export function amountByDueYear(units: readonly { dueDate: string | null; amount: number }[]): { year: number | null; amount: number }[] {
  const years = new Map<number | null, number>();
  for (const unit of units) {
    const year = unit.dueDate ? Number(unit.dueDate.slice(0, 4)) : null;
    years.set(year, (years.get(year) ?? 0) + unit.amount);
  }
  return [...years.entries()].map(([year, amount]) => ({ year, amount })).sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
}

export type DueMonth = { month: number; count: number; amount: number };
export type DueYear = { year: number | null; count: number; amount: number; months: DueMonth[] };

/** Tagihan per tahun lalu per bulan jatuh tempo (tab Pending Invoice, 2026-12-21); tanpa tanggal = `year` null tanpa bulan, di akhir. */
export function amountByDueMonth(units: readonly { dueDate: string | null; amount: number }[]): DueYear[] {
  const years = new Map<number | null, DueYear>();
  for (const unit of units) {
    const year = unit.dueDate ? Number(unit.dueDate.slice(0, 4)) : null;
    const entry = years.get(year) ?? { year, count: 0, amount: 0, months: [] };
    entry.count += 1;
    entry.amount += unit.amount;
    if (unit.dueDate) {
      const month = Number(unit.dueDate.slice(5, 7));
      let bucket = entry.months.find((m) => m.month === month);
      if (!bucket) entry.months.push((bucket = { month, count: 0, amount: 0 }));
      bucket.count += 1;
      bucket.amount += unit.amount;
    }
    years.set(year, entry);
  }
  for (const entry of years.values()) entry.months.sort((a, b) => a.month - b.month);
  return [...years.values()].sort((a, b) => (a.year ?? 9999) - (b.year ?? 9999));
}

// ---------------------------------------------------------------------
// Target & laporan (Tahap 5)
// ---------------------------------------------------------------------

export const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"] as const;
/** "Q1 (Jan–Mar)". */
export const quarterLabel = (quarter: number) => `Q${quarter} (${MONTH_SHORT[quarter * 3 - 3]}–${MONTH_SHORT[quarter * 3 - 1]})`;
export const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"] as const;

const compactNumber = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

/** Rupiah ringkas untuk sumbu & label grafik: "Rp 1,2 M", "Rp 350 jt", "Rp 75 rb". Nilai lengkap tetap di tooltip/tabel. */
export function formatCompactRupiah(amount: number): string {
  const abs = Math.abs(amount);
  const rp = amount < 0 ? "-Rp" : "Rp"; // sama dengan formatRupiah
  if (abs >= 1e12) return `${rp} ${compactNumber.format(abs / 1e12)} T`;
  if (abs >= 1e9) return `${rp} ${compactNumber.format(abs / 1e9)} M`;
  if (abs >= 1e6) return `${rp} ${compactNumber.format(abs / 1e6)} jt`;
  if (abs >= 1e3) return `${rp} ${compactNumber.format(abs / 1e3)} rb`;
  return `${rp} ${compactNumber.format(abs)}`;
}

/** Batas atas sumbu yang "bulat" (1, 2, 2,5, 5 × 10^n) di atas nilai maksimum. */
export function niceAxisMax(max: number): number {
  if (max <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(max));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= max) ?? 10;
  return step * power;
}
