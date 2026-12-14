// Query halaman Approval (/approval) & badge sidebar. Hasil aman dikirim ke Client Component.
import type { ApprovalModule, Prisma, PrismaClient, RequestStatus } from "@/generated/prisma/client";
import type { ApprovalStepView } from "@/components/shared/approval-stepper";
import { CORRECTABLE_MODULES, type CorrectionView, listCorrections } from "./approval-correction";
import { APPEAL_REASON_LABEL, formatDuration } from "@/lib/attendance";
import { formatLoanDuration, LOAN_PURPOSE_LABEL, loanPurposeDescription, loanPurposeText, returnCheckLine, snSuffix } from "@/lib/demo-loan";
import { ownershipText } from "@/lib/inventory";
import { formatDate, formatRupiah, formatTime, toJakartaIsoDate } from "@/lib/format";
import { overtimeMinutes } from "@/lib/validators/overtime";
import { EDUCATION_LEVEL_LABEL, LEAVE_TYPE_LABEL, leaveDeductLabel, projectLabel } from "@/lib/labels";
import { ENGINEER_JOB_TYPE_LABEL, ENGINEER_STEP_STATUS_LABEL, engineerStepDefinition, isBlankStep, jobOutcome } from "@/lib/engineer";
import { opportunityTitle } from "@/lib/sales";
import { planDatesLabel, planPeriodLabel, planTimeLabel } from "@/lib/overtime-plan";
import { canRevoke } from "./approval";
import { canActOnStep } from "@/lib/roles";
import { appealSummary } from "./attendance-appeal";
import { approverRoleLabel } from "@/components/shared/approval-status";

/** Super admin (2026-10-30) melihat & boleh memutuskan semua pengajuan yang menunggu, kecuali miliknya sendiri. */
async function isSuperAdmin(db: PrismaClient, userId: string) {
  return (await db.user.findUnique({ where: { id: userId }, select: { isSuperAdmin: true } }))?.isSuperAdmin ?? false;
}

/** Pengajuan yang menunggu keputusan user ini: step PENDING mencantumkan dia (super admin: semua). */
async function pendingQueueWhere(db: PrismaClient, userId: string): Promise<Prisma.ApprovalRequestWhereInput> {
  return (await isSuperAdmin(db, userId))
    ? { status: "PENDING", requesterId: { not: userId }, entityDeletedAt: null }
    : { status: "PENDING", steps: { some: { status: "PENDING", approverIds: { has: userId } } }, entityDeletedAt: null };
}

/** Jumlah pengajuan yang sedang menunggu persetujuan user ini (step PENDING). */
export async function countPendingApprovals(db: PrismaClient, userId: string): Promise<number> {
  return db.approvalRequest.count({ where: await pendingQueueWhere(db, userId) });
}

/** Id pengajuan yang sedang menunggu persetujuan user ini — filter sama dengan `countPendingApprovals` (lonceng notifikasi). */
export async function pendingApprovalIds(db: PrismaClient, userId: string): Promise<string[]> {
  const rows = await db.approvalRequest.findMany({ where: await pendingQueueWhere(db, userId), select: { id: true } });
  return rows.map((row) => row.id);
}

export type ApprovalRow = {
  id: string;
  module: ApprovalModule;
  entityId: string;
  entityNumber: string;
  status: RequestStatus;
  currentLevel: number | null;
  createdAt: string;
  completedAt: string | null;
  requesterName: string;
  requesterPosition: string | null;
  steps: ApprovalStepView[];
  /** true jika user yang login adalah approver step PENDING. */
  canApprove: boolean;
  /** HEALTH: nominal diajukan (dasar isian "nominal disetujui"); null untuk modul lain. */
  requestedAmount: number | null;
  /** LEAVE: hari dipotong dari saldo saat ini & jumlah hari kerja (dasar isian di dialog Setujui); null untuk modul lain. */
  leaveDeduct: { days: number; workingDays: number } | null;
  /** Reimburse overtime (2026-10-30): baris overtime yang nominalnya diisi approver di dialog Setujui; null = bukan. */
  overtimeLines: { itemId: string; label: string; amount: number | null }[] | null;
  /** User yang login boleh membatalkan persetujuan terakhir (approver yang menyetujui / Admin). */
  canRevoke: boolean;
  /** Bisa dikoreksi approver (modul dengan nominal/keterangan). */
  correctable: boolean;
  /** Riwayat koreksi approver (Fase 14). */
  corrections: CorrectionView[];
  /** Ringkasan singkat satu baris untuk tabel (2026-11-02); rincian lengkap di `summary` (tooltip & halaman detail). */
  headline: string | null;
  /** Rincian isi pengajuan untuk approver (mis. sertifikat yang diverifikasi, alasan appeal). */
  summary: string | null;
  /** File pendukung (mis. scan sertifikat) — approver boleh mengunduhnya. */
  file: { key: string; name: string } | null;
};

const include = {
  requester: { select: { email: true, employee: { select: { fullName: true, position: true } } } },
  steps: { orderBy: { level: "asc" as const } },
} satisfies Prisma.ApprovalRequestInclude;

type RequestWithSteps = Prisma.ApprovalRequestGetPayload<{ include: typeof include }>;

async function toRows(db: PrismaClient, requests: RequestWithSteps[], viewerId: string): Promise<ApprovalRow[]> {
  const viewer = await db.user.findUnique({ where: { id: viewerId }, select: { id: true, role: true, isSuperAdmin: true } });
  // Nama approver & pelaku untuk semua step sekaligus.
  const userIds = new Set(requests.flatMap((r) => r.steps.flatMap((s) => [...s.approverIds, ...(s.actedById ? [s.actedById] : [])])));
  const users = await db.user.findMany({
    where: { id: { in: [...userIds] } },
    select: { id: true, email: true, role: true, employee: { select: { fullName: true } } },
  });
  const nameOf = new Map(users.map((user) => [user.id, user.employee?.fullName ?? user.email]));
  const roleOf = new Map(users.map((user) => [user.id, user.role]));
  const healthIds = requests.filter((r) => r.module === "HEALTH").map((r) => r.entityId);
  const claims = healthIds.length
    ? await db.healthClaim.findMany({
        where: { id: { in: healthIds } },
        select: { id: true, amount: true, note: true, items: { orderBy: { id: "asc" }, include: { category: { select: { name: true } } } } },
      })
    : [];
  const claimAmountOf = new Map(claims.map((c) => [c.id, Number(c.amount)]));
  const claimOf = new Map(claims.map((c) => [c.id, c]));
  const correctionsOf = await listCorrections(db, requests.map((r) => r.id));
  const certIds = requests.filter((r) => r.module === "CERTIFICATE").map((r) => r.entityId);
  const certificates = certIds.length
    ? await db.certificate.findMany({ where: { id: { in: certIds } }, include: { employee: { select: { fullName: true } } } })
    : [];
  const certOf = new Map(certificates.map((c) => [c.id, c]));
  const appealIds = requests.filter((r) => r.module === "ATTENDANCE_APPEAL").map((r) => r.entityId);
  const appeals = appealIds.length
    ? await db.attendanceAppeal.findMany({ where: { id: { in: appealIds } }, include: { employee: { select: { fullName: true } } } })
    : [];
  const appealOf = new Map(appeals.map((a) => [a.id, a]));
  const leaveIds = requests.filter((r) => r.module === "LEAVE").map((r) => r.entityId);
  const leaves = leaveIds.length ? await db.leaveRequest.findMany({ where: { id: { in: leaveIds } } }) : [];
  const leaveOf = new Map(leaves.map((l) => [l.id, l]));
  const reimburseIds = requests.filter((r) => r.module === "REIMBURSE").map((r) => r.entityId);
  const overtimeItems = reimburseIds.length
    ? await db.reimbursementItem.findMany({
        where: { reimbursementId: { in: reimburseIds }, overtimeId: { not: null } },
        orderBy: { id: "asc" },
        include: { overtime: { include: { customer: { select: { name: true } } } } },
      })
    : [];
  const overtimeLinesOf = new Map<string, NonNullable<ApprovalRow["overtimeLines"]>>();
  for (const item of overtimeItems) {
    const o = item.overtime!;
    const label = `${formatDate(o.date, "short")} · ${formatTime(o.clockIn)}–${o.clockOut ? formatTime(o.clockOut) : "…"} (${formatDuration(o.clockOut ? overtimeMinutes(o.clockIn, o.clockOut) : 0)}) · ${o.customer?.name ?? "—"}`;
    const lines = overtimeLinesOf.get(item.reimbursementId) ?? [];
    lines.push({ itemId: item.id, label, amount: item.amount > 0n ? Number(item.amount) : null });
    overtimeLinesOf.set(item.reimbursementId, lines);
  }
  const overtimeIds = requests.filter((r) => r.module === "OVERTIME").map((r) => r.entityId);
  const overtimes = overtimeIds.length
    ? await db.overtime.findMany({
        where: { id: { in: overtimeIds } },
        include: { customer: { select: { name: true } }, project: { select: { code: true, name: true } }, plan: true },
      })
    : [];
  const overtimeOf = new Map(overtimes.map((o) => [o.id, o]));
  // Planning overtime (2026-11-30): rentang tanggal, jam rencana, customer · project, rencana pekerjaan.
  const planIds = requests.filter((r) => r.module === "OVERTIME_PLAN").map((r) => r.entityId);
  const plans = planIds.length
    ? await db.overtimePlan.findMany({ where: { id: { in: planIds } }, include: { customer: { select: { name: true } }, project: { select: { code: true, name: true } } } })
    : [];
  const planOf = new Map(plans.map((p) => [p.id, p]));
  // Peminjaman unit (Fase 16, 2026-11-17): kegunaan, peminjam, periode, unit + SN + posisi rak.
  const loanIds = requests.filter((r) => r.module === "DEMO_LOAN").map((r) => r.entityId);
  const loans = loanIds.length
    ? await db.demoLoan.findMany({
        where: { id: { in: loanIds } },
        include: {
          pic: { select: { fullName: true } },
          items: { orderBy: { id: "asc" }, include: { rack: { select: { name: true } }, asset: { select: { ownership: true, ownerName: true } } } },
        },
      })
    : [];
  const loanOf = new Map(loans.map((loan) => [loan.id, loan]));
  // Perpanjangan peminjaman (Tahap 16.4): jatuh tempo lama → baru, alasan, unit.
  const extensionIds = requests.filter((r) => r.module === "DEMO_LOAN_EXTENSION").map((r) => r.entityId);
  const extensions = extensionIds.length
    ? await db.demoLoanExtension.findMany({
        where: { id: { in: extensionIds } },
        include: { loan: { include: { items: { orderBy: { id: "asc" }, select: { deviceName: true, serialNo: true } } } } },
      })
    : [];
  const extensionOf = new Map(extensions.map((extension) => [extension.id, extension]));
  // Verifikasi Pengecekan Unit (2026-11-20): hasil cek Operational per unit (kondisi, catatan, tempat ditaruh).
  const returnIds = requests.filter((r) => r.module === "DEMO_LOAN_RETURN").map((r) => r.entityId);
  const returnLoans = returnIds.length
    ? await db.demoLoan.findMany({
        where: { id: { in: returnIds } },
        include: {
          receivedBy: { select: { email: true, employee: { select: { fullName: true } } } },
          items: { orderBy: { id: "asc" }, include: { returnRack: { select: { name: true } } } },
        },
      })
    : [];
  const returnLoanOf = new Map(returnLoans.map((loan) => [loan.id, loan]));
  // Pengembalian sebagian (2026-12-08): unit yang diajukan selesai lebih dulu + hasil cek / tindak lanjutnya.
  const releaseIds = requests.filter((r) => r.module === "DEMO_LOAN_RELEASE").map((r) => r.entityId);
  const releases = releaseIds.length
    ? await db.demoLoanRelease.findMany({
        where: { id: { in: releaseIds } },
        include: {
          loan: { select: { borrowerName: true, hafNumber: true, items: { select: { releasedAt: true } } } },
          items: { orderBy: { itemId: "asc" }, include: { item: { include: { returnRack: { select: { name: true } } } } } },
        },
      })
    : [];
  const releaseOf = new Map(releases.map((release) => [release.id, release]));
  // Pemeriksaan pekerjaan engineer (2026-12-14): hasil, engineer, langkah, kesimpulan. Tanpa harga / nilai opportunity.
  const jobIds = requests.filter((r) => r.module === "ENGINEER_JOB").map((r) => r.entityId);
  const engineerJobs = jobIds.length
    ? await db.engineerJob.findMany({
        where: { id: { in: jobIds } },
        include: {
          opportunity: { select: { name: true, customer: { select: { name: true } } } },
          assignees: { orderBy: { assignedAt: "asc" }, select: { user: { select: { email: true, employee: { select: { fullName: true } } } } } },
          steps: { orderBy: { sortOrder: "asc" }, select: { code: true, status: true, date: true, note: true, fileKey: true } },
        },
      })
    : [];
  const engineerJobOf = new Map(engineerJobs.map((job) => [job.id, job]));

  return requests.map((request) => ({
    id: request.id,
    module: request.module,
    entityId: request.entityId,
    entityNumber: request.entityNumber,
    status: request.status,
    currentLevel: request.currentLevel,
    createdAt: request.createdAt.toISOString(),
    completedAt: request.completedAt?.toISOString() ?? null,
    requesterName: request.requester.employee?.fullName ?? request.requester.email,
    requesterPosition: request.requester.employee?.position ?? null,
    steps: request.steps.map((step) => ({
      level: step.level,
      approvers: step.approverIds.map((id) => nameOf.get(id) ?? "—"),
      approverLabel: approverRoleLabel(step.approverIds.map((id) => roleOf.get(id))),
      status: step.status,
      actedBy: step.actedById ? (nameOf.get(step.actedById) ?? null) : null,
      actedAt: step.actedAt?.toISOString() ?? null,
      note: step.status === "REJECTED" ? step.note : null,
    })),
    canApprove:
      request.status === "PENDING" &&
      request.steps.some((step) => step.status === "PENDING" && canActOnStep(viewer ?? { id: viewerId, isSuperAdmin: false }, step, request.requesterId)),
    canRevoke: viewer ? canRevoke(viewer, request) : false,
    requestedAmount: request.module === "HEALTH" ? (claimAmountOf.get(request.entityId) ?? null) : null,
    leaveDeduct: (() => {
      const leave = request.module === "LEAVE" ? leaveOf.get(request.entityId) : undefined;
      return leave ? { days: leave.deductDays, workingDays: leave.workingDays } : null;
    })(),
    overtimeLines: overtimeLinesOf.get(request.entityId) ?? null,
    correctable: (CORRECTABLE_MODULES as readonly ApprovalModule[]).includes(request.module),
    corrections: correctionsOf.get(request.id) ?? [],
    ...(() => {
      const appeal = appealOf.get(request.entityId);
      if (request.module === "ATTENDANCE_APPEAL" && appeal) {
        const when = appeal.endDate ? `${formatDate(appeal.date, "short")} – ${formatDate(appeal.endDate, "short")}` : formatDate(appeal.date, "short");
        return {
          headline: `${APPEAL_REASON_LABEL[appeal.reason]} · ${when}`,
          summary: appealSummary(appeal),
          file: appeal.fileKey ? { key: appeal.fileKey, name: appeal.fileName ?? "Surat sakit" } : null,
        };
      }
      const overtime = overtimeOf.get(request.entityId);
      if (request.module === "OVERTIME" && overtime) {
        const parts = [
          `${formatDate(overtime.date, "short")} ${formatTime(overtime.clockIn)}–${overtime.clockOut ? formatTime(overtime.clockOut) : "…"}`,
          overtime.clockOut && formatDuration(overtimeMinutes(overtime.clockIn, overtime.clockOut)),
          [overtime.customer?.name, overtime.project && projectLabel(overtime.project)].filter(Boolean).join(" · "),
          overtime.activity,
        ];
        // 2026-11-30: approver melihat planning yang dipakai (atau "Tanpa planning").
        const plan = overtime.plan ? `Planning ${overtime.plan.number} (${planPeriodLabel(overtime.plan)})` : "Tanpa planning";
        return { headline: [...parts.slice(0, 2), overtime.plan ? null : "Tanpa planning"].filter(Boolean).join(" · "), summary: [...parts, plan].filter(Boolean).join(" · "), file: null };
      }
      const plan = planOf.get(request.entityId);
      if (request.module === "OVERTIME_PLAN" && plan) {
        return {
          headline: `${planPeriodLabel(plan)} · ${plan.customer.name}`,
          summary: [
            `Tanggal: ${planDatesLabel(plan)}`,
            `Jam rencana: ${planTimeLabel(plan.startTime, plan.endTime)} WIB (tiap hari)`,
            `Customer · project: ${plan.customer.name} · ${projectLabel(plan.project)}`,
            `Rencana pekerjaan: ${plan.activity}`,
          ].join("\n"),
          file: null,
        };
      }
      const loan = loanOf.get(request.entityId);
      if (request.module === "DEMO_LOAN" && loan) {
        const period = `${formatDate(loan.startDate, "short")} – ${formatDate(loan.dueDate, "short")} (${formatLoanDuration(toJakartaIsoDate(loan.startDate), toJakartaIsoDate(loan.dueDate))})`;
        const units = loan.items.map(
          (item) =>
            `${item.deviceName}${snSuffix(item.serialNo)}${item.rack && item.rackPosition ? ` · ${item.rack.name} ${item.rackPosition}` : ""}${
              item.asset.ownership === "AMI" ? "" : ` · ${ownershipText(item.asset.ownership, item.asset.ownerName)}`
            }`,
        );
        return {
          headline: `${loanPurposeText(loan.purpose, loan.purposeDetail)} · ${loan.borrowerName} · ${loan.items.length} unit`,
          summary: [
            `${LOAN_PURPOSE_LABEL[loan.purpose]} — ${loanPurposeDescription(loan.purpose, loan.purposeDetail)}`,
            `Peminjam: ${loan.borrowerName} (up: ${loan.contactName})`,
            `Periode: ${period}`,
            `PIC: ${loan.pic.fullName}`,
            ...units,
            loan.remarks && `Keperluan: ${loan.remarks}`,
          ]
            .filter(Boolean)
            .join("\n"),
          file: null,
        };
      }
      const checked = returnLoanOf.get(request.entityId);
      if (request.module === "DEMO_LOAN_RETURN" && checked) {
        const problems = checked.items.filter((item) => item.returnCondition && item.returnCondition !== "GOOD").length;
        const checker = checked.receivedBy ? (checked.receivedBy.employee?.fullName ?? checked.receivedBy.email) : null;
        return {
          headline: `Pengecekan · ${checked.borrowerName} · ${checked.items.length} unit${problems ? ` · ${problems} rusak / tidak lengkap, sudah ditindaklanjuti` : " · semua Baik"}`,
          summary: [
            `Pengecekan Unit peminjaman ke ${checked.borrowerName}${checked.hafNumber ? ` (HAF ${checked.hafNumber})` : ""}`,
            checked.returnedAt && `Tiba & dicek: ${formatDate(checked.returnedAt, "short")}${checker ? ` oleh ${checker}` : ""}`,
            ...checked.items.map(returnCheckLine),
            checked.returnNote && `Catatan: ${checked.returnNote}`,
            // Tindak lanjut diselesaikan sebelum verifikasi (revisi 2026-11-20).
            checked.followUpNote && `Catatan tindak lanjut: ${checked.followUpNote}`,
          ]
            .filter(Boolean)
            .join("\n"),
          file: null,
        };
      }
      const release = releaseOf.get(request.entityId);
      if (request.module === "DEMO_LOAN_RELEASE" && release) {
        const total = release.loan.items.length;
        const held = release.loan.items.filter((item) => !item.releasedAt).length - release.items.length;
        return {
          headline: `Pengembalian sebagian · ${release.loan.borrowerName} · ${release.items.length} dari ${total} unit`,
          summary: [
            `Unit yang sudah kembali diselesaikan lebih dulu — peminjaman ke ${release.loan.borrowerName}${release.loan.hafNumber ? ` (HAF ${release.loan.hafNumber})` : ""}`,
            `${release.items.length} dari ${total} unit${held > 0 ? ` · ${held} unit lain masih ditindaklanjuti` : ""}`,
            ...release.items.map(({ item }) => `${returnCheckLine(item)}${item.resolvedNote ? ` (${item.resolvedNote})` : ""}`),
            release.note && `Catatan: ${release.note}`,
          ]
            .filter(Boolean)
            .join("\n"),
          file: null,
        };
      }
      const engineerJob = engineerJobOf.get(request.entityId);
      if (request.module === "ENGINEER_JOB" && engineerJob) {
        const typeLabel = ENGINEER_JOB_TYPE_LABEL[engineerJob.type];
        const title = opportunityTitle(engineerJob.opportunity.customer.name, engineerJob.opportunity.name);
        const failed = engineerJob.steps.find((step) => step.status === "FAILED");
        const outcome = jobOutcome(engineerJob.type, engineerJob.result, failed?.code) ?? "Selesai";
        const stepLine = (step: (typeof engineerJob.steps)[number]) =>
          `${engineerStepDefinition(engineerJob.type, step.code).fullLabel}: ${isBlankStep(step) ? "belum disentuh" : ENGINEER_STEP_STATUS_LABEL[step.status]}`;
        return {
          headline: `${typeLabel} · ${title} · ${outcome}`,
          summary: [
            `${typeLabel} — ${title}`,
            `Engineer: ${engineerJob.assignees.map(({ user }) => user.employee?.fullName ?? user.email).join(", ") || "—"}`,
            `Hasil: ${outcome}`,
            ...engineerJob.steps.map(stepLine),
            `${engineerJob.result === "FAILED" ? "Alasan" : "Kesimpulan"}: ${engineerJob.conclusion ?? "—"}`,
          ].join("\n"),
          file: null,
        };
      }
      const extension = extensionOf.get(request.entityId);
      if (request.module === "DEMO_LOAN_EXTENSION" && extension) {
        const loan = extension.loan;
        const change = `${formatDate(extension.previousDueDate, "short")} → ${formatDate(extension.newDueDate, "short")}`;
        return {
          headline: `${loan.borrowerName} · jatuh tempo ${change}`,
          summary: [
            `Perpanjangan peminjaman ke ${loan.borrowerName} (up: ${loan.contactName})`,
            `Jatuh tempo: ${change}`,
            `Periode menjadi: ${formatDate(loan.startDate, "short")} – ${formatDate(extension.newDueDate, "short")} (${formatLoanDuration(toJakartaIsoDate(loan.startDate), toJakartaIsoDate(extension.newDueDate))})`,
            `Alasan: ${extension.reason}`,
            ...loan.items.map((item) => `${item.deviceName}${snSuffix(item.serialNo)}`),
          ].join("\n"),
          file: null,
        };
      }
      const otLines = overtimeLinesOf.get(request.entityId);
      if (otLines) {
        return { headline: `Reimburse overtime · ${otLines.length} sesi`, summary: `Reimburse overtime · ${otLines.length} sesi — isi nominal tiap sesi saat menyetujui`, file: null };
      }
      const leave = leaveOf.get(request.entityId);
      if (request.module === "LEAVE" && leave) {
        const start = formatDate(leave.startDate, "short");
        const end = formatDate(leave.endDate, "short");
        const parts = [
          LEAVE_TYPE_LABEL[leave.type],
          `${start === end ? start : `${start} – ${end}`} (${leave.workingDays} hari kerja)`,
          leaveDeductLabel(leave.deductDays, leave.workingDays),
        ];
        return { headline: parts.slice(0, 2).join(" · "), summary: parts.join(" · "), file: null };
      }
      // Klaim kesehatan (2026-11-06): ringkas di tabel, tiap baris di rincian.
      const claim = claimOf.get(request.entityId);
      if (request.module === "HEALTH" && claim) {
        const lines = claim.items.map((item) => [formatDate(item.date, "short"), item.category.name, formatRupiah(item.amount), item.note].filter(Boolean).join(" · "));
        return {
          headline: `${claim.items.length} baris · ${formatRupiah(claim.amount)}`,
          summary: [...lines, claim.note && `Catatan: ${claim.note}`].filter(Boolean).join("\n"),
          file: null,
        };
      }
      const c = certOf.get(request.entityId);
      if (request.module !== "CERTIFICATE" || !c) return { headline: null, summary: null, file: null };
      const parts = [
        `${c.name} (${c.employee.fullName})`,
        c.issuer && `Penerbit ${c.issuer}`,
        c.level && `Level ${c.level}`,
        c.degree && `Jenjang ${EDUCATION_LEVEL_LABEL[c.degree]}`,
        c.number && !c.level && !c.degree && `No. ${c.number}`,
        c.type === "IJAZAH" ? `Lulus ${formatDate(c.graduationDate ?? c.startDate, "short")}` : `Diambil ${formatDate(c.startDate, "short")}`,
        c.type === "IJAZAH"
          ? null
          : c.endDate
            ? `Berlaku s/d ${formatDate(c.endDate, "short")}`
            : "Permanen",
      ];
      return { headline: c.name, summary: parts.filter(Boolean).join(" · "), file: c.fileKey ? { key: c.fileKey, name: c.name } : null };
    })(),
  }));
}

/**
 * Satu pengajuan untuk halaman detail `/approval/[id]` (2026-11-02). Admin: semua; Approver: hanya yang mencantumkan dia
 * di salah satu level (atau yang bisa ia putuskan sebagai super admin). null = tidak ada / tidak berhak.
 */
export async function getApprovalDetail(db: PrismaClient, requestId: string, viewer: { id: string; role: string }): Promise<ApprovalRow | null> {
  const request = await db.approvalRequest.findUnique({ where: { id: requestId }, include });
  // Entitasnya dihapus Admin (2026-12-08, peminjaman unit) → dianggap tidak ada.
  if (!request || request.entityDeletedAt) return null;
  const involved = request.steps.some((step) => step.approverIds.includes(viewer.id) || step.actedById === viewer.id);
  if (viewer.role !== "ADMIN" && !involved) return null;
  const [row] = await toRows(db, [request], viewer.id);
  return row;
}

/** Sama dengan `getApprovalDetail`, dicari dari entitas modul — untuk tombol aksi di halaman detail modul (2026-11-04). */
export async function getApprovalForEntity(db: PrismaClient, module: ApprovalModule, entityId: string, viewer: { id: string; role: string }): Promise<ApprovalRow | null> {
  const request = await db.approvalRequest.findUnique({ where: { module_entityId: { module, entityId } }, select: { id: true } });
  return request ? getApprovalDetail(db, request.id, viewer) : null;
}

export type ApprovalTimeline = { currentLevel: number | null; steps: ApprovalStepView[]; corrections: CorrectionView[] };

/**
 * Riwayat approval satu entitas (langkah + koreksi approver) untuk halaman detail modul. TANPA cek hak akses — halaman
 * pemanggil yang mengecek (pemilik / Admin / approver yang ditugaskan). Belum ada approval → kosong.
 */
export async function getApprovalTimeline(db: PrismaClient, module: ApprovalModule, entityId: string): Promise<ApprovalTimeline> {
  const request = await db.approvalRequest.findUnique({
    where: { module_entityId: { module, entityId } },
    include: { steps: { orderBy: { level: "asc" } } },
  });
  if (!request) return { currentLevel: null, steps: [], corrections: [] };
  const userIds = request.steps.flatMap((step) => [...step.approverIds, ...(step.actedById ? [step.actedById] : [])]);
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, email: true, role: true, employee: { select: { fullName: true } } },
  });
  const nameOf = new Map(users.map((user) => [user.id, user.employee?.fullName ?? user.email]));
  const roleOf = new Map(users.map((user) => [user.id, user.role]));
  const steps = request.steps.map<ApprovalStepView>((step) => ({
    level: step.level,
    approvers: step.approverIds.map((id) => nameOf.get(id) ?? "—"),
    approverLabel: approverRoleLabel(step.approverIds.map((id) => roleOf.get(id))),
    status: step.status,
    actedBy: step.actedById ? (nameOf.get(step.actedById) ?? null) : null,
    actedAt: step.actedAt?.toISOString() ?? null,
    note: step.status === "REJECTED" ? step.note : null,
  }));
  const corrections = (await listCorrections(db, [request.id])).get(request.id) ?? [];
  return { currentLevel: request.currentLevel, steps, corrections };
}

/** Antrian milik user yang login: pengajuan dengan step PENDING yang mencantumkan dia (super admin: semua). */
export async function listMyApprovalQueue(db: PrismaClient, userId: string): Promise<ApprovalRow[]> {
  const requests = await db.approvalRequest.findMany({
    where: await pendingQueueWhere(db, userId),
    // Terbaru di atas (2026-11-20, permintaan user: semua daftar pengajuan urut paling baru).
    orderBy: { createdAt: "desc" },
    include,
  });
  return toRows(db, requests, userId);
}

/**
 * Monitor pengajuan (terbaru dulu). Admin: semua; Approver (`onlyInvolving`): hanya pengajuan yang
 * mencantumkan dia sebagai approver di salah satu level.
 */
export async function listAllApprovals(db: PrismaClient, viewerId: string, limit = 500, onlyInvolving = false): Promise<ApprovalRow[]> {
  const requests = await db.approvalRequest.findMany({
    where: { entityDeletedAt: null, ...(onlyInvolving ? { steps: { some: { approverIds: { has: viewerId } } } } : {}) },
    orderBy: { createdAt: "desc" },
    take: limit,
    include,
  });
  return toRows(db, requests, viewerId);
}

/** Pengajuan milik user (terbaru dulu) — dashboard Staf. */
export async function listMyRequests(db: PrismaClient, userId: string, limit = 8): Promise<ApprovalRow[]> {
  const requests = await db.approvalRequest.findMany({
    where: { requesterId: userId, entityDeletedAt: null },
    orderBy: { createdAt: "desc" },
    take: limit,
    include,
  });
  return toRows(db, requests, userId);
}
