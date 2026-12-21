// Pinjam unit demo untuk PoC dari Portal Engineer (2026-12-11): satu data, dua pintu. Yang dibuat tetap peminjaman Inventaris
// biasa (`createDemoLoan`: nomor PTF, stok, approval DEMO_LOAN, langkah Operational), hanya ditautkan ke pekerjaannya.
// Boleh beberapa peminjaman per pekerjaan, dan tidak wajib. Menutup pekerjaan tidak mengubah peminjamannya.
import type { PrismaClient } from "@/generated/prisma/client";
import { defaultLoanEnd } from "@/lib/demo-loan";
import { canBorrowUnits } from "@/lib/engineer";
import { FEATURES } from "@/lib/features";
import { toJakartaIsoDate } from "@/lib/format";
import type { DemoLoanInput } from "@/lib/validators/demo-loan";
import type { Actor } from "./access";
import { createDemoLoan } from "./demo-loan";
import { findWorkable, getEngineerJob } from "./engineer-job";
import { ServiceError } from "./errors";

/** Ajukan peminjaman dari pekerjaan PoC / Tender: engineer yang ditunjuk, Kepala Divisi Engineer, atau Admin. */
export async function submitJobLoan(db: PrismaClient, actor: Actor, jobId: string, input: DemoLoanInput, today = toJakartaIsoDate()) {
  if (!FEATURES.engineerDemoLoan) throw new ServiceError("Pinjam unit demo dari Portal Engineer sedang ditahan. Peminjaman diatur Sales lewat menu Inventaris.");
  return db.$transaction(async (tx) => {
    const job = await findWorkable(tx, actor, jobId);
    if (!canBorrowUnits(job.status, job.steps)) throw new ServiceError("Unit demo hanya bisa dipinjam untuk pekerjaan yang ada PoC-nya");
    return createDemoLoan(tx, actor, { ...input, purpose: "POC", purposeDetail: null }, today, job.id);
  });
}

/** Isian awal form dari pekerjaannya; `null` = pekerjaan tidak terlihat atau tidak bisa meminjam unit. */
export async function getJobLoanDefaults(db: PrismaClient, viewer: Actor, jobId: string, today = toJakartaIsoDate()) {
  if (!FEATURES.engineerDemoLoan) return null;
  const job = await getEngineerJob(db, viewer, jobId);
  if (!job || !canBorrowUnits(job.status, job.steps)) return null;
  // PIC = yang mengajukan bila ia mengerjakannya, selain itu engineer pertama yang ditunjuk.
  const picUserId = job.engineers.find((engineer) => engineer.id === viewer.id)?.id ?? job.engineers[0]?.id;
  const pic = picUserId ? await db.user.findUnique({ where: { id: picUserId }, select: { employeeId: true } }) : null;
  const schedule = job.steps.find((step) => step.code === "SCHEDULE")?.date;
  const startDate = schedule && schedule > today ? schedule : today;
  return {
    job: { id: job.id, number: job.number, type: job.type },
    borrowerName: job.opportunity.customerName,
    contactName: job.opportunity.contact?.fullName ?? "",
    contactEmail: job.opportunity.contact?.email ?? "",
    picId: pic?.employeeId ?? "",
    startDate,
    dueDate: defaultLoanEnd(startDate),
  };
}
