import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SheetLabel } from "@/components/print/form-copy";
import { HafSheet, type HafSheetData } from "@/components/print/haf-sheet";
import { PrintToolbar } from "@/components/print/print-button";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { formatEnglishDate, groupLoanItems, loanPurposeText } from "@/lib/demo-loan";
import { getDemoLoanDetail } from "@/lib/services/demo-loan-queries";

export const metadata: Metadata = { title: "Hardware Admission Form" };

/**
 * Hardware Admission Form pengambilan peminjaman (Tahap 16.5; revisi 2026-11-19) — terbit saat Operational menjadwalkan
 * pengambilan dan DIBAWA KURIR AMI ke peminjam, jadi isinya data sebelum barang dicek: From = peminjam + up:, Date =
 * tanggal pengambilan, PIC, Prepared By = Operational yang menerbitkan, unit per part number (Qty & S/N), Remarks
 * (rujukan PTF & kegunaan), Returned By (peminjam, ditandatangani di tempat) / Received By (kurir). Hasil Pengecekan
 * Unit tercatat di sistem, tidak di form ini. Sekali cetak = 2 lembar A4 (asli + copy). Semua user Inventaris boleh membuka.
 *
 * Pengambilan susulan (2026-12-08): `?pengambilan=<id>` = HAF nomor sama tetapi hanya unit pengambilan itu (tanggal,
 * kurir, Prepared By miliknya). Tanpa parameter = pengambilan pertama, tanpa unit yang diambil susulan ("kuantitas
 * disesuaikan").
 */
export default async function HardwareAdmissionPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pengambilan?: string }>;
}) {
  await requireInventory("view");
  const [{ id }, { pengambilan }] = await Promise.all([params, searchParams]);
  const loan = await getDemoLoanDetail(prisma, id);
  if (!loan) notFound();
  const backHref = `/inventory/peminjaman/${loan.id}`;

  if (!["PICKUP", "RETURN_REVIEW", "FOLLOW_UP", "RETURNED"].includes(loan.status) || !loan.hafNumber) {
    return (
      <>
        <PrintToolbar backHref={backHref} />
        <p className="text-sm">Hardware Admission Form terbit setelah Operational menjadwalkan pengambilan barang.</p>
      </>
    );
  }

  const laterPickup = pengambilan ? loan.pickups.find((pickup) => pickup.id === pengambilan) : undefined;
  if (pengambilan && !laterPickup) notFound();
  const items = loan.items.filter((item) => (laterPickup ? item.laterPickupId === laterPickup.id : !item.laterPickupId));

  // Tanggal pengambilan; peminjaman lama (sebelum 2026-11-19) belum punya → tanggal kembali.
  const dateIso = laterPickup ? laterPickup.pickupDate : (loan.pickupDate ?? loan.returnedAt);
  const data: HafSheetData = {
    number: loan.hafNumber,
    from: loan.borrowerName,
    contact: loan.contactName,
    date: dateIso ? formatEnglishDate(dateIso) : "",
    pic: loan.picName,
    preparedBy: laterPickup ? laterPickup.preparedByName : (loan.hafPreparerName ?? loan.returnReceiverName ?? ""),
    groups: groupLoanItems(items),
    remarks: [
      `Ref. Product Trial Form\nNo. ${loan.number}`,
      loanPurposeText(loan.purpose, loan.purposeDetail),
      // Pengambilan susulan: jelaskan bahwa unit lain sudah diambil lebih dulu.
      ...(laterPickup ? [`Remaining units — ${items.length} of ${loan.items.length}`] : []),
    ].join("\n\n"),
    returnedBy: laterPickup ? null : loan.returnedByName,
    receivedBy: laterPickup ? laterPickup.courierName : (loan.courierName ?? loan.returnReceiverName),
  };

  return (
    <>
      <PrintToolbar backHref={backHref} />
      <SheetLabel>Lembar 1 dari 2 — asli</SheetLabel>
      <HafSheet data={data} />
      <SheetLabel className="mt-10">Lembar 2 dari 2 — copy</SheetLabel>
      <HafSheet data={data} copy />
    </>
  );
}
