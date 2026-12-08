import { getReadyUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { toJakartaIsoDate } from "@/lib/format";
import { buildReimburseTemplate } from "@/lib/services/reimburse-import";
import { getReimbursementFormOptions } from "@/lib/services/reimbursement-queries";
import { textResponse, xlsxResponse } from "@/lib/xlsx-response";

/**
 * Template Excel impor reimburse (2026-12-08): dropdown perusahaan, project, dan tipe (sesuai divisi pemohon) dari master
 * saat diunduh. Tidak berisi data pribadi — hanya untuk karyawan aktif yang bisa mengajukan reimburse.
 */
export async function GET() {
  const user = await getReadyUser();
  if (!user) return textResponse("Silakan login terlebih dahulu", 401);
  const employee = user.employeeId
    ? await prisma.employee.findUnique({ where: { id: user.employeeId }, select: { division: true, status: true } })
    : null;
  if (employee?.status !== "ACTIVE") return textResponse("Akun Anda belum terhubung ke data karyawan aktif", 403);

  const data = await buildReimburseTemplate(await getReimbursementFormOptions(prisma, employee.division));
  return xlsxResponse(data, `Template Reimburse - ${toJakartaIsoDate()}.xlsx`);
}
