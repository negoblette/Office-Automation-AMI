import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SheetLabel } from "@/components/print/form-copy";
import { PrintToolbar } from "@/components/print/print-button";
import { TrialFormSheet, type TrialFormSheetData } from "@/components/print/trial-form-sheet";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { formatEnglishDate, formatTrialPeriod, groupLoanItems, loanPurposeText } from "@/lib/demo-loan";
import { getDemoLoanDetail } from "@/lib/services/demo-loan-queries";

export const metadata: Metadata = { title: "Product Trial Form" };

const PRINTABLE = new Set(["APPROVED", "ON_LOAN", "PICKUP", "RETURN_REVIEW", "FOLLOW_UP", "RETURNED"]);

/**
 * Product Trial Form siap cetak (Fase 16.3) — tata letak mengikuti form kertas AMI (`TrialFormSheet`, dipakai juga
 * pengembalian ke principal / distributor sejak 2026-12-08): kop logo + nomor, kotak Date / PIC / Prepared By / Trial
 * Periode, Lend To + up:, unit per part number (Qty & semua S/N), Remarks, tanda tangan Operational / PIC / Item Sender,
 * Received By, alamat kantor. Sekali cetak = 2 lembar A4 (2026-11-19): asli, lalu copy bertanda "COPY" di atas judul.
 * "PIC" (dulu Sales Person) = PIC dari AMI. Bisa dicetak setelah disetujui; semua user Inventaris boleh membuka.
 */
export default async function TrialFormPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireInventory("view");
  const { id } = await params;
  const loan = await getDemoLoanDetail(prisma, id);
  if (!loan) notFound();
  const backHref = `/inventory/peminjaman/${loan.id}`;

  if (!PRINTABLE.has(loan.status)) {
    return (
      <>
        <PrintToolbar backHref={backHref} />
        <p className="text-sm">Product Trial Form bisa dicetak setelah peminjaman disetujui.</p>
      </>
    );
  }

  const data: TrialFormSheetData = {
    number: loan.number,
    details: [
      ["Date", formatEnglishDate(loan.startDate)],
      ["PIC", loan.picName],
      ["Prepared By", loan.requesterName],
      ["Trial Periode", formatTrialPeriod(loan.startDate, loan.dueDate)],
    ],
    partyLabel: "Lend To",
    party: loan.borrowerName,
    contact: loan.contactName,
    groups: groupLoanItems(loan.items),
    remarks: [loanPurposeText(loan.purpose, loan.purposeDetail), loan.remarks].filter(Boolean).join("\n"),
    signers: [
      { label: "Operational", name: loan.operationalName },
      { label: "PIC", name: loan.picName },
      { label: "Item Sender", name: loan.itemSenderName },
    ],
    receivedByName: loan.receivedByName,
    receivedDate: loan.deliveredAt ? formatEnglishDate(loan.deliveredAt) : "",
  };

  return (
    <>
      <PrintToolbar backHref={backHref} />
      {!loan.itemSenderName && (
        <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 print:hidden">
          Item Sender belum dipilih — kolom namanya kosong di form. Pilih dulu di halaman peminjaman bila sudah tahu pengantarnya.
        </p>
      )}
      <SheetLabel>Lembar 1 dari 2 — asli</SheetLabel>
      <TrialFormSheet data={data} />
      <SheetLabel className="mt-10">Lembar 2 dari 2 — copy</SheetLabel>
      <TrialFormSheet data={data} copy />
    </>
  );
}
