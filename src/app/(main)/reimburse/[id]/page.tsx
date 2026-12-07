import type { Metadata } from "next";
import { Fragment } from "react";
import { notFound, redirect } from "next/navigation";
import { RowActions } from "@/app/(main)/approval/approval-tables";
import { CorrectionList } from "@/app/(main)/approval/correction-ui";
import { ApprovalStepper } from "@/components/shared/approval-stepper";
import { ExportLinks } from "@/components/shared/export-selector";
import { requestStatusBadge } from "@/components/shared/approval-status";
import { PageHeader } from "@/components/shared/page-header";
import { StatusBadge } from "@/components/shared/status-badge";
import { TableScroll } from "@/components/shared/table-scroll";
import { assertNightLockAllows, requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime, formatRupiah } from "@/lib/format";
import { PAYMENT_METHOD_LABEL } from "@/lib/labels";
import { getApprovalForEntity } from "@/lib/services/approval-queries";
import { getReimbursementDetail } from "@/lib/services/reimbursement-queries";
import { DraftActions } from "./draft-actions";
import { divisionLabels } from "@/lib/services/division";
import { isOvertimeReimbursement } from "@/lib/services/night-lock";

export const metadata: Metadata = { title: "Detail Reimburse" };

export default async function DetailReimbursePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser({ nightLock: "allow" });
  const { id } = await params;
  // Kunci jam malam: hanya reimburse overtime.
  await assertNightLockAllows(user, () => isOvertimeReimbursement(prisma, id));
  const r = await getReimbursementDetail(prisma, id);
  if (!r) notFound();

  const isOwner = r.employeeId === user.employeeId;
  // Approver (role APPROVER) boleh melihat pengajuan yang mencantumkan dirinya sebagai approver.
  const isAssignedApprover =
    !isOwner &&
    user.role === "APPROVER" &&
    (await prisma.approvalRequestStep.count({ where: { approverIds: { has: user.id }, request: { module: "REIMBURSE", entityId: r.id } } })) > 0;
  // Staf hanya boleh melihat miliknya; draft hanya terlihat oleh pemohon.
  if (!isOwner && ((user.role !== "ADMIN" && !isAssignedApprover) || r.status === "DRAFT")) redirect("/akses-ditolak");

  const badge = requestStatusBadge(r.status, r.currentLevel);
  const title = r.number ?? "Draft Reimburse";
  // Aksi approver langsung di halaman ini (2026-11-04): Setujui, Tolak, Koreksi, Batalkan — hanya yang berhak yang melihatnya.
  const approval = user.role !== "STAFF" ? await getApprovalForEntity(prisma, "REIMBURSE", r.id, user) : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={title}
        breadcrumbs={[{ label: "Pengajuan & Keuangan" }, { label: "Reimburse", href: "/reimburse" }, { label: title }]}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {r.employeeName} · {r.employeePosition} · {(await divisionLabels(prisma))[r.division] ?? r.division}
            <StatusBadge variant={badge.variant}>{badge.label}</StatusBadge>
          </span>
        }
        actions={
          <div className="flex flex-col items-end gap-2">
            {isOwner && (r.status === "DRAFT" || r.status === "REJECTED") ? (
              <DraftActions reimbursementId={r.id} rejected={r.status === "REJECTED"} incomplete={r.draftForm !== null} />
            ) : (
              approval && <RowActions row={approval} />
            )}
            {/* Ekspor pengajuan ini (2026-11-09): pemohon & Admin. */}
            {(r.status === "PENDING" || r.status === "APPROVED") && (isOwner || user.role === "ADMIN") && <ExportLinks ids={[r.id]} pdfPath="/cetak/reimburse" excelPath="/api/export/reimburse" />}
          </div>
        }
      />

      <section className="grid gap-4 rounded-2xl bg-card p-5 shadow-card sm:grid-cols-4">
        <Info label="Subtotal Pribadi" value={formatRupiah(r.totalPersonal)} />
        <Info label="Subtotal Perusahaan" value={formatRupiah(r.totalCorporate)} />
        <Info label="Total" value={<span className="text-lg font-bold">{formatRupiah(r.total)}</span>} />
        <Info
          label={r.approvedAt ? "Disetujui" : r.submittedAt ? "Diajukan" : "Dibuat"}
          value={formatDateTime(r.approvedAt ?? r.submittedAt ?? r.createdAt)}
        />
      </section>

      {r.status !== "DRAFT" && (
        <section className="rounded-2xl bg-card p-5 shadow-card">
          <h2 className="mb-4 text-base font-semibold">Riwayat Approval</h2>
          <ApprovalStepper steps={r.steps} requestStatus={r.status} />
          {r.corrections.length > 0 && (
            <div className="mt-4 rounded-xl bg-warning-soft p-3">
              <p className="mb-1 text-sm font-semibold">Koreksi oleh approver</p>
              <CorrectionList corrections={r.corrections} className="flex flex-col gap-1 text-sm text-muted-foreground" />
            </div>
          )}
        </section>
      )}

      {r.draftForm !== null && (
        <p role="status" className="rounded-2xl bg-warning-soft px-5 py-4 text-sm">
          <span className="font-semibold">Draft belum lengkap.</span> Isian Anda tersimpan. Tekan Lanjutkan Mengisi untuk meneruskannya; draft bisa diajukan setelah semua isian lengkap.
        </p>
      )}

      <TableScroll as="section" label="Rincian biaya reimburse" className="rounded-2xl bg-card shadow-card">
        <table className="w-full min-w-[960px] text-sm">
          <thead className="bg-muted/60 text-left text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            <tr>
              {["Tanggal", "Perusahaan", "Nama – Jabatan", "Aktivitas", "Lokasi", "Tipe", "Kwitansi", "Pembayaran", "Total"].map((h) => (
                <th key={h} className={h === "Total" ? "px-4 py-3 text-right" : "px-4 py-3"}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* Dikelompokkan per tanggal transaksi + subtotal harian (Fase 14). */}
            {groupByDate(r.items).map(([day, items]) => (
              <Fragment key={day}>
                {items.map((item) => (
                  <tr key={item.id} className="border-t border-border align-top">
                    <td className="px-4 py-3 whitespace-nowrap">{formatDate(`${item.date}T00:00:00Z`, "short")}</td>
                    <td className="px-4 py-3">
                      {item.customerName ?? "—"}
                      {item.projectName && <p className="text-xs text-muted-foreground">Project: {item.projectName}</p>}
                    </td>
                    <td className="px-4 py-3 whitespace-pre-line">{item.participants}</td>
                    <td className="px-4 py-3">{item.activity}</td>
                    <td className="px-4 py-3">{item.location}</td>
                    <td className="px-4 py-3">{item.typeName}</td>
                    <td className="px-4 py-3">
                      {item.hasReceipt ? "Ya" : "Tidak"}
                    </td>
                    <td className="px-4 py-3">{PAYMENT_METHOD_LABEL[item.paymentMethod]}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {/* Reimburse overtime (2026-10-30): nominal diisi approver saat menyetujui. */}
                      {item.overtimeId && item.amount === 0 ? <span className="text-xs text-muted-foreground">Diisi approver</span> : formatRupiah(item.amount)}
                    </td>
                  </tr>
                ))}
                <tr className="border-t border-border bg-muted/40 text-sm">
                  <td colSpan={8} className="px-4 py-2 text-right font-medium text-muted-foreground">
                    Subtotal {formatDate(`${day}T00:00:00Z`, "short")}
                  </td>
                  <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatRupiah(items.reduce((sum, i) => sum + i.amount, 0))}</td>
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </TableScroll>

      {r.note && (
        <section className="rounded-2xl bg-card p-5 shadow-card">
          <h2 className="mb-1 text-sm font-semibold">Catatan</h2>
          <p className="text-sm whitespace-pre-line text-muted-foreground">{r.note}</p>
        </section>
      )}
    </div>
  );
}

function groupByDate<T extends { date: string }>(items: T[]): [string, T[]][] {
  const groups = new Map<string, T[]>();
  for (const item of [...items].sort((a, b) => a.date.localeCompare(b.date))) groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  return [...groups.entries()];
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</p>
      <p className="mt-1 font-medium tabular-nums">{value}</p>
    </div>
  );
}
