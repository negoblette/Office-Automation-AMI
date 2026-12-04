import type { Metadata } from "next";
import { Fragment } from "react";
import { PrintLetterhead } from "@/components/print/letterhead";
import { PrintToolbar } from "@/components/print/print-button";
import { requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { parseExportIds } from "@/lib/export-ids";
import { formatDate, formatRupiah } from "@/lib/format";
import { divisionLabels } from "@/lib/services/division";
import { getHealthPrintData, HEALTH_MONTH, healthExportGroups, healthMonthlyGroups, type HealthPrintRow } from "@/lib/services/health-queries";

export const metadata: Metadata = { title: "Rekap Klaim Kesehatan" };

const STATUS_LABEL = { PENDING: "Menunggu", APPROVED: "Disetujui", REJECTED: "Ditolak", DRAFT: "Draft" } as const;

const monthLabel = (month: string) =>
  new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
const EMPLOYEE_ID = /^[\w-]{1,64}$/;
const shortDate = (iso: string) => formatDate(`${iso}T00:00:00Z`, "short");
const payoutLabel = (payout: HealthPrintRow["payout"]) =>
  payout ? `${new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${payout.month}-01T00:00:00Z`))}${payout.paid ? " · dibayar" : ""}` : "—";

/** Baris klaim urut tanggal, dikelompokkan per tanggal (sama dengan detail klaim di aplikasi). Klaim lama tanpa baris → satu baris. */
function groupByDate(row: HealthPrintRow): [string, HealthPrintRow["items"]][] {
  const items = row.items.length ? row.items : [{ id: row.id, date: row.claimDate, category: row.category, note: row.note, amount: row.amount }];
  const groups = new Map<string, HealthPrintRow["items"]>();
  for (const item of [...items].sort((a, b) => a.date.localeCompare(b.date))) groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  return [...groups.entries()];
}

/** Satu klaim: kepala (nomor, status, pembayaran, catatan), baris per tanggal + subtotal, total diajukan & disetujui. */
function ClaimRows({ row }: { row: HealthPrintRow }) {
  return (
    <tbody>
      <tr className="border-b border-black bg-black/[0.06] break-inside-avoid break-after-avoid">
        <td colSpan={4} className="px-1.5 py-1.5">
          <span className="font-semibold">{row.number}</span> · {STATUS_LABEL[row.status]} · Pembayaran: {payoutLabel(row.payout)}
          {row.claimNote && <span className="block text-[11px]">Catatan: {row.claimNote}</span>}
        </td>
      </tr>
      {groupByDate(row).map(([day, items]) => (
        <Fragment key={day}>
          {items.map((item) => (
            <tr key={item.id} className="border-b border-black/20 align-top break-inside-avoid">
              <td className="py-1.5 pr-2 pl-1.5 whitespace-nowrap">{shortDate(item.date)}</td>
              <td className="py-1.5 pr-2">{item.category}</td>
              <td className="py-1.5 pr-2 whitespace-pre-line">{item.note || "—"}</td>
              <td className="py-1.5 pr-1.5 text-right whitespace-nowrap tabular-nums">{formatRupiah(item.amount)}</td>
            </tr>
          ))}
          <tr className="border-b border-black/20 break-inside-avoid">
            <td colSpan={3} className="py-1 pr-2 text-right">
              Subtotal {shortDate(day)}
            </td>
            <td className="py-1 pr-1.5 text-right font-semibold whitespace-nowrap tabular-nums">{formatRupiah(items.reduce((sum, item) => sum + item.amount, 0))}</td>
          </tr>
        </Fragment>
      ))}
      <tr className="break-inside-avoid">
        <td colSpan={3} className="pt-1.5 pr-2 text-right font-semibold">
          Total diajukan
        </td>
        <td className="pt-1.5 pr-1.5 text-right font-bold whitespace-nowrap tabular-nums">{formatRupiah(row.amount)}</td>
      </tr>
      <tr className="break-inside-avoid">
        <td colSpan={3} className="pr-2 pb-4 text-right font-semibold">
          Disetujui
        </td>
        <td className="pr-1.5 pb-4 text-right font-bold whitespace-nowrap tabular-nums">{row.approvedAmount === null ? "—" : formatRupiah(row.approvedAmount)}</td>
      </tr>
    </tbody>
  );
}

/**
 * Ekspor PDF klaim kesehatan, dua cara:
 *  - `?ids=` (2026-11-09): klaim yang dipilih di panel "Pilih & Ekspor" / tombol per klaim;
 *  - `?bulan=YYYY-MM[&karyawan=<id>]` (2026-11-19): rekap bulanan — semua klaim menunggu / disetujui yang tanggal klaimnya di
 *    bulan itu, satu karyawan atau semua karyawan (Admin; ada ringkasan per karyawan di halaman pertama).
 * Satu bagian per karyawan: klaim yang dimaksud (tanpa ringkasan plafon sejak 2026-11-23; total disetujui hanya di rekap
 * bulanan); dialog cetak langsung terbuka untuk disimpan sebagai PDF. Selain Admin hanya miliknya sendiri (dicek di query,
 * parameter karyawan diabaikan).
 */
export default async function CetakKesehatanPage({ searchParams }: { searchParams: Promise<{ ids?: string; bulan?: string; karyawan?: string }> }) {
  const user = await requireUser();
  const { ids, bulan, karyawan } = await searchParams;
  const month = typeof bulan === "string" && HEALTH_MONTH.test(bulan) ? bulan : null;
  const employeeId = typeof karyawan === "string" && EMPLOYEE_ID.test(karyawan) ? karyawan : null;
  const groups = month ? await healthMonthlyGroups(prisma, user, { month, employeeId }) : await healthExportGroups(prisma, user, parseExportIds(ids));

  if (groups.length === 0) {
    return (
      <>
        <PrintToolbar backHref="/kesehatan" />
        <p className="text-sm">
          {month
            ? `Tidak ada klaim menunggu / disetujui dengan tanggal klaim di ${monthLabel(month)}.`
            : "Tidak ada klaim untuk diekspor. Pilih klaim dari halaman Kesehatan (tombol “Pilih & Ekspor”)."}
        </p>
      </>
    );
  }

  const [divisions, sections] = await Promise.all([
    divisionLabels(prisma),
    Promise.all(groups.map(async (group) => ({ group, data: (await getHealthPrintData(prisma, group.employeeId, group.year))! }))),
  ]);
  // Ringkasan bulanan semua karyawan (halaman pertama): jumlah klaim, diajukan, disetujui per karyawan.
  const recap = sections.map(({ group, data }) => {
    const rows = data.rows.filter((r) => group.claimIds.has(r.id));
    return {
      employeeId: group.employeeId,
      name: data.employee.fullName,
      count: rows.length,
      requested: rows.reduce((n, r) => n + r.amount, 0),
      approved: rows.filter((r) => r.status === "APPROVED").reduce((n, r) => n + (r.approvedAmount ?? r.amount), 0),
    };
  });

  return (
    <>
      <PrintToolbar backHref="/kesehatan" autoPrint />
      {month && sections.length > 1 && (
        <section className="mb-10 break-after-page">
          <PrintLetterhead title={`Rekap Klaim Kesehatan — ${monthLabel(month)}`}>
            <p className="mt-1 text-sm">Semua karyawan · klaim menunggu / disetujui berdasarkan tanggal klaim · rincian per karyawan di halaman berikutnya</p>
          </PrintLetterhead>
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-black text-left">
                {/* Tanpa kolom Menunggu (permintaan user 2026-11-23: info menunggu approval tidak ditampilkan). */}
                {["Karyawan", "Jumlah klaim", "Diajukan", "Disetujui"].map((h) => (
                  <th key={h} className={`py-1.5 pr-2 font-semibold ${h === "Karyawan" ? "" : "text-right"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {recap.map((r) => (
                <tr key={r.employeeId} className="border-b border-black/20">
                  <td className="py-1.5 pr-2">{r.name}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{r.count}</td>
                  <td className="py-1.5 pr-2 text-right whitespace-nowrap tabular-nums">{formatRupiah(r.requested)}</td>
                  <td className="py-1.5 text-right whitespace-nowrap tabular-nums">{formatRupiah(r.approved)}</td>
                </tr>
              ))}
            </tbody>
            {/* Bukan <tfoot>: tfoot diulang Chrome di bawah setiap lembar — total cukup sekali di akhir (2026-11-20). */}
            <tbody className="text-sm break-inside-avoid">
              <tr>
                <td className="pt-3 pr-2 font-bold">Total ({recap.length} karyawan)</td>
                <td className="pt-3 pr-2 text-right font-bold tabular-nums">{recap.reduce((n, r) => n + r.count, 0)}</td>
                <td className="pt-3 pr-2 text-right font-bold whitespace-nowrap tabular-nums">{formatRupiah(recap.reduce((n, r) => n + r.requested, 0))}</td>
                <td className="pt-3 text-right font-bold whitespace-nowrap tabular-nums">{formatRupiah(recap.reduce((n, r) => n + r.approved, 0))}</td>
              </tr>
            </tbody>
          </table>
        </section>
      )}
      {sections.map(({ group, data }, index) => {
        const { employee } = data;
        const rows = data.rows.filter((r) => group.claimIds.has(r.id));
        const approvedSelected = rows.filter((r) => r.status === "APPROVED").reduce((n, r) => n + (r.approvedAmount ?? r.amount), 0);
        return (
          <section key={`${group.employeeId}-${group.year}`} className={index > 0 ? "mt-10 break-before-page" : undefined}>
            <PrintLetterhead title={`Rekap Klaim Kesehatan — ${month ? monthLabel(month) : group.year}`}>
              <p className="mt-1 text-sm">
                {employee.fullName}
                {employee.employeeNo && ` (${employee.employeeNo})`} · {employee.position} · {divisions[employee.division] ?? employee.division}
              </p>
            </PrintLetterhead>

            {/* Tanpa kartu plafon / terpakai / menunggu approval / sisa plafon (permintaan user 2026-11-23).
                Rincian per baris klaim (2026-12-04, permintaan user): seperti detail klaim di aplikasi, bukan satu baris per klaim. */}
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-black text-left">
                  {["Tanggal", "Kategori", "Keterangan", "Nominal"].map((h) => (
                    <th key={h} className={`py-1.5 font-semibold ${h === "Nominal" ? "pr-1.5 text-right" : h === "Tanggal" ? "pr-2 pl-1.5" : "pr-2"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              {rows.map((r) => (
                <ClaimRows key={r.id} row={r} />
              ))}
              {/* Total disetujui hanya di rekap bulanan (permintaan user 2026-11-23); ekspor klaim pilihan tanpa total.
                  Bukan <tfoot>: tfoot diulang Chrome di bawah setiap lembar — total cukup sekali di akhir (2026-11-20). */}
              {month && (
                <tbody className="text-sm break-inside-avoid">
                  <tr className="border-t border-black">
                    <td colSpan={3} className="pt-3 pr-2 text-right font-bold">
                      Total disetujui (klaim {monthLabel(month)})
                    </td>
                    <td className="pt-3 pr-1.5 text-right font-bold whitespace-nowrap tabular-nums">{formatRupiah(approvedSelected)}</td>
                  </tr>
                </tbody>
              )}
            </table>

            <footer className="mt-12 grid grid-cols-3 gap-8 text-center text-xs break-inside-avoid">
              {["Diajukan", "Diperiksa", "Disetujui"].map((label, i) => (
                <div key={label}>
                  <p>{label}</p>
                  <div className="mt-14 border-t border-black pt-1">{i === 0 ? employee.fullName : " "}</div>
                </div>
              ))}
            </footer>
          </section>
        );
      })}
    </>
  );
}
