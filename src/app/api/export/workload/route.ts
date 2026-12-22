import { getReadyUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { toJakartaIsoDate } from "@/lib/format";
import { enqueueSecurityAlert } from "@/lib/mail/security-emails";
import { requestMeta } from "@/lib/request-meta";
import { recordDataAccess } from "@/lib/services/security-monitor";
import { buildWorkloadWorkbook, getWorkloadExport, type WorkloadExportQuery } from "@/lib/services/workload-export";
import { periodLabel } from "@/lib/workload";
import { textResponse, xlsxResponse } from "@/lib/xlsx-response";

const QUERY_KEYS = ["periode", "tanggal", "dari", "sampai", "rincian", "engineer", "kategori", "kalender"] as const;

/**
 * Ekspor Workload Engineer ke Excel (Tahap C, 2026-12-22): `?periode=minggu|bulan|kuartal|tahun|rentang&tanggal=` (atau
 * `&dari=&sampai=`, ≤ 1 tahun) `&rincian=hari|minggu|bulan` + filter halaman (`engineer`, `kategori`, `kalender`). Hanya Kepala
 * Divisi Engineer & Admin; isinya angka saja (tanpa judul agenda).
 */
export async function GET(request: Request) {
  const user = await getReadyUser();
  if (!user) return textResponse("Silakan login terlebih dahulu", 401);

  const params = new URL(request.url).searchParams;
  const query: WorkloadExportQuery = Object.fromEntries(QUERY_KEYS.flatMap((key) => (params.get(key) ? [[key, params.get(key)!]] : [])));
  const data = await getWorkloadExport(prisma, user, query);
  if (!data) return textResponse("Hanya Kepala Divisi Engineer dan Admin yang bisa mengekspor Workload", 403);

  const label = periodLabel(data.period);
  const alert = await recordDataAccess(
    prisma,
    {
      actorId: user.id,
      actorName: user.name,
      action: "EXPORT",
      entity: "Workload",
      entityId: label,
      after: {
        format: "xlsx",
        periode: `${data.period.from} s.d. ${data.period.to}`,
        rincian: data.unit,
        engineer: data.filters.engineers.length ? data.filters.engineers : "Semua",
        kategori: data.filters.categories.length ? data.filters.categories : "Semua",
        kalender: data.filters.calendars.length ? data.filters.calendars : "Semua",
      },
    },
    requestMeta(request.headers),
  );
  await enqueueSecurityAlert(prisma, alert);

  return xlsxResponse(await buildWorkloadWorkbook(data, user.name), `Workload Engineer ${label} - ${toJakartaIsoDate()}.xlsx`);
}
