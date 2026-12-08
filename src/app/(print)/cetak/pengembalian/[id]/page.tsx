import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SheetLabel } from "@/components/print/form-copy";
import { HafSheet } from "@/components/print/haf-sheet";
import { PrintToolbar } from "@/components/print/print-button";
import { TrialFormSheet } from "@/components/print/trial-form-sheet";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { formatEnglishDate, goodsReturnFormKind, groupLoanItems } from "@/lib/demo-loan";
import { ASSET_OWNERSHIP_LABEL } from "@/lib/inventory";
import { getGoodsReturn } from "@/lib/services/goods-receipt-queries";

export const metadata: Metadata = { title: "Product Trial Form — Pengembalian" };

/**
 * Form pengembalian barang ke principal / distributor. Sejak 2026-12-08 Product Trial Form (barang KELUAR dari AMI; HAF
 * hanya untuk barang masuk): Return To = principal / distributor + up: kontak, Date = tanggal dikembalikan, PIC
 * penerimaan, Prepared By = Operational yang mencatat, unit per part number, Remarks (rujukan HAF penerimaan + catatan),
 * tanda tangan Operational / PIC / Item Sender (karyawan AMI yang menyerahkan), Received By = penerima di principal.
 * Pengembalian lama yang bernomor HAF (2026-11-20 s.d. 2026-12-07) tetap dicetak sebagai HAF supaya sama dengan kertas
 * yang sudah ditandatangani. Asli + copy. Semua user Inventaris boleh membuka.
 */
export default async function GoodsReturnPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireInventory("view");
  const { id } = await params;
  const goodsReturn = await getGoodsReturn(prisma, id);
  if (!goodsReturn) notFound();

  const { receipt } = goodsReturn;
  const date = formatEnglishDate(goodsReturn.returnedDate);
  const groups = groupLoanItems(goodsReturn.units);
  const remarks = [
    `Pengembalian barang ke ${ASSET_OWNERSHIP_LABEL[receipt.ownership]}\n${receipt.ownerName}`,
    `Diterima AMI dengan HAF\n${receipt.hafNumber}`,
    goodsReturn.note,
  ]
    .filter(Boolean)
    .join("\n\n");

  const sheet = (copy: boolean) =>
    goodsReturnFormKind(goodsReturn.number) === "HAF" ? (
      <HafSheet
        copy={copy}
        data={{
          number: goodsReturn.number,
          partyLabel: "To",
          from: receipt.ownerName,
          contact: goodsReturn.contactName,
          date,
          pic: receipt.picName,
          preparedBy: goodsReturn.preparedByName,
          groups,
          remarks,
          returnedBy: goodsReturn.returnedByName,
          receivedBy: goodsReturn.receivedByName,
        }}
      />
    ) : (
      <TrialFormSheet
        copy={copy}
        data={{
          number: goodsReturn.number,
          details: [
            ["Date", date],
            ["PIC", receipt.picName],
            ["Prepared By", goodsReturn.preparedByName],
          ],
          partyLabel: "Return To",
          party: receipt.ownerName,
          contact: goodsReturn.contactName,
          groups,
          remarks,
          signers: [
            { label: "Operational", name: goodsReturn.preparedByName },
            { label: "PIC", name: receipt.picName },
            { label: "Item Sender", name: goodsReturn.returnedByName },
          ],
          receivedByName: goodsReturn.receivedByName,
          receivedDate: date,
        }}
      />
    );

  return (
    <>
      <PrintToolbar backHref={`/inventory/penerimaan/${receipt.id}`} />
      <SheetLabel>Lembar 1 dari 2 — asli</SheetLabel>
      {sheet(false)}
      <SheetLabel className="mt-10">Lembar 2 dari 2 — copy</SheetLabel>
      {sheet(true)}
    </>
  );
}
