"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { type ActionResult, toActionError } from "@/lib/actions";
import { assertNightLockAllows, type CurrentUser, requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { enqueueApprovalNotifications } from "@/lib/mail/approval-emails";
import { ServiceError } from "@/lib/services/errors";
import { isOvertimeReimbursement } from "@/lib/services/night-lock";
import { IMPORT_MAX_BYTES, type ImportResult, ImportFileError, parseReimburseWorkbook } from "@/lib/services/reimburse-import";
import { getReimbursementFormOptions } from "@/lib/services/reimbursement-queries";
import { toJakartaIsoDate } from "@/lib/format";
import { deleteReimbursementDraft, saveIncompleteReimbursementDraft, saveReimbursementDraft, submitReimbursement } from "@/lib/services/reimbursement";
import { reimbursementDraftFormSchema, reimbursementFormSchema, reimbursementSchema } from "@/lib/validators/reimbursement";

function revalidateReimburse() {
  revalidatePath("/reimburse", "layout");
  revalidatePath("/approval");
}

/**
 * Kunci jam malam Engineer (2026-12-07): yang boleh hanya reimburse overtime — pengajuan yang sudah berisi sesi overtime,
 * atau (untuk simpan) isian berisi `overtimeIds`. Di luar try: redirect = throw.
 */
async function requireUserForReimbursement(reimbursementId: unknown, values?: unknown): Promise<CurrentUser> {
  const user = await requireUser({ nightLock: "allow" });
  await assertNightLockAllows(user, async () => {
    if (values !== undefined) {
      const overtimeIds = values && typeof values === "object" ? (values as { overtimeIds?: unknown }).overtimeIds : undefined;
      if (!Array.isArray(overtimeIds) || !overtimeIds.length) return false;
      if (reimbursementId === null) return true;
    }
    return typeof reimbursementId === "string" && isOvertimeReimbursement(prisma, reimbursementId);
  });
  return user;
}


/**
 * Simpan draft (baru/ubah) dan — jika `submit` — langsung ajukan. Pemohon selalu user yang
 * login; email approval di-enqueue setelah transaksi commit.
 */
export async function saveReimbursementAction(
  reimbursementId: string | null,
  values: unknown,
  submit: boolean,
): Promise<ActionResult<{ reimbursementId: string; number?: string }>> {
  const user = await requireUserForReimbursement(reimbursementId, values);
  try {
    const input = reimbursementSchema.parse(values);
    const saved = await saveReimbursementDraft(prisma, user, z.string().nullable().parse(reimbursementId), input);

    let number: string | undefined;
    if (submit) {
      const submitted = await submitReimbursement(prisma, user, saved.reimbursementId);
      await enqueueApprovalNotifications(prisma, submitted.notifications);
      number = submitted.number;
    }
    revalidateReimburse();
    return { ok: true, data: { reimbursementId: saved.reimbursementId, number } };
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Tombol Simpan Draft (2026-11-04): isian lengkap → draft biasa; belum lengkap → isian disimpan apa adanya supaya bisa
 * dilanjutkan nanti. `values` = isian mentah form (bukan hasil validasi).
 */
export async function saveReimbursementDraftAction(
  reimbursementId: string | null,
  values: unknown,
): Promise<ActionResult<{ reimbursementId: string; complete: boolean }>> {
  const user = await requireUser();
  try {
    const id = z.string().nullable().parse(reimbursementId);
    const parsed = reimbursementFormSchema.safeParse(values);
    if (parsed.success) {
      try {
        const saved = await saveReimbursementDraft(prisma, user, id, parsed.data);
        revalidateReimburse();
        return { ok: true, data: { reimbursementId: saved.reimbursementId, complete: true } };
      } catch (error) {
        // Aturan bisnis belum terpenuhi (mis. Nama – Jabatan kosong) → tetap tersimpan sebagai draft belum lengkap.
        if (!(error instanceof ServiceError)) throw error;
      }
    }
    const saved = await saveIncompleteReimbursementDraft(prisma, user, id, reimbursementDraftFormSchema.parse(values));
    revalidateReimburse();
    return { ok: true, data: { reimbursementId: saved.reimbursementId, complete: false } };
  } catch (error) {
    return toActionError(error);
  }
}

/** Ajukan draft yang sudah tersimpan (dari halaman detail). */
export async function submitReimbursementAction(reimbursementId: string): Promise<ActionResult> {
  const user = await requireUserForReimbursement(reimbursementId);
  try {
    const submitted = await submitReimbursement(prisma, user, z.string().min(1).parse(reimbursementId));
    await enqueueApprovalNotifications(prisma, submitted.notifications);
    revalidateReimburse();
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteReimbursementAction(reimbursementId: string): Promise<ActionResult> {
  const user = await requireUserForReimbursement(reimbursementId);
  try {
    await deleteReimbursementDraft(prisma, user, z.string().min(1).parse(reimbursementId));
    revalidateReimburse();
    return { ok: true, data: undefined };
  } catch (error) {
    return toActionError(error);
  }
}

/**
 * Unggah Excel (2026-12-08): baca file template di memori (tidak disimpan) → kunjungan untuk MENGISI form. Tidak menyimpan
 * apa pun; Simpan Draft / Ajukan tetap lewat aksi di atas dengan validasi lengkap.
 */
export async function importReimburseExcelAction(formData: FormData): Promise<ActionResult<ImportResult>> {
  const user = await requireUser();
  try {
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new ServiceError("Pilih file Excel (.xlsx) terlebih dahulu");
    if (file.size > IMPORT_MAX_BYTES) throw new ServiceError("File terlalu besar (maksimal 1 MB). Pakai template dari tombol Unduh Template.");
    const employee = user.employeeId
      ? await prisma.employee.findUnique({ where: { id: user.employeeId }, select: { division: true, status: true } })
      : null;
    if (employee?.status !== "ACTIVE") throw new ServiceError("Akun Anda belum terhubung ke data karyawan aktif");
    const options = await getReimbursementFormOptions(prisma, employee.division);
    const result = await parseReimburseWorkbook(new Uint8Array(await file.arrayBuffer()), options, toJakartaIsoDate());
    return { ok: true, data: result };
  } catch (error) {
    if (error instanceof ImportFileError) return { ok: false, error: error.message };
    return toActionError(error);
  }
}
