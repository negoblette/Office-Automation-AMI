// Hak akses unduh file (Tech Spec §8, URD NF-04).
// File tersimpan sebagai key di Document, Certificate, AttendanceAppeal (surat sakit), dan EngineerJobStep (hasil
// pekerjaan engineer); dokumen kandidat juga di Document.
// Pemilik file = karyawan pemilik data tersebut.
import type { PrismaClient, Role } from "@/generated/prisma/client";
import { type FileExtension, MIME_TYPES } from "@/lib/storage/validate";
import { ENGINEER_DIVISION, SALES_DIVISION } from "./portal";

export type FileOwner = {
  /** null = tidak ada karyawan pemilik (mis. dokumen kandidat) → hanya Admin. */
  employeeId: string | null;
  /** User yang tercantum sebagai approver pengajuan terkait file ini (mis. verifikator sertifikat). */
  approverIds?: string[];
  /** User lain yang boleh membuka file ini (pekerjaan engineer: engineer yang ditunjuk, sales pemilik, kepala divisi). */
  viewerIds?: string[];
  fileName: string;
  mimeType: string;
};

export type FileAccessRepository = {
  findFileOwner(key: string): Promise<FileOwner | null>;
};

/**
 * Admin boleh semua file. Approver (role APPROVER) boleh file pengajuan yang mencantumkan dirinya
 * sebagai approver. Staf hanya file miliknya sendiri, atau file yang mencantumkannya di `viewerIds`.
 */
export function canAccessFile(user: { id?: string; role: Role; employeeId: string | null }, owner: FileOwner): boolean {
  if (user.role === "ADMIN") return true;
  if (user.id && (owner.approverIds?.includes(user.id) || owner.viewerIds?.includes(user.id))) return true;
  return owner.employeeId !== null && owner.employeeId === user.employeeId;
}

function mimeOf(key: string): string {
  return MIME_TYPES[key.split(".").pop() as FileExtension] ?? "application/octet-stream";
}

/** Cukup `prisma` atau `tx` dari `$transaction`. */
export type FileAccessDb = Pick<PrismaClient, "document" | "certificate" | "approvalRequest" | "attendanceAppeal" | "engineerJobStep" | "user">;

export function prismaFileAccessRepository(db: FileAccessDb): FileAccessRepository {
  return {
    async findFileOwner(key) {
      const document = await db.document.findFirst({
        where: { fileKey: key, deletedAt: null },
        select: { employeeId: true, fileName: true, mimeType: true, familyMember: { select: { employeeId: true } } },
      });
      if (document) {
        return {
          employeeId: document.employeeId ?? document.familyMember?.employeeId ?? null,
          fileName: document.fileName,
          mimeType: document.mimeType,
        };
      }

      const certificate = await db.certificate.findFirst({
        where: { fileKey: key, deletedAt: null },
        select: { id: true, employeeId: true, name: true },
      });
      if (certificate) {
        const request = await db.approvalRequest.findUnique({
          where: { module_entityId: { module: "CERTIFICATE", entityId: certificate.id } },
          select: { steps: { select: { approverIds: true } } },
        });
        return {
          employeeId: certificate.employeeId,
          fileName: `${certificate.name}.${key.split(".").pop()}`,
          mimeType: mimeOf(key),
          approverIds: request?.steps.flatMap((s) => s.approverIds) ?? [],
        };
      }

      // Bukti surat sakit appeal absensi (2026-10-14): pemilik & approver appeal.
      const appeal = await db.attendanceAppeal.findFirst({ where: { fileKey: key }, select: { id: true, employeeId: true, fileName: true } });
      if (appeal) {
        const request = await db.approvalRequest.findUnique({
          where: { module_entityId: { module: "ATTENDANCE_APPEAL", entityId: appeal.id } },
          select: { steps: { select: { approverIds: true } } },
        });
        return { employeeId: appeal.employeeId, fileName: appeal.fileName ?? key, mimeType: mimeOf(key), approverIds: request?.steps.flatMap((s) => s.approverIds) ?? [] };
      }

      // Hasil pekerjaan engineer (2026-12-11): engineer yang ditunjuk, sales pemilik opportunity, serta Kepala Divisi
      // Engineer & Sales (Approver divisinya) — sama dengan yang boleh melihat pekerjaannya. File PoC / Tender juga untuk tim
      // Implementation opportunity yang sama (2026-12-18): tampil di rincian langkah Handover dari PoC.
      const step = await db.engineerJobStep.findFirst({
        where: { fileKey: key, job: { opportunity: { deletedAt: null } } },
        select: {
          fileName: true,
          job: {
            select: {
              type: true,
              assignees: { select: { userId: true } },
              opportunity: {
                select: { ownerId: true, engineerJobs: { where: { type: "IMPLEMENTATION" }, select: { assignees: { select: { userId: true } } } } },
              },
            },
          },
        },
      });
      if (step) {
        const heads = await db.user.findMany({
          where: { role: "APPROVER", isActive: true, employee: { status: "ACTIVE", division: { in: [ENGINEER_DIVISION, SALES_DIVISION] } } },
          select: { id: true },
        });
        const { job } = step;
        const implementationTeam = job.type === "POC" || job.type === "TENDER" ? job.opportunity.engineerJobs.flatMap((j) => j.assignees.map((a) => a.userId)) : [];
        return {
          employeeId: null,
          fileName: step.fileName ?? key,
          mimeType: mimeOf(key),
          viewerIds: [job.opportunity.ownerId, ...job.assignees.map((a) => a.userId), ...implementationTeam, ...heads.map((h) => h.id)],
        };
      }

      return null;
    },
  };
}
