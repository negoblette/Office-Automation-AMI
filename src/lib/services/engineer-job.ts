// Pekerjaan engineer (Portal Engineer, 2026-12-11) yang diminta Sales dari opportunity: presales (Introduce, PoC, Tender) dan
// Implementation.
// - Alur: Sales meminta (presales: stage ≥ Presentasi / Demo & status Pending; Implementation: setelah Win & tidak ada PoC /
//   Tender yang masih berjalan) → Kepala Divisi Engineer menunjuk tim + PIC → tim mengisi langkah → PIC (atau Kepala Divisi
//   Engineer / Admin) Selesaikan / Gagal dengan kesimpulan → diperiksa Kepala Divisi Engineer lewat approval ENGINEER_JOB (2026-12-14, `engineer-job-review.ts`) → Selesai, atau dikembalikan untuk diperbaiki.
// - Paket opsional, bukan alur wajib: opportunity boleh tanpa pekerjaan, setiap langkah boleh dilewati, dan stage Sales tidak
//   dikunci oleh pekerjaan ini. Tender & PoC bisa dinyatakan gagal di langkah mana pun; opportunity-nya tidak ikut Lost,
//   Sales hanya mendapat pesan. Lost / hapus opportunity menutup pekerjaan yang berjalan (`engineer-job-close.ts`).
// - Hak: engineer hanya melihat & mengisi pekerjaan yang ditugaskan kepadanya; Kepala Divisi Engineer & Admin semua
//   (`leadsEngineers`). Sales melihatnya di detail opportunity (hak lihat opportunity).
// - Implementation tersambung ke Inventaris: langkah Barang datang & Pengiriman diisi Operational (`order-goods.ts`), engineer
//   mengatur jadwal kirim & pasang. Timer pengerjaan (`dueDate`) mulai saat langkah Penjadwalan selesai, batasnya = tanggal
//   selesai Penjadwalan (2026-12-18). Timer Operational (PO dibuat → barang dikirim) menyusul bersama fitur PO.
// - Engineer TIDAK melihat harga, COGS, termin, atau catatan opportunity — hanya yang ada di `detailSelect`.
import type { EngineerJobStep, EngineerJobStepStatus, EngineerJobType, Prisma, PrismaClient, SalesOpportunityStatus } from "@/generated/prisma/client";
import {
  blockedJobTypes,
  clockDateOf,
  closesJob,
  completionBlocker,
  completionResult,
  currentStep,
  ENGINEER_JOB_STEPS,
  ENGINEER_JOB_TYPE_LABEL,
  ENGINEER_START_STAGE,
  ENGINEER_STEP_STATUS_LABEL,
  engineerStepDefinition,
  GOODS_STAGE,
  goodsStage,
  hasJobResult,
  implementationWaitMessage,
  isBlankStep,
  isOpenJob,
  isWorkableJob,
  jobOutcome,
  OPEN_JOB_STATUSES,
  PLANNING_CODE,
  POC_HANDOVER_CODE,
  pocHandoverSourceNumber,
  requestableJobTypes,
  stepProgress,
  teamText,
} from "@/lib/engineer";
import { FEATURES } from "@/lib/features";
import { daysUntilDue, snSuffix } from "@/lib/demo-loan";
import { fromIsoDate, toJakartaIsoDate } from "@/lib/format";
import { isPhysicalItem } from "@/lib/order-goods";
import { itemCategoryLabel, opportunityTitle, SALES_STAGE_LABEL } from "@/lib/sales";
import type {
  AssignEngineersInput,
  CancelEngineerJobInput,
  CompleteEngineerJobInput,
  EngineerStepInput,
  FailEngineerJobInput,
  ImplementationScheduleInput,
  RequestEngineerJobInput,
} from "@/lib/validators/engineer";
import { type Actor, assertFileKeyAvailable } from "./access";
import { type BuildApprovalResult, buildApproval, lockApprovalOf } from "./approval";
import { logAudit } from "./audit";
import { initialPocHandover } from "./engineer-handover";
import { withdrawJobReview } from "./engineer-job-review";
import { ServiceError } from "./errors";
import { nextDocumentNumber } from "./numbering";
import { orderGoodsHistory } from "./order-goods-history";
import { leadsEngineers, listEngineers } from "./portal";
import { lockOpportunity, visibleOpportunityWhere } from "./sales-opportunity";

type Db = Prisma.TransactionClient | PrismaClient;

const personSelect = { select: { id: true, email: true, employee: { select: { fullName: true } } } } as const;
const personName = (user: { email: string; employee: { fullName: string } | null }) => user.employee?.fullName ?? user.email;
const isoOrNull = (date: Date | null) => (date ? toJakartaIsoDate(date) : null);

/** Pekerjaan yang boleh dilihat di Portal Engineer: semua (Kepala Divisi Engineer & Admin) atau yang ditugaskan kepadanya. */
async function visibleJobWhere(db: Db, viewer: Actor): Promise<Prisma.EngineerJobWhereInput> {
  const base = { opportunity: { deletedAt: null } };
  return (await leadsEngineers(db, viewer)) ? base : { ...base, assignees: { some: { userId: viewer.id } } };
}

/** Penerimaan barang pesanan (Operational), yang lama dulu. Tanpa harga. */
export const orderReceiptsSelect = {
  where: { deletedAt: null },
  orderBy: [{ receivedDate: "asc" }, { createdAt: "asc" }],
  select: {
    id: true,
    hafNumber: true,
    ownerName: true,
    contactName: true,
    senderName: true,
    receivedDate: true,
    complete: true,
    note: true,
    pic: { select: { fullName: true } },
    receiver: { select: { fullName: true } },
    preparedBy: personSelect,
    items: { orderBy: { sortOrder: "asc" }, select: { id: true, deviceName: true, quantity: true, serials: true, condition: true, note: true } },
  },
} satisfies Prisma.SalesOpportunity$orderReceiptsArgs;

const jobSelect = {
  id: true,
  opportunity: { select: { orderReceipts: orderReceiptsSelect } },
  dueDate: true,
  number: true,
  type: true,
  status: true,
  need: true,
  targetDate: true,
  conclusion: true,
  result: true,
  completedAt: true,
  completedBy: personSelect,
  submittedAt: true,
  cancelledAt: true,
  cancelledBy: personSelect,
  cancelReason: true,
  createdAt: true,
  requestedBy: personSelect,
  pic: personSelect,
  assignees: { orderBy: { assignedAt: "asc" }, select: { assignedAt: true, user: personSelect } },
  steps: {
    orderBy: { sortOrder: "asc" },
    select: {
      id: true,
      code: true,
      status: true,
      date: true,
      endDate: true,
      plannedDate: true,
      note: true,
      fileKey: true,
      fileName: true,
      filledAt: true,
      filledBy: personSelect,
    },
  },
  loans: {
    where: { deletedAt: null },
    orderBy: { submittedAt: "asc" },
    select: {
      id: true,
      number: true,
      status: true,
      dueDate: true,
      submittedAt: true,
      requester: personSelect,
      items: { orderBy: { id: "asc" }, select: { deviceName: true, serialNo: true } },
    },
  },
} satisfies Prisma.EngineerJobSelect;

type ReceiptRow = Prisma.OrderReceiptGetPayload<Pick<typeof orderReceiptsSelect, "select">>;
type GoodsStep = { code: string; status: EngineerJobStepStatus; date: string | null; plannedDate: string | null };

export const toReceipt = ({ preparedBy, pic, receiver, receivedDate, ...receipt }: ReceiptRow) => ({
  ...receipt,
  receivedDate: toJakartaIsoDate(receivedDate),
  picName: pic.fullName,
  receiverName: receiver.fullName,
  preparedByName: personName(preparedBy),
});

export type OrderReceiptView = ReturnType<typeof toReceipt>;

/** Keadaan barang pesanan: sudah datang, dijadwalkan, dikirim, dan dipasang atau belum. */
export function toGoods(steps: readonly GoodsStep[], receipts: readonly ReceiptRow[]) {
  const stage = goodsStage(steps, receipts.length);
  const pick = (code: string) => {
    const { status, date, plannedDate } = steps.find((step) => step.code === code)!;
    return { status, date, plannedDate };
  };
  return {
    stage,
    ...GOODS_STAGE[stage],
    arrival: pick("ARRIVAL"),
    delivery: pick("DELIVERY"),
    installation: pick("INSTALLATION"),
    receipts: receipts.map(toReceipt),
  };
}

function toJob(row: Prisma.EngineerJobGetPayload<{ select: typeof jobSelect }>) {
  const { requestedBy, assignees, completedBy, cancelledBy, opportunity, pic, ...job } = row;
  const open = isOpenJob(row.status);
  const reviewing = row.status === "REVIEW";
  const targetDate = isoOrNull(row.targetDate);
  const dueDate = isoOrNull(row.dueDate);
  // Selama diperiksa, target & timer berhenti di tanggal diajukan.
  const clockDate = clockDateOf(row.status, isoOrNull(row.submittedAt), toJakartaIsoDate());
  const dueLeft = dueDate && open ? daysUntilDue(dueDate, clockDate) : null;
  const failedIndex = row.steps.findIndex((step) => step.status === "FAILED");
  /** Langkah yang belum disentuh: Dilewati / Tidak dilanjutkan saat ditutup, dan sudah disebut begitu selama diperiksa. */
  const blankLabel = (index: number) =>
    reviewing ? (failedIndex >= 0 && index > failedIndex ? "Tidak dilanjutkan" : "Akan dilewati") : open ? null : "Tidak dilanjutkan";
  const steps = row.steps.map(({ filledBy, ...step }, index) => {
    const definition = engineerStepDefinition(row.type, step.code);
    const plannedDate = isoOrNull(step.plannedDate);
    const progress = stepProgress(definition, plannedDate);
    return {
      ...step,
      label: definition.label,
      fullLabel: definition.fullLabel,
      group: definition.group ?? null,
      dateLabel: definition.dateLabel,
      planned: Boolean(definition.planned),
      /** Tanggalnya rentang (Jadwal PoC): `date` – `endDate`. */
      range: Boolean(definition.range),
      endDate: isoOrNull(step.endDate),
      plannedDate,
      operational: Boolean(definition.operational),
      /** Terisi otomatis (Handover dari PoC); engineer hanya bisa melewatinya. */
      automatic: Boolean(definition.automatic),
      /** Pengganti "Sedang dikerjakan" saat langkah ini yang berjalan, mis. "Menunggu barang". */
      progressLabel: progress.label,
      waiting: progress.waiting,
      noteExample: definition.noteExample ?? null,
      date: isoOrNull(step.date),
      filledByName: filledBy ? personName(filledBy) : null,
      statusLabel: (isBlankStep(step) && blankLabel(index)) || ENGINEER_STEP_STATUS_LABEL[step.status],
    };
  });
  const current = isWorkableJob(row.status) ? currentStep(steps) : null;
  return {
    ...job,
    targetDate,
    /** Timer Implementation (batas = tanggal selesai Penjadwalan); `dueLeft` null = belum dijadwalkan atau pekerjaan sudah ditutup. */
    dueDate,
    dueLeft,
    overdue: dueLeft !== null && dueLeft < 0,
    /** Keadaan barang pesanan, hanya Implementation. */
    goods: row.type === "IMPLEMENTATION" ? toGoods(steps, opportunity.orderReceipts) : null,
    late: targetDate !== null && open && targetDate < clockDate,
    /** Tanggal acuan target & timer: hari ini, atau tanggal diajukan untuk diperiksa. */
    clockDate,
    requestedByName: personName(requestedBy),
    completedByName: completedBy ? personName(completedBy) : null,
    cancelledByName: cancelledBy ? personName(cancelledBy) : null,
    /** PIC dari tim (2026-12-18); pekerjaan yang belum ditugaskan belum punya. */
    picId: pic?.id ?? null,
    picName: pic ? personName(pic) : null,
    engineers: assignees.map(({ user, assignedAt }) => ({ id: user.id, name: personName(user), assignedAt, pic: user.id === pic?.id })),
    steps,
    // Pinjam unit demo dari Portal Engineer ditahan (2026-12-18, `FEATURES.engineerDemoLoan`): tidak ditampilkan di mana pun di portal.
    loans: (FEATURES.engineerDemoLoan ? row.loans : []).map(({ requester, items, ...loan }) => ({
      ...loan,
      dueDate: toJakartaIsoDate(loan.dueDate),
      overdue: loan.status === "ON_LOAN" && toJakartaIsoDate(loan.dueDate) < toJakartaIsoDate(),
      requesterName: personName(requester),
      units: items.map((item) => `${item.deviceName}${snSuffix(item.serialNo)}`),
    })),
    /** Langkah yang sudah ditutup (selesai, dilewati, atau gagal). */
    closedSteps: steps.filter((step) => step.status !== "PENDING").length,
    /** Langkah yang sedang dikerjakan; `null` = belum ditugaskan, sudah berakhir, atau tinggal diselesaikan. */
    currentStepId: current?.id ?? null,
    currentStepLabel: reviewing ? "Menunggu diperiksa" : current ? (current.progressLabel ?? current.fullLabel) : null,
    /** Sedang menunggu pihak lain (Operational: barang belum datang / belum dikirim; pemeriksa), jadi bukan "tanpa kabar". */
    waiting: reviewing || Boolean(current?.waiting),
    /** Hasil akhir, mis. "Gagal di Klarifikasi teknis". */
    outcome: jobOutcome(row.type, row.result, steps.find((step) => step.status === "FAILED")?.code),
  };
}

export type EngineerJobView = ReturnType<typeof toJob>;
export type EngineerJobStepView = EngineerJobView["steps"][number];
export type EngineerJobLoanView = EngineerJobView["loans"][number];

/**
 * Yang dilihat Sales: hasil & kesimpulan baru tampil setelah diperiksa (Selesai). Selama diperiksa atau setelah dikembalikan,
 * langkah yang dinyatakan gagal masih tampil Belum selesai.
 */
function forSales(job: EngineerJobView): EngineerJobView {
  if (job.status === "DONE") return job;
  const steps = job.steps.map((step) => (step.status === "FAILED" ? { ...step, status: "PENDING" as const, statusLabel: ENGINEER_STEP_STATUS_LABEL.PENDING } : step));
  return {
    ...job,
    steps,
    result: null,
    outcome: null,
    conclusion: null,
    closedSteps: steps.filter((step) => step.status !== "PENDING").length,
    // Badge-nya sudah "Menunggu diperiksa".
    currentStepLabel: job.status === "REVIEW" ? null : job.currentStepLabel,
  };
}

/** Pekerjaan satu opportunity untuk Portal Sales. Hak lihat opportunity-nya sudah dicek pemanggil (`getOpportunity`). */
export async function listOpportunityJobs(db: Db, opportunityId: string): Promise<EngineerJobView[]> {
  const rows = await db.engineerJob.findMany({ where: { opportunityId }, select: jobSelect, orderBy: { createdAt: "asc" } });
  return rows.map((row) => forSales(toJob(row)));
}

const opportunitySelect = {
  id: true,
  number: true,
  name: true,
  stage: true,
  status: true,
  customer: { select: { name: true } },
  owner: personSelect,
  orderReceipts: orderReceiptsSelect,
} satisfies Prisma.SalesOpportunitySelect;

/** Semua pekerjaan yang boleh dilihat viewer di Portal Engineer (`where` = saringan tambahan), lengkap dengan langkahnya, target terdekat dulu. */
export async function loadEngineerJobs(db: Db, viewer: Actor, where: Prisma.EngineerJobWhereInput = {}) {
  const rows = await db.engineerJob.findMany({
    where: { AND: [await visibleJobWhere(db, viewer), where] },
    select: { ...jobSelect, opportunity: { select: opportunitySelect } },
    orderBy: [{ targetDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
  });
  return rows.map((row) => ({
    ...toJob(row),
    title: opportunityTitle(row.opportunity.customer.name, row.opportunity.name),
    salesName: personName(row.opportunity.owner),
    opportunity: { id: row.opportunity.id, number: row.opportunity.number, stage: row.opportunity.stage, status: row.opportunity.status },
  }));
}

export type LoadedEngineerJob = Awaited<ReturnType<typeof loadEngineerJobs>>[number];

/** Daftar pekerjaan (tabel): ringkasannya saja, tanpa isi langkah. */
export async function listEngineerJobs(db: Db, viewer: Actor) {
  return (await loadEngineerJobs(db, viewer)).map((job) => ({
    id: job.id,
    number: job.number,
    type: job.type,
    status: job.status,
    result: job.result,
    outcome: job.outcome,
    targetDate: job.targetDate,
    late: job.late,
    dueDate: job.dueDate,
    dueLeft: job.dueLeft,
    goods: job.goods && { label: job.goods.label, variant: job.goods.variant },
    engineers: job.engineers.map((engineer) => engineer.name),
    /** Nama tim dengan PIC di depan, untuk kolom Engineer. */
    team: teamText(job.engineers),
    closedSteps: job.closedSteps,
    totalSteps: job.steps.length,
    // Menunggu diperiksa sudah tampil di kolom Status.
    currentStepLabel: job.status === "REVIEW" ? null : job.currentStepLabel,
    title: job.title,
    salesName: job.salesName,
    opportunityId: job.opportunity.id,
  }));
}

export type EngineerJobRow = Awaited<ReturnType<typeof listEngineerJobs>>[number];

/** Yang boleh dilihat engineer dari opportunity: tanpa harga, COGS, termin, nilai, dan catatan. */
const detailSelect = {
  ...opportunitySelect,
  contact: { select: { fullName: true, position: true, phone: true, email: true, deletedAt: true } },
  items: {
    orderBy: { sortOrder: "asc" },
    select: { id: true, description: true, sku: true, quantity: true, category: true, licenseTerm: true, serviceProvider: true, hardwareType: true },
  },
} satisfies Prisma.SalesOpportunitySelect;

/** Detail pekerjaan; `null` = tidak ada atau bukan pekerjaan viewer. */
export async function getEngineerJob(db: Db, viewer: Actor, jobId: string) {
  const row = await db.engineerJob.findFirst({
    where: { id: jobId, ...(await visibleJobWhere(db, viewer)) },
    select: { ...jobSelect, opportunity: { select: detailSelect } },
  });
  if (!row) return null;
  const { opportunity } = row;
  // Rincian PoC di bawah Handover (2026-12-18): sumbernya dibaca dari isi langkah, hanya PoC / Tender selesai di opportunity yang sama.
  const handover = row.type === "IMPLEMENTATION" ? row.steps.find((step) => step.code === POC_HANDOVER_CODE && step.status === "DONE") : undefined;
  const sourceNumber = handover ? pocHandoverSourceNumber(handover.note) : null;
  const sourceRow = sourceNumber
    ? await db.engineerJob.findFirst({
        where: { number: sourceNumber, opportunityId: opportunity.id, type: { in: ["POC", "TENDER"] }, status: "DONE" },
        select: jobSelect,
      })
    : null;
  const source = sourceRow && toJob(sourceRow);
  return {
    ...toJob(row),
    /** Pekerjaan PoC / Tender asal Handover beserta langkahnya; `null` = belum ada atau sudah dibuka lagi. */
    handoverSource: source && { number: source.number, type: source.type, steps: source.steps },
    /** Riwayat barang pesanan, hanya Implementation. */
    goodsHistory: row.type === "IMPLEMENTATION" ? await orderGoodsHistory(db, { receiptIds: opportunity.orderReceipts.map((receipt) => receipt.id), jobs: [row] }) : [],
    opportunity: {
      id: opportunity.id,
      number: opportunity.number,
      name: opportunity.name,
      stage: opportunity.stage,
      status: opportunity.status,
      customerName: opportunity.customer.name,
      ownerName: personName(opportunity.owner),
      contact: opportunity.contact && !opportunity.contact.deletedAt ? opportunity.contact : null,
      items: opportunity.items.map((item) => ({
        id: item.id,
        description: item.description,
        sku: item.sku,
        quantity: item.quantity,
        categoryLabel: itemCategoryLabel(item),
        physical: isPhysicalItem(item.category),
      })),
    },
  };
}

export type EngineerJobDetail = NonNullable<Awaited<ReturnType<typeof getEngineerJob>>>;

/**
 * Jenis yang sama tidak boleh berjalan dua kali untuk satu opportunity, PoC tidak berjalan terpisah selama ada Tender (langkah
 * PoC sudah di dalamnya), dan Implementation menunggu PoC / Tender yang masih berjalan (2026-12-21). Panggil setelah
 * opportunity dikunci.
 */
async function assertTypeFree(tx: Prisma.TransactionClient, opportunityId: string, type: EngineerJobType) {
  const running = await tx.engineerJob.findMany({ where: { opportunityId, status: { in: [...OPEN_JOB_STATUSES] } }, select: { type: true, number: true } });
  if (!blockedJobTypes(running.map((job) => job.type)).has(type)) return;
  const same = running.find((job) => job.type === type);
  if (same) throw new ServiceError(`${ENGINEER_JOB_TYPE_LABEL[type]} untuk opportunity ini masih berjalan (${same.number})`, "type");
  const tender = running.find((job) => job.type === "TENDER");
  const message = type === "IMPLEMENTATION" ? implementationWaitMessage(running) : tender && `PoC sudah termasuk di Tender yang masih berjalan (${tender.number})`;
  throw new ServiceError(message || `${ENGINEER_JOB_TYPE_LABEL[type]} belum bisa diminta`, "type");
}

/** Alasan jenis ini tidak bisa diminta pada status opportunity sekarang. */
function requestRefusal(type: EngineerJobType, status: SalesOpportunityStatus): string {
  if (status === "LOST") return "Opportunity sudah Lost, bantuan engineer tidak bisa diminta";
  if (type === "IMPLEMENTATION") return "Implementation bisa diminta setelah opportunity Win";
  return status === "WON"
    ? `${ENGINEER_JOB_TYPE_LABEL[type]} hanya bisa diminta selama opportunity Pending`
    : `Bantuan engineer bisa diminta mulai stage ${SALES_STAGE_LABEL[ENGINEER_START_STAGE]}`;
}

/** Sales meminta bantuan engineer. */
export async function requestEngineerJob(db: PrismaClient, actor: Actor, opportunityId: string, input: RequestEngineerJobInput) {
  return db.$transaction(async (tx) => {
    await lockOpportunity(tx, opportunityId);
    const opportunity = await tx.salesOpportunity.findFirst({
      where: { id: opportunityId, ...(await visibleOpportunityWhere(tx, actor)) },
      select: { id: true, stage: true, status: true },
    });
    if (!opportunity) throw new ServiceError("Opportunity tidak ditemukan");
    if (!requestableJobTypes(opportunity.stage, opportunity.status).includes(input.type)) throw new ServiceError(requestRefusal(input.type, opportunity.status));
    if (input.targetDate && input.targetDate < toJakartaIsoDate()) throw new ServiceError("Target tanggal tidak boleh di masa lalu", "targetDate");
    await assertTypeFree(tx, opportunityId, input.type);
    // Barangnya sudah lengkap datang sebelum Implementation diminta → langkah Barang datang langsung selesai.
    const arrived =
      input.type === "IMPLEMENTATION"
        ? await tx.orderReceipt.findFirst({
            where: { opportunityId, deletedAt: null, complete: true },
            orderBy: [{ receivedDate: "desc" }, { createdAt: "desc" }],
            select: { receivedDate: true, preparedById: true, createdAt: true },
          })
        : null;
    // Handover dari PoC (2026-12-18): PoC-nya sudah selesai → langsung terisi kesimpulannya; tanpa PoC → Dilewati. PoC / Tender
    // yang masih berjalan sudah ditolak `assertTypeFree` (2026-12-21), jadi tidak ada lagi Handover yang menunggu.
    const handover = input.type === "IMPLEMENTATION" ? await initialPocHandover(tx, opportunityId) : null;

    const job = await tx.engineerJob.create({
      data: {
        number: await nextDocumentNumber(tx, "ENG"),
        type: input.type,
        opportunityId,
        need: input.need,
        targetDate: input.targetDate ? fromIsoDate(input.targetDate) : null,
        requestedById: actor.id,
        steps: { create: ENGINEER_JOB_STEPS[input.type].map((step, index) => ({
            sortOrder: index,
            code: step.code,
            ...(arrived && step.code === "ARRIVAL" && { status: "DONE" as const, date: arrived.receivedDate, filledById: arrived.preparedById, filledAt: arrived.createdAt }),
            ...(handover && step.code === POC_HANDOVER_CODE && handover),
          })),
        },
      },
    });
    await logAudit(tx, { actorId: actor.id, action: "CREATE", entity: "EngineerJob", entityId: job.id, after: job });
    return job;
  });
}

/** Kunci pekerjaan lalu baca ulang (menunjuk / mengisi / menyelesaikan / membatalkan tidak saling menimpa). */
export async function lockJob(tx: Prisma.TransactionClient, jobId: string) {
  await tx.$queryRaw`SELECT id FROM "EngineerJob" WHERE id = ${jobId} FOR UPDATE`;
  return tx.engineerJob.findFirst({ where: { id: jobId, opportunity: { deletedAt: null } }, include: { assignees: true, steps: { orderBy: { sortOrder: "asc" } } } });
}

const NOT_FOUND = "Pekerjaan tidak ditemukan";

/** Untuk audit log: pekerjaannya saja, tanpa daftar engineer & langkah (nilai undefined tidak ikut dicatat). */
const withoutRelations = <T extends object>(job: T) => ({ ...job, assignees: undefined, steps: undefined });

/** Pekerjaan yang boleh dikerjakan actor: engineer yang ditunjuk, Kepala Divisi Engineer, atau Admin. */
export async function findWorkable(tx: Prisma.TransactionClient, actor: Actor, jobId: string) {
  const job = await lockJob(tx, jobId);
  if (!job || (!job.assignees.some((a) => a.userId === actor.id) && !(await leadsEngineers(tx, actor)))) throw new ServiceError(NOT_FOUND);
  if (job.status === "REQUESTED") throw new ServiceError("Tunjuk engineer dulu sebelum pekerjaan diisi");
  if (job.status === "REVIEW") throw new ServiceError("Pekerjaan ini sedang menunggu diperiksa");
  if (!isWorkableJob(job.status)) throw new ServiceError("Pekerjaan ini sudah selesai atau dibatalkan");
  return job;
}

/** Pekerjaan yang boleh ditutup actor (Selesaikan / Gagal): PIC, Kepala Divisi Engineer, atau Admin (2026-12-21). */
async function findClosable(tx: Prisma.TransactionClient, actor: Actor, jobId: string) {
  const job = await findWorkable(tx, actor, jobId);
  if (!closesJob(actor.id, { picId: job.picId, engineerIds: job.assignees.map((a) => a.userId) }, await leadsEngineers(tx, actor))) {
    throw new ServiceError("Hanya PIC, Kepala Divisi Engineer, atau Admin yang bisa menyelesaikan pekerjaan ini");
  }
  return job;
}

/**
 * Menunjuk / mengganti tim + PIC (Kepala Divisi Engineer & Admin; PIC wajib anggota tim, 2026-12-18). Yang tetap ditunjuk
 * tidak dihitung ditugaskan ulang.
 */
export async function assignEngineers(db: PrismaClient, actor: Actor, jobId: string, input: AssignEngineersInput) {
  return db.$transaction(async (tx) => {
    if (!(await leadsEngineers(tx, actor))) throw new ServiceError("Hanya Kepala Divisi Engineer atau Admin yang bisa menunjuk engineer");
    const before = await lockJob(tx, jobId);
    if (!before) throw new ServiceError(NOT_FOUND);
    if (!isOpenJob(before.status)) throw new ServiceError("Pekerjaan ini sudah selesai atau dibatalkan");

    const chosen = [...new Set(input.engineerIds)];
    const current = before.assignees.map((a) => a.userId);
    const allowed = new Set([...current, ...(await listEngineers(tx)).map((engineer) => engineer.id)]);
    if (chosen.some((id) => !allowed.has(id))) throw new ServiceError("Engineer harus akun divisi Engineer yang aktif", "engineerIds");
    if (!chosen.includes(input.picId)) throw new ServiceError("PIC harus anggota tim", "picId");

    await tx.engineerJobAssignee.deleteMany({ where: { jobId, userId: { notIn: chosen } } });
    await tx.engineerJobAssignee.createMany({ data: chosen.filter((id) => !current.includes(id)).map((userId) => ({ jobId, userId })) });
    const after = await tx.engineerJob.update({
      where: { id: jobId },
      data: { assignedById: actor.id, picId: input.picId, status: before.status === "REQUESTED" ? "ASSIGNED" : before.status },
    });
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: "EngineerJob",
      entityId: jobId,
      before: { status: before.status, engineerIds: current, picId: before.picId },
      after: { status: after.status, engineerIds: chosen, picId: after.picId },
    });
    return after;
  });
}

/** Isi satu langkah. Boleh tidak berurutan; "Belum selesai" menyimpan catatan / file sementara. */
export async function saveEngineerJobStep(db: PrismaClient, actor: Actor, jobId: string, stepId: string, input: EngineerStepInput) {
  return db.$transaction(async (tx) => {
    const job = await findWorkable(tx, actor, jobId);
    const before = job.steps.find((step) => step.id === stepId);
    if (!before) throw new ServiceError("Langkah tidak ditemukan");
    const definition = engineerStepDefinition(job.type, before.code);
    if (definition.operational) throw new ServiceError("Langkah ini diisi Operational lewat menu Inventaris");
    if (definition.automatic) throw new ServiceError("Langkah ini terisi otomatis dari kesimpulan PoC");
    const skipped = input.status === "SKIPPED";
    const date = skipped ? null : input.date;
    if (input.status === "DONE" && date && !definition.planned && date > toJakartaIsoDate()) {
      throw new ServiceError("Tanggal tidak boleh di masa depan untuk langkah yang sudah selesai", "date");
    }
    // Rentang hanya untuk langkah berentang (Jadwal PoC); selesai = mulai berarti satu hari.
    const endDate = definition.range && date && input.endDate && input.endDate !== date ? input.endDate : null;
    if (endDate && endDate < date!) throw new ServiceError("Tanggal selesai tidak boleh sebelum tanggal mulai", "endDate");
    const fileKey = skipped ? null : input.fileKey;
    if (fileKey && fileKey !== before.fileKey) await assertFileKeyAvailable(tx, fileKey, actor.id);

    const after = await tx.engineerJobStep.update({
      where: { id: stepId },
      data: {
        status: input.status,
        date: date ? fromIsoDate(date) : null,
        endDate: endDate ? fromIsoDate(endDate) : null,
        note: input.note,
        fileKey,
        fileName: fileKey ? (input.fileName ?? before.fileName ?? "dokumen.pdf") : null,
        filledById: actor.id,
        filledAt: new Date(),
      },
    });
    if (job.status === "ASSIGNED") await tx.engineerJob.update({ where: { id: jobId }, data: { status: "IN_PROGRESS" } });
    // Timer Implementation (2026-12-18): Penjadwalan selesai → batas = tanggal selesainya; dibuka lagi → timer berhenti.
    const timer =
      before.code === PLANNING_CODE && (input.status === "DONE" || before.status === "DONE")
        ? { before: job.dueDate, after: input.status === "DONE" && date ? fromIsoDate(endDate ?? date) : null }
        : null;
    if (timer) await tx.engineerJob.update({ where: { id: jobId }, data: { dueDate: timer.after } });
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: "EngineerJobStep",
      entityId: stepId,
      before: timer ? { ...before, dueDate: timer.before } : before,
      after: timer ? { ...after, dueDate: timer.after } : after,
    });
    return after;
  });
}

/** Lewati satu langkah atau beberapa sekaligus (mis. seluruh PoC di dalam Tender). Hanya langkah yang belum disentuh. */
export async function skipEngineerJobSteps(db: PrismaClient, actor: Actor, jobId: string, stepIds: string[]) {
  return db.$transaction(async (tx) => {
    const job = await findWorkable(tx, actor, jobId);
    const steps = job.steps.filter((step) => stepIds.includes(step.id));
    if (steps.length !== new Set(stepIds).size) throw new ServiceError("Langkah tidak ditemukan");
    if (!steps.every(isBlankStep)) throw new ServiceError("Langkah ini sudah diisi. Muat ulang halaman, lalu ubah lewat tombol Ubah.");
    await tx.engineerJobStep.updateMany({
      where: { id: { in: steps.map((step) => step.id) } },
      data: { status: "SKIPPED", plannedDate: null, filledById: actor.id, filledAt: new Date() },
    });
    if (job.status === "ASSIGNED") await tx.engineerJob.update({ where: { id: jobId }, data: { status: "IN_PROGRESS" } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJob", entityId: jobId, after: { skippedSteps: steps.map((step) => step.code) } });
  });
}

/** Batalkan "Lewati" pada langkah yang diisi Operational (langkah lain cukup diubah lewat tombol Isi). */
export async function restoreSkippedStep(db: PrismaClient, actor: Actor, jobId: string, stepId: string) {
  return db.$transaction(async (tx) => {
    const job = await findWorkable(tx, actor, jobId);
    const before = job.steps.find((step) => step.id === stepId);
    if (!before || before.status !== "SKIPPED" || !engineerStepDefinition(job.type, before.code).operational) throw new ServiceError("Langkah ini tidak sedang dilewati");
    if (before.code === "ARRIVAL" && stepOf(job, "DELIVERY").status === "DONE") throw new ServiceError("Barang sudah dikirim");
    const after = await tx.engineerJobStep.update({ where: { id: stepId }, data: { status: "PENDING", filledById: null, filledAt: null } });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJobStep", entityId: stepId, before, after });
  });
}

/** Langkah Implementation dengan kode tertentu. */
export const stepOf = (job: { steps: EngineerJobStep[] }, code: "ARRIVAL" | "DELIVERY" | "INSTALLATION"): EngineerJobStep => {
  const step = job.steps.find((item) => item.code === code);
  if (!step) throw new ServiceError("Hanya pekerjaan Implementation yang punya jadwal dan pengiriman");
  return step;
};

/**
 * Engineer mengatur tanggal kirim & pasang setelah barang datang; Operational mengirim sesuai jadwal ini. Hanya langkah yang
 * belum selesai yang dijadwalkan, jadi tanggal pasang masih bisa digeser setelah barang dikirim.
 */
export async function scheduleImplementation(db: PrismaClient, actor: Actor, jobId: string, input: ImplementationScheduleInput, today = toJakartaIsoDate()) {
  return db.$transaction(async (tx) => {
    const job = await findWorkable(tx, actor, jobId);
    const [arrival, delivery, installation] = [stepOf(job, "ARRIVAL"), stepOf(job, "DELIVERY"), stepOf(job, "INSTALLATION")];
    if (arrival.status === "PENDING") throw new ServiceError("Jadwal bisa diatur setelah barang datang");
    const sending = delivery.status === "PENDING";
    const installing = installation.status === "PENDING";
    if (!sending && !installing) throw new ServiceError("Barang sudah dikirim dan dipasang");

    const check = (date: string | null, current: Date | null, label: string, field: string): string => {
      if (!date) throw new ServiceError(`${label} wajib diisi`, field);
      if (date < today && date !== isoOrNull(current)) throw new ServiceError(`${label} tidak boleh di masa lalu`, field);
      return date;
    };
    const deliveryDate = sending ? check(input.deliveryDate, delivery.plannedDate, "Tanggal kirim", "deliveryDate") : isoOrNull(delivery.date);
    if (sending) await tx.engineerJobStep.update({ where: { id: delivery.id }, data: { plannedDate: fromIsoDate(deliveryDate!) } });
    if (installing) {
      const installDate = check(input.installDate, installation.plannedDate, "Tanggal pasang", "installDate");
      if (deliveryDate && installDate < deliveryDate) throw new ServiceError("Tanggal pasang tidak boleh sebelum tanggal kirim", "installDate");
      await tx.engineerJobStep.update({ where: { id: installation.id }, data: { plannedDate: fromIsoDate(installDate) } });
    }
    if (job.status === "ASSIGNED") await tx.engineerJob.update({ where: { id: jobId }, data: { status: "IN_PROGRESS" } });
    await logAudit(tx, {
      actorId: actor.id,
      action: "UPDATE",
      entity: "EngineerJob",
      entityId: jobId,
      before: { deliveryPlan: isoOrNull(delivery.plannedDate), installPlan: isoOrNull(installation.plannedDate) },
      after: { deliveryPlan: sending ? deliveryDate : undefined, installPlan: installing ? input.installDate : undefined },
    });
  });
}

/**
 * Ajukan pekerjaan untuk diperiksa (approval ENGINEER_JOB). Pemeriksaan sebelumnya (dikembalikan, dibatalkan, atau disetujui
 * sebelum dibuka lagi) diganti yang baru dari level 1; jejaknya tetap di AuditLog. Flow tanpa level → langsung Selesai.
 */
async function startJobReview(tx: Prisma.TransactionClient, requesterId: string, job: { id: string; number: string }): Promise<BuildApprovalResult> {
  const old = await tx.approvalRequest.findUnique({ where: { module_entityId: { module: "ENGINEER_JOB", entityId: job.id } }, select: { id: true, status: true } });
  if (old?.status === "PENDING") throw new ServiceError("Pekerjaan ini sedang menunggu diperiksa");
  if (old) await tx.approvalRequest.delete({ where: { id: old.id } });
  return buildApproval(tx, { module: "ENGINEER_JOB", entityId: job.id, entityNumber: job.number, requesterId });
}

/**
 * Selesaikan pekerjaan: minimal satu langkah selesai & kesimpulan wajib. Pekerjaannya menunggu diperiksa dulu; langkah yang
 * belum disentuh jadi Dilewati setelah disetujui. Kirim `notifications` setelah commit.
 */
export async function completeEngineerJob(db: PrismaClient, actor: Actor, jobId: string, input: CompleteEngineerJobInput) {
  return db.$transaction(async (tx) => {
    // Urutan kunci pengajuan → pekerjaan, sama dengan pemeriksa yang memutuskan bersamaan.
    await lockApprovalOf(tx, "ENGINEER_JOB", jobId);
    const job = await findClosable(tx, actor, jobId);
    const blocker = completionBlocker(job.steps);
    if (blocker) throw new ServiceError(blocker);
    const after = await tx.engineerJob.update({
      where: { id: jobId },
      data: { status: "REVIEW", conclusion: input.conclusion, result: completionResult(job.type, job.steps), completedById: actor.id, submittedAt: new Date() },
    });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJob", entityId: jobId, before: withoutRelations(job), after });
    return startJobReview(tx, actor.id, after);
  });
}

/**
 * Tender gagal / PoC tidak berhasil, di langkah mana pun; diperiksa dulu seperti Selesaikan. Status opportunity tidak berubah:
 * Sales yang memutuskan Lost. Kirim `notifications` setelah commit.
 */
export async function failEngineerJob(db: PrismaClient, actor: Actor, jobId: string, input: FailEngineerJobInput) {
  return db.$transaction(async (tx) => {
    await lockApprovalOf(tx, "ENGINEER_JOB", jobId);
    const job = await findClosable(tx, actor, jobId);
    if (!hasJobResult(job.type)) throw new ServiceError("Hanya Tender dan PoC yang bisa dinyatakan gagal");
    const step = job.steps.find((item) => item.id === input.stepId);
    if (!step) throw new ServiceError("Langkah tidak ditemukan", "stepId");
    await tx.engineerJobStep.update({ where: { id: step.id }, data: { status: "FAILED" } });
    const after = await tx.engineerJob.update({
      where: { id: jobId },
      data: { status: "REVIEW", result: "FAILED", conclusion: input.reason, completedById: actor.id, submittedAt: new Date() },
    });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJob", entityId: jobId, before: withoutRelations(job), after: { ...after, failedStep: step.code } });
    return startJobReview(tx, actor.id, after);
  });
}

/**
 * Buka lagi pekerjaan yang terlanjur diselesaikan / digagalkan (Kepala Divisi Engineer & Admin). Isian langkah tetap; saat
 * diselesaikan lagi, pekerjaannya diperiksa lagi.
 */
export async function reopenEngineerJob(db: PrismaClient, actor: Actor, jobId: string) {
  return db.$transaction(async (tx) => {
    if (!(await leadsEngineers(tx, actor))) throw new ServiceError("Hanya Kepala Divisi Engineer atau Admin yang bisa membuka lagi pekerjaan");
    const target = await tx.engineerJob.findUnique({ where: { id: jobId }, select: { opportunityId: true } });
    if (!target) throw new ServiceError(NOT_FOUND);
    // Urutan kunci opportunity → pekerjaan, sama dengan saat opportunity ditandai Lost.
    await lockOpportunity(tx, target.opportunityId);
    const before = await lockJob(tx, jobId);
    if (!before) throw new ServiceError(NOT_FOUND);
    if (before.status !== "DONE") throw new ServiceError("Hanya pekerjaan yang sudah selesai yang bisa dibuka lagi");
    const opportunity = await tx.salesOpportunity.findUniqueOrThrow({ where: { id: target.opportunityId }, select: { status: true } });
    if (opportunity.status === "LOST") throw new ServiceError("Opportunity sudah Lost, pekerjaan tidak bisa dibuka lagi");
    await assertTypeFree(tx, target.opportunityId, before.type);

    // Langkah yang gagal kembali jadi belum selesai.
    await tx.engineerJobStep.updateMany({ where: { jobId, status: "FAILED" }, data: { status: "PENDING" } });
    const after = await tx.engineerJob.update({
      where: { id: jobId },
      data: { status: "IN_PROGRESS", conclusion: null, result: null, completedAt: null, completedById: null, submittedAt: null },
    });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJob", entityId: jobId, before: withoutRelations(before), after });
    return after;
  });
}

/**
 * Batalkan pekerjaan yang belum selesai: Sales yang boleh melihat opportunity-nya, atau Kepala Divisi Engineer & Admin. Yang sedang
 * diperiksa ikut menutup pemeriksaannya.
 */
export async function cancelEngineerJob(db: PrismaClient, actor: Actor, jobId: string, input: CancelEngineerJobInput) {
  return db.$transaction(async (tx) => {
    await lockApprovalOf(tx, "ENGINEER_JOB", jobId);
    const job = await lockJob(tx, jobId);
    if (!job) throw new ServiceError(NOT_FOUND);
    const ownOpportunities = await visibleOpportunityWhere(tx, actor);
    const allowed = (await leadsEngineers(tx, actor)) || (await tx.salesOpportunity.count({ where: { AND: [{ id: job.opportunityId }, ownOpportunities] } })) > 0;
    if (!allowed) throw new ServiceError(NOT_FOUND);
    if (!isOpenJob(job.status)) throw new ServiceError("Pekerjaan ini sudah selesai atau dibatalkan");
    if (job.status === "REVIEW") await withdrawJobReview(tx, actor.id, jobId, `Dibatalkan: ${input.reason}`);
    const after = await tx.engineerJob.update({
      where: { id: jobId },
      data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: actor.id, cancelReason: input.reason },
    });
    await logAudit(tx, { actorId: actor.id, action: "UPDATE", entity: "EngineerJob", entityId: jobId, before: withoutRelations(job), after });
    return after;
  });
}
