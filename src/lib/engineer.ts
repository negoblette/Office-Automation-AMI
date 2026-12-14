// Konstanta & aturan langkah Portal Engineer (2026-12-11) yang dipakai server & browser.
// Presales (Introduce, PoC, Tender) selama opportunity Pending, Implementation setelah Win. Support menyusul.
import type {
  EngineerJobResult,
  EngineerJobStatus,
  EngineerJobStepStatus,
  EngineerJobType,
  SalesOpportunityStatus,
  SalesStage,
} from "@/generated/prisma/enums";
import { SALES_STAGES } from "@/lib/sales";

export const ENGINEER_JOB_TYPE_LABEL: Record<EngineerJobType, string> = {
  INTRODUCE: "Introduce",
  POC: "PoC",
  TENDER: "Tender",
  IMPLEMENTATION: "Implementation",
};

/** Bantuan sebelum opportunity Win. */
export const PRESALES_JOB_TYPES = ["INTRODUCE", "POC", "TENDER"] as const satisfies readonly EngineerJobType[];

/** Semua jenis, urut sesuai alurnya. */
export const ENGINEER_JOB_TYPES = [...PRESALES_JOB_TYPES, "IMPLEMENTATION"] as const satisfies readonly EngineerJobType[];

export type EngineerStepDefinition = {
  code: string;
  label: string;
  dateLabel: string;
  /** Tanggalnya rencana, jadi boleh di masa depan (mis. Jadwal PoC). */
  planned?: boolean;
  /** Bagian dari kelompok langkah, mis. PoC di dalam Tender. */
  group?: string;
  /** Diisi Operational lewat menu Inventaris; engineer hanya bisa melewatinya. */
  operational?: boolean;
  /** Tanggal rencananya diatur engineer lewat "Atur Jadwal". */
  scheduled?: boolean;
  /** Label saat menunggu pihak lain; selama itu pekerjaan tidak dihitung "tanpa kabar". */
  waiting?: string;
  /** Contoh isi catatan, tampil samar di form. */
  noteExample?: string;
};

const POC_STEPS: readonly EngineerStepDefinition[] = [
  { code: "SIZING", label: "Sizing", dateLabel: "Tanggal selesai" },
  { code: "SCHEDULE", label: "Jadwal PoC", dateLabel: "Tanggal PoC", planned: true },
  { code: "EXECUTION", label: "Pelaksanaan PoC", dateLabel: "Tanggal selesai" },
  { code: "REPORT", label: "Presentasi / report hasil", dateLabel: "Tanggal selesai" },
];

/**
 * Langkah per jenis pekerjaan, semuanya boleh dilewati. Dibuat saat pekerjaan diminta; `code` disimpan di database, jangan
 * diubah. Tender memuat langkah PoC (papan tulis: RFP → proposal → klarifikasi → PoC); nego ada di stage Sales.
 */
export const ENGINEER_JOB_STEPS: Record<EngineerJobType, readonly EngineerStepDefinition[]> = {
  INTRODUCE: [{ code: "PRESENTATION", label: "Presentasi / update produk", dateLabel: "Tanggal presentasi" }],
  POC: POC_STEPS,
  TENDER: [
    { code: "RFP", label: "Pelajari RFP", dateLabel: "Tanggal selesai" },
    { code: "PROPOSAL", label: "Proposal teknis", dateLabel: "Tanggal selesai" },
    { code: "CLARIFICATION", label: "Klarifikasi teknis", dateLabel: "Tanggal selesai" },
    ...POC_STEPS.map((step) => ({ ...step, group: "PoC" })),
  ],
  IMPLEMENTATION: [
    { code: "ARRIVAL", label: "Barang datang", dateLabel: "Tanggal datang", operational: true, waiting: "Menunggu barang" },
    { code: "STAGING", label: "Staging", dateLabel: "Tanggal selesai", noteExample: "mis. health check normal, update ke versi terbaru, konfigurasi dasar selesai" },
    { code: "DELIVERY", label: "Pengiriman", dateLabel: "Tanggal kirim", operational: true, scheduled: true, waiting: "Menunggu pengiriman" },
    { code: "INSTALLATION", label: "Implementasi (pasang dan uji)", dateLabel: "Tanggal selesai", scheduled: true, noteExample: "mis. terpasang di rack, failover sudah diuji" },
    { code: "HANDOVER", label: "Transfer knowledge / report", dateLabel: "Tanggal selesai", noteExample: "mis. training 3 admin customer, report terlampir" },
  ],
};

/** Definisi langkah + `fullLabel` = nama yang tetap jelas di luar kelompoknya, mis. "PoC: Sizing". */
export function engineerStepDefinition(type: EngineerJobType, code: string): EngineerStepDefinition & { fullLabel: string } {
  const step = ENGINEER_JOB_STEPS[type].find((item) => item.code === code) ?? { code, label: code, dateLabel: "Tanggal" };
  return { ...step, fullLabel: step.group && !step.label.includes(step.group) ? `${step.group}: ${step.label}` : step.label };
}

export const ENGINEER_JOB_STATUS_LABEL: Record<EngineerJobStatus, string> = {
  REQUESTED: "Menunggu ditunjuk",
  ASSIGNED: "Ditugaskan",
  IN_PROGRESS: "Dikerjakan",
  REVIEW: "Menunggu diperiksa",
  DONE: "Selesai",
  CANCELLED: "Dibatalkan",
};

const ENGINEER_JOB_STATUS_VARIANT = {
  REQUESTED: "pending",
  ASSIGNED: "info",
  IN_PROGRESS: "info",
  REVIEW: "pending",
  DONE: "success",
  CANCELLED: "neutral",
} as const satisfies Record<EngineerJobStatus, string>;

/** Jenis yang punya hasil akhir, jadi bisa dinyatakan gagal di langkah mana pun. Introduce & Implementation tidak. */
export type ResultJobType = Extract<EngineerJobType, "POC" | "TENDER">;
export const hasJobResult = (type: EngineerJobType): type is ResultJobType => type === "POC" || type === "TENDER";

const RESULT_LABEL: Record<ResultJobType, Record<EngineerJobResult, string>> = {
  TENDER: { PASSED: "Lolos teknis", FAILED: "Gagal" },
  POC: { PASSED: "Berhasil", FAILED: "Tidak berhasil" },
};

export function jobResultLabel(type: EngineerJobType, result: EngineerJobResult | null): string | null {
  return result && hasJobResult(type) ? RESULT_LABEL[type][result] : null;
}

/** Label & warna status; pekerjaan selesai yang punya hasil menampilkan hasilnya ("Lolos teknis", "Gagal"). */
export function engineerJobBadge(type: EngineerJobType, status: EngineerJobStatus, result: EngineerJobResult | null) {
  const label = status === "DONE" ? jobResultLabel(type, result) : null;
  if (label) return { label, variant: result === "FAILED" ? ("danger" as const) : ("success" as const) };
  return { label: ENGINEER_JOB_STATUS_LABEL[status], variant: ENGINEER_JOB_STATUS_VARIANT[status] };
}

/** Hasil beserta langkah gagalnya, mis. "Gagal di Klarifikasi teknis"; tanpa hasil → null. */
export function jobOutcome(type: EngineerJobType, result: EngineerJobResult | null, failedStepCode: string | undefined): string | null {
  const label = jobResultLabel(type, result);
  return label && result === "FAILED" && failedStepCode ? `${label} di ${engineerStepDefinition(type, failedStepCode).fullLabel}` : label;
}

/** Pekerjaan yang belum selesai & belum dibatalkan, termasuk yang menunggu diperiksa. */
export const OPEN_JOB_STATUSES = ["REQUESTED", "ASSIGNED", "IN_PROGRESS", "REVIEW"] as const satisfies readonly EngineerJobStatus[];

export const isOpenJob = (status: EngineerJobStatus): boolean => (OPEN_JOB_STATUSES as readonly EngineerJobStatus[]).includes(status);

/** Pekerjaan yang langkahnya sedang bisa diisi: engineer sudah ditunjuk, belum diajukan untuk diperiksa, dan belum selesai. */
export const isWorkableJob = (status: EngineerJobStatus): boolean => status === "ASSIGNED" || status === "IN_PROGRESS";

/** Jenis yang belum bisa diminta karena masih berjalan. Tender sudah memuat PoC, jadi PoC ikut tertutup. */
export function blockedJobTypes(running: Iterable<EngineerJobType>): Set<EngineerJobType> {
  const types = new Set(running);
  if (types.has("TENDER")) types.add("POC");
  return types;
}

export const ENGINEER_STEP_STATUS_LABEL: Record<EngineerJobStepStatus, string> = {
  PENDING: "Belum selesai",
  DONE: "Selesai",
  SKIPPED: "Dilewati",
  FAILED: "Gagal",
};

type StepState = { status: EngineerJobStepStatus; date: unknown; note: string | null; fileKey: string | null };

/** Sudah diisi sebagian (tanggal, catatan, atau file) tetapi belum selesai. */
export const isStartedStep = (step: StepState): boolean => step.status === "PENDING" && Boolean(step.date || step.note || step.fileKey);

/** Belum disentuh sama sekali: boleh dilewati tanpa kehilangan isian. */
export const isBlankStep = (step: StepState): boolean => step.status === "PENDING" && !isStartedStep(step);

/**
 * Langkah yang sedang dikerjakan: yang sudah diisi sebagian, atau langkah kosong pertama setelah langkah terakhir yang
 * ditutup. `null` = tidak ada lagi, tinggal diselesaikan.
 */
export function currentStep<T extends StepState>(steps: readonly T[]): T | null {
  const started = steps.findLast(isStartedStep);
  if (started) return started;
  const lastClosed = steps.findLastIndex((step) => step.status !== "PENDING");
  return steps.slice(lastClosed + 1).find(isBlankStep) ?? null;
}

/** Perkiraan langkah tempat tender / PoC gagal: yang sedang dikerjakan, atau langkah selesai terakhir. */
export function likelyFailedStep<T extends StepState>(steps: readonly T[]): T {
  return currentStep(steps) ?? steps.findLast((step) => step.status === "DONE") ?? steps[0];
}

const POC_STEP_CODES = new Set(POC_STEPS.map((step) => step.code));

/** Unit demo bisa dipinjam selama pekerjaan berjalan dan PoC-nya dikerjakan (PoC, atau Tender yang PoC-nya tidak dilewati). */
export function canBorrowUnits(status: EngineerJobStatus, steps: readonly { code: string; status: EngineerJobStepStatus }[]): boolean {
  return isWorkableJob(status) && steps.some((step) => POC_STEP_CODES.has(step.code) && step.status !== "SKIPPED");
}

/** Keterangan langkah yang sedang berjalan bila bukan engineer yang mengerjakan; `waiting` = sedang menunggu pihak lain. */
export function stepProgress(step: Pick<EngineerStepDefinition, "waiting" | "scheduled">, plannedDate: string | null): { label: string | null; waiting: boolean } {
  if (!step.waiting) return { label: null, waiting: false };
  return step.scheduled && !plannedDate ? { label: "Perlu jadwal kirim", waiting: false } : { label: step.waiting, waiting: true };
}

/** Keadaan barang pesanan selama Implementation. */
export const GOODS_STAGE = {
  WAITING: { label: "Barang belum datang", variant: "pending" },
  PARTIAL: { label: "Barang datang sebagian", variant: "warning" },
  ARRIVED: { label: "Barang sudah datang", variant: "info" },
  DIRECT: { label: "Barang tidak lewat AMI", variant: "neutral" },
  TO_SEND: { label: "Siap dikirim", variant: "info" },
  SENT: { label: "Sudah dikirim, siap dipasang", variant: "info" },
  READY: { label: "Siap dipasang", variant: "info" },
  INSTALLED: { label: "Sudah terpasang", variant: "success" },
} as const;

export type GoodsStage = keyof typeof GOODS_STAGE;

export function goodsStage(steps: readonly { code: string; status: EngineerJobStepStatus }[], receiptCount: number): GoodsStage {
  const status = (code: string) => steps.find((step) => step.code === code)?.status ?? "SKIPPED";
  if (status("INSTALLATION") === "DONE") return "INSTALLED";
  if (status("ARRIVAL") === "PENDING") return receiptCount > 0 ? "PARTIAL" : "WAITING";
  if (status("DELIVERY") === "DONE") return "SENT";
  if (status("STAGING") === "PENDING") return status("ARRIVAL") === "DONE" ? "ARRIVED" : "DIRECT";
  return status("DELIVERY") === "PENDING" ? "TO_SEND" : "READY";
}

/** Tanggal acuan target & timer: hari ini, atau tanggal diajukan untuk diperiksa (selama diperiksa target & timer berhenti). */
export const clockDateOf = (status: EngineerJobStatus, submittedOn: string | null, today: string): string =>
  status === "REVIEW" && submittedOn ? submittedOn : today;

/** Peringatan timer Implementation mulai sekian hari sebelum batasnya. */
export const TIMER_SOON_DAYS = 7;

/** "sisa 12 hari", "hari ini", "lewat 3 hari". */
export function timerLabel(daysLeft: number): string {
  if (daysLeft < 0) return `lewat ${-daysLeft} hari`;
  return daysLeft === 0 ? "hari ini" : `sisa ${daysLeft} hari`;
}

/** Alasan pekerjaan belum bisa diselesaikan; `null` = bisa. Langkah yang belum disentuh tidak menghalangi (jadi Dilewati). */
export function completionBlocker(steps: readonly StepState[]): string | null {
  if (steps.some(isStartedStep)) return "Selesaikan atau lewati dulu langkah yang masih Belum selesai.";
  return steps.some((step) => step.status === "DONE") ? null : "Minimal satu langkah harus selesai.";
}

/**
 * Langkah yang otomatis jadi Dilewati saat pekerjaan ditutup: yang belum disentuh, atau bila gagal hanya yang sebelum langkah
 * gagalnya (sesudahnya tampil "Tidak dilanjutkan").
 */
export function stepsToSkip<T extends StepState>(steps: readonly T[]): T[] {
  const failed = steps.findIndex((step) => step.status === "FAILED");
  return (failed >= 0 ? steps.slice(0, failed) : steps).filter(isBlankStep);
}

/** Hasil yang dicatat saat pekerjaan diselesaikan. Introduce, Implementation, dan PoC tanpa pelaksanaan tidak punya hasil. */
export function completionResult(type: EngineerJobType, steps: readonly { code: string; status: EngineerJobStepStatus }[]): EngineerJobResult | null {
  if (type === "TENDER") return "PASSED";
  return type === "POC" && steps.some((step) => step.code === "EXECUTION" && step.status === "DONE") ? "PASSED" : null;
}

/** Engineer mulai bekerja sejak stage ini (keputusan user 2026-12-11). */
export const ENGINEER_START_STAGE = "PRESENTATION" as const satisfies SalesStage;

/**
 * Jenis yang bisa diminta Sales: presales selama opportunity Pending dan stage-nya sudah Presentasi / Demo atau setelahnya,
 * Implementation setelah Win. Lost = tidak ada.
 */
export function requestableJobTypes(stage: SalesStage, status: SalesOpportunityStatus): readonly EngineerJobType[] {
  if (status === "WON") return ["IMPLEMENTATION"];
  return status === "PENDING" && SALES_STAGES.indexOf(stage) >= SALES_STAGES.indexOf(ENGINEER_START_STAGE) ? PRESALES_JOB_TYPES : [];
}

/** "hari ini" / "3 hari lalu". */
export const daysAgoLabel = (days: number): string => (days <= 0 ? "hari ini" : `${days} hari lalu`);
