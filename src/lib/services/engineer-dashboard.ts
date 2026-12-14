// Dashboard Portal Engineer (2026-12-11): pelacakan pekerjaan untuk Kepala Divisi Engineer & Admin (semua pekerjaan, per
// engineer), dan untuk engineer (pekerjaannya sendiri). Semuanya dihitung dari `loadEngineerJobs`, jadi hak lihatnya sama
// dengan daftar pekerjaan. Bagian "sekarang" tidak ikut tahun; rekap per tahun mengikuti tahun kalender.
import type { EngineerJobType, PrismaClient } from "@/generated/prisma/client";
import { ENGINEER_JOB_STEPS, ENGINEER_JOB_TYPE_LABEL, ENGINEER_JOB_TYPES, engineerStepDefinition, isOpenJob } from "@/lib/engineer";
import { toJakartaIsoDate } from "@/lib/format";
import type { Actor } from "./access";
import { type EngineerJobView, type LoadedEngineerJob, loadEngineerJobs } from "./engineer-job";
import { leadsEngineers, listEngineers } from "./portal";

/** Pekerjaan berjalan tanpa isian baru selama ini dianggap perlu ditanyakan. */
export const STALE_DAYS = 7;

const daysBetween = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000));
const average = (values: number[]) => (values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null);

type JobEvent = { key: string; at: Date; actor: string | null; text: string; tone: "default" | "success" | "danger" };

const STEP_EVENT = { DONE: "menyelesaikan", SKIPPED: "melewati", PENDING: "memperbarui", FAILED: "memperbarui" } as const;

/**
 * Riwayat satu pekerjaan, terbaru dulu: diminta, ditugaskan, langkah diisi, unit dipinjam, dan berakhir. Disusun dari data terakhir, jadi
 * langkah yang diubah dua kali tampil sekali dengan waktu terakhirnya (riwayat lengkap ada di AuditLog).
 */
export function jobEvents(job: EngineerJobView): JobEvent[] {
  const events = new Map<string, JobEvent>();
  const merged = new Map<string, string[]>();
  // Isian pada waktu yang sama (mis. Lewati PoC = 4 langkah) digabung jadi satu baris.
  const add = (kind: string, at: Date, actor: string | null, subject: string, text: (subjects: string) => string) => {
    const key = `${job.id}:${kind}:${at.getTime()}`;
    const subjects = [...(merged.get(key) ?? []), subject];
    merged.set(key, subjects);
    events.set(key, { key, at, actor, text: text(subjects.join(", ")), tone: "default" });
  };

  add("requested", job.createdAt, job.requestedByName, ENGINEER_JOB_TYPE_LABEL[job.type], (type) => `meminta ${type}`);
  for (const engineer of job.engineers) add("assigned", engineer.assignedAt, null, engineer.name, (names) => `${names} ditugaskan`);
  for (const step of job.steps) {
    if (step.filledAt) add(`step-${step.status}`, step.filledAt, step.filledByName, step.fullLabel, (labels) => `${STEP_EVENT[step.status]} ${labels}`);
  }
  for (const loan of job.loans) add("loan", loan.submittedAt, loan.requesterName, loan.number, (numbers) => `mengajukan pinjam unit demo ${numbers}`);
  // Sejak 2026-12-14 diperiksa dulu: diajukan engineer, lalu selesai saat disetujui pemeriksa. Pekerjaan lama tanpa `submittedAt`.
  if (job.submittedAt) {
    const key = `${job.id}:submitted`;
    events.set(key, {
      key,
      at: job.submittedAt,
      actor: job.completedByName,
      text: job.outcome ? `mengajukan pemeriksaan: ${job.outcome}` : "menyelesaikan pekerjaan, diajukan untuk diperiksa",
      tone: "default",
    });
  }
  if (job.completedAt) {
    const key = `${job.id}:completed`;
    events.set(key, {
      key,
      at: job.completedAt,
      actor: job.submittedAt ? null : job.completedByName,
      text: job.submittedAt
        ? `Pekerjaan selesai diperiksa${job.outcome ? `: ${job.outcome}` : ""}`
        : job.outcome
          ? `menutup pekerjaan: ${job.outcome}`
          : "menyelesaikan pekerjaan",
      tone: job.result === "FAILED" ? "danger" : "success",
    });
  }
  if (job.cancelledAt) {
    const key = `${job.id}:cancelled`;
    events.set(key, { key, at: job.cancelledAt, actor: job.cancelledByName, text: `membatalkan pekerjaan: ${job.cancelReason ?? "—"}`, tone: "default" });
  }
  return [...events.values()].sort((a, b) => b.at.getTime() - a.at.getTime());
}

/** Waktu kegiatan terakhir: langkah diisi, unit dipinjam, engineer ditugaskan, atau saat diminta. */
export const lastActivityOf = (job: EngineerJobView) => jobEvents(job)[0].at;

export function toTrackedJob(job: LoadedEngineerJob, today: string) {
  const idleDays = daysBetween(toJakartaIsoDate(lastActivityOf(job)), today);
  return {
    ...job,
    ageDays: daysBetween(toJakartaIsoDate(job.createdAt), today),
    idleDays,
    // Menunggu Operational bukan berarti engineer-nya diam.
    stale: !job.waiting && idleDays >= STALE_DAYS,
    // Selama diperiksa, keterlambatan berhenti di tanggal diajukan (`clockDate`).
    lateDays: job.late && job.targetDate ? daysBetween(job.targetDate, job.clockDate) : 0,
    /** Lewat target Sales atau lewat timer Implementation, diambil yang paling lama. */
    behindDays: Math.max(job.late && job.targetDate ? daysBetween(job.targetDate, job.clockDate) : 0, job.overdue ? -job.dueLeft! : 0),
  };
}

export type TrackedJob = ReturnType<typeof toTrackedJob>;

/** Beban tiap engineer: semua akun Engineer aktif (juga yang sedang kosong) + yang masih memegang pekerjaan. */
function workload(jobs: TrackedJob[], engineers: { id: string; name: string }[], yearJobs: LoadedEngineerJob[]) {
  const people = new Map(engineers.map((engineer) => [engineer.id, engineer.name]));
  for (const job of jobs) for (const engineer of job.engineers) people.set(engineer.id, engineer.name);
  const holds = (id: string) => (job: EngineerJobView) => job.engineers.some((engineer) => engineer.id === id);
  return [...people]
    .map(([id, name]) => {
      const running = jobs.filter(holds(id));
      const finished = yearJobs.filter(holds(id));
      return {
        id,
        name,
        running: running.length,
        late: running.filter((job) => job.behindDays > 0).length,
        stale: running.filter((job) => job.stale).length,
        finished: finished.length,
        averageDays: averageDays(finished),
      };
    })
    .sort((a, b) => b.running - a.running || a.name.localeCompare(b.name, "id"));
}

/** Lama pengerjaan dalam hari kalender, dari diminta sampai diajukan untuk diperiksa (pekerjaan lama: sampai ditutup). */
const durationDays = (job: LoadedEngineerJob) => daysBetween(toJakartaIsoDate(job.createdAt), toJakartaIsoDate(job.submittedAt ?? job.completedAt!));

/** Rata-rata lama pengerjaan. Implementation dipisah karena ikut menunggu barang datang. */
const averageDays = (finished: LoadedEngineerJob[]) => ({
  presales: average(finished.filter((job) => job.type !== "IMPLEMENTATION").map(durationDays)),
  implementation: average(finished.filter((job) => job.type === "IMPLEMENTATION").map(durationDays)),
});

/** Jumlah pekerjaan berjalan di tiap langkah, hanya jenis yang sedang ada pekerjaannya. */
function positions(jobs: TrackedJob[]) {
  return ENGINEER_JOB_TYPES.map((type) => {
    const ofType = jobs.filter((job) => job.type === type);
    const working = ofType.filter((job) => job.status !== "REVIEW");
    const at = (stepCode: string | null) =>
      working.filter((job) => (job.steps.find((step) => step.id === job.currentStepId)?.code ?? null) === stepCode).map((job) => job.title);
    return {
      type,
      label: ENGINEER_JOB_TYPE_LABEL[type],
      total: ofType.length,
      steps: [
        ...ENGINEER_JOB_STEPS[type].map((step) => ({ code: step.code, label: step.scheduled ? step.label : (step.waiting ?? engineerStepDefinition(type, step.code).fullLabel), titles: at(step.code) })),
        { code: "READY", label: "Tinggal diselesaikan", titles: at(null) },
        { code: "REVIEW", label: "Menunggu diperiksa", titles: ofType.filter((job) => job.status === "REVIEW").map((job) => job.title) },
      ],
    };
  }).filter((group) => group.total > 0);
}

function yearSummary(jobs: LoadedEngineerJob[], year: number) {
  const inYear = (date: Date | null) => date !== null && Number(toJakartaIsoDate(date).slice(0, 4)) === year;
  const monthOf = (date: Date) => Number(toJakartaIsoDate(date).slice(5, 7));
  const requested = jobs.filter((job) => inYear(job.createdAt));
  const finished = jobs.filter((job) => job.status === "DONE" && inYear(job.completedAt));
  const cancelled = jobs.filter((job) => job.status === "CANCELLED" && inYear(job.cancelledAt));
  const results = (type: EngineerJobType) => {
    const judged = finished.filter((job) => job.type === type && job.result);
    return { passed: judged.filter((job) => job.result === "PASSED").length, total: judged.length };
  };
  const failed = finished.filter((job) => job.result === "FAILED");
  return {
    finished,
    finishedCount: finished.length,
    cancelledCount: cancelled.length,
    averageDays: averageDays(finished),
    tender: results("TENDER"),
    poc: results("POC"),
    months: Array.from({ length: 12 }, (_, index) => ({
      month: index + 1,
      requested: requested.filter((job) => monthOf(job.createdAt) === index + 1).length,
      finished: finished.filter((job) => monthOf(job.completedAt!) === index + 1).length,
      cancelled: cancelled.filter((job) => monthOf(job.cancelledAt!) === index + 1).length,
    })),
    /** Tahap tempat tender / PoC gagal, urut sesuai alurnya; hanya yang pernah ada. */
    failures: ENGINEER_JOB_TYPES.flatMap((type) =>
      ENGINEER_JOB_STEPS[type].map((step) => ({
        key: `${type}:${step.code}`,
        label: `${ENGINEER_JOB_TYPE_LABEL[type]}: ${step.label}`,
        jobs: failed
          .filter((job) => job.type === type && job.steps.some((s) => s.code === step.code && s.status === "FAILED"))
          .map((job) => ({ id: job.id, title: job.title, reason: job.conclusion ?? "—" })),
      })),
    ).filter((row) => row.jobs.length > 0),
  };
}

const RECENT_EVENTS = 12;

export async function getEngineerDashboard(db: PrismaClient, viewer: Actor, requestedYear?: number) {
  const today = toJakartaIsoDate();
  const thisYear = Number(today.slice(0, 4));
  const [jobs, isLead, engineers] = await Promise.all([loadEngineerJobs(db, viewer), leadsEngineers(db, viewer), listEngineers(db)]);

  const tracked = jobs.filter((job) => isOpenJob(job.status)).map((job) => toTrackedJob(job, today));
  const waiting = tracked.filter((job) => job.status === "REQUESTED").sort((a, b) => b.ageDays - a.ageDays);
  // Yang perlu dikejar dulu: lewat target (terlama), lalu target terdekat (urutan `loadEngineerJobs`).
  const running = tracked.filter((job) => job.status !== "REQUESTED").sort((a, b) => b.behindDays - a.behindDays);

  const firstYear = Math.min(thisYear, ...jobs.map((job) => Number(toJakartaIsoDate(job.createdAt).slice(0, 4))));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, index) => thisYear - index);
  const year = requestedYear !== undefined && years.includes(requestedYear) ? requestedYear : thisYear;
  const { finished, ...summary } = yearSummary(jobs, year);

  return {
    isLead,
    waiting,
    running,
    lateCount: running.filter((job) => job.behindDays > 0).length,
    staleCount: running.filter((job) => job.stale).length,
    engineers,
    workload: workload(running, engineers, finished),
    positions: positions(running),
    year,
    years,
    summary,
    recent: jobs
      .flatMap((job) => jobEvents(job).map((event) => ({ ...event, jobId: job.id, jobTitle: `${ENGINEER_JOB_TYPE_LABEL[job.type]} · ${job.title}` })))
      .sort((a, b) => b.at.getTime() - a.at.getTime())
      .slice(0, RECENT_EVENTS),
  };
}

export type EngineerDashboard = Awaited<ReturnType<typeof getEngineerDashboard>>;
