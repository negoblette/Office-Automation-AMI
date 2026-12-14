import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SheetLabel } from "@/components/print/form-copy";
import { HafSheet, type HafSheetData } from "@/components/print/haf-sheet";
import { PrintToolbar } from "@/components/print/print-button";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { formatEnglishDate, type LoanItemGroup, RETURN_CONDITION_LABEL } from "@/lib/demo-loan";
import { getOrderReceipt } from "@/lib/services/order-goods-queries";

export const metadata: Metadata = { title: "Hardware Admission Form" };

/** Hardware Admission Form barang pesanan customer (2026-12-11), lembar yang sama dengan HAF lain. Asli + copy. */
export default async function OrderHafPrintPage({ params }: { params: Promise<{ id: string }> }) {
  await requireInventory("manage");
  const { id } = await params;
  const receipt = await getOrderReceipt(prisma, id);
  if (!receipt) notFound();

  // Barang dengan nama yang sama digabung satu baris.
  const groups = new Map<string, LoanItemGroup>();
  for (const item of receipt.items) {
    const group = groups.get(item.deviceName) ?? { deviceName: item.deviceName, quantity: 0, serials: [] };
    groups.set(item.deviceName, { ...group, quantity: group.quantity + item.quantity, serials: [...group.serials, ...item.serials] });
  }
  const problems = receipt.items.filter((item) => item.condition !== "GOOD").map((item) => `${item.deviceName}: ${RETURN_CONDITION_LABEL[item.condition]}${item.note ? `, ${item.note}` : ""}`);
  const data: HafSheetData = {
    number: receipt.hafNumber,
    from: receipt.ownerName,
    contact: receipt.contactName,
    date: formatEnglishDate(receipt.receivedDate),
    pic: receipt.picName,
    preparedBy: receipt.preparedByName,
    groups: [...groups.values()],
    remarks: [`Barang pesanan untuk\n${receipt.customerName}`, problems.join("\n"), receipt.note].filter(Boolean).join("\n\n"),
    returnedBy: receipt.senderName,
    receivedBy: receipt.receiverName,
  };

  return (
    <>
      <PrintToolbar backHref="/inventory/pesanan?tab=riwayat" />
      <SheetLabel>Lembar 1 dari 2 — asli</SheetLabel>
      <HafSheet data={data} />
      <SheetLabel className="mt-10">Lembar 2 dari 2 — copy</SheetLabel>
      <HafSheet data={data} copy />
    </>
  );
}
