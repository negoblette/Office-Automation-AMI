"use client";

import { Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { TextareaField } from "@/components/form/fields";
import { FormDialog } from "@/components/form/form-dialog";
import { Button } from "@/components/ui/button";
import { inventoryDeleteSchema } from "@/lib/validators/demo-loan";
import { deleteGoodsReceiptAction } from "../actions";

/**
 * Admin: hapus penerimaan barang beserta unitnya (2026-12-08, mis. data uji coba di produksi). Alasan wajib; setelah
 * terhapus kembali ke daftar penerimaan. Unit yang masih punya riwayat peminjaman / serah terima membuatnya ditolak server.
 */
export function DeleteReceiptDialog({ receiptId, hafNumber, ownerName, unitsInAmi, returnCount }: {
  receiptId: string;
  hafNumber: string;
  ownerName: string;
  /** Unit yang masih tercatat di Daftar Unit (ikut dihapus). */
  unitsInAmi: number;
  /** Jumlah pengembalian ke principal / distributor (ikut tersembunyi, nomor PTF-nya dibebaskan). */
  returnCount: number;
}) {
  const router = useRouter();
  const parts = [
    unitsInAmi ? `${unitsInAmi} unit yang masih tercatat di Daftar Unit ikut dihapus` : null,
    returnCount ? `${returnCount} catatan pengembalian ke ${ownerName} ikut tersembunyi` : null,
  ].filter(Boolean);
  return (
    <FormDialog
      trigger={
        <Button size="lg" variant="ghost" className="text-red-ink hover:text-red-ink">
          <Trash2 aria-hidden /> Hapus
        </Button>
      }
      title="Hapus penerimaan barang ini?"
      description={`Penerimaan ${hafNumber} dari ${ownerName} hilang dari daftar${parts.length ? `; ${parts.join(", dan ")}` : ""}. Nomor HAF ${hafNumber}${returnCount ? " dan nomor PTF pengembaliannya" : ""} bebas dipakai lagi, serial number unitnya bisa dicatat lagi. Unit yang masih punya riwayat peminjaman membuat penerimaan ini belum bisa dihapus — hapus dulu peminjamannya. Data tetap tersimpan di sistem dan tercatat di audit log, jadi IT masih bisa memulihkannya.`}
      schema={inventoryDeleteSchema}
      defaults={{ reason: "" }}
      submitLabel="Hapus penerimaan"
      successMessage={`Penerimaan ${hafNumber} dihapus`}
      onSuccess={() => router.replace("/inventory/penerimaan")}
      action={(values) => deleteGoodsReceiptAction(receiptId, values)}
    >
      <TextareaField name="reason" label="Alasan menghapus" required rows={3} maxLength={300} placeholder="mis. Data dummy uji coba sebelum aplikasi dipakai" />
    </FormDialog>
  );
}
