// Nilai awal form opportunity (dipakai halaman server & form client).
import type { z } from "zod";
import type { OpportunityDetail } from "@/lib/services/sales-opportunity";
import type { salesOpportunitySchema } from "@/lib/validators/sales";

type Input = z.input<typeof salesOpportunitySchema>;
type ItemInput = Input["items"][number];

/** Termin kosong; COGS kosong = dibagi otomatis sebanding nominal (2026-12-04). */
export const emptyInstallment = () => ({ dueDate: "", amount: null as unknown as number, cogs: null as number | null, note: "" });

/** Item baru: cara bayar belum diatur (2026-12-04: pembayaran tidak wajib). */
export const emptyItem = (): ItemInput => ({
  description: "",
  brand: "",
  sku: "",
  category: "HARDWARE",
  licenseTerm: "",
  serviceProvider: "",
  hardwareType: "",
  vendorId: "",
  quantity: "1",
  unitPrice: null as unknown as number,
  unitCost: null,
  paymentMode: "",
  fullDueDate: "",
  installments: [],
});

/** Opportunity baru: item opsional (2026-12-02), jadi mulai tanpa item. */
export function newOpportunityDefaults(options: { customerId?: string; contactId?: string; ownerId?: string }): Input {
  return {
    name: "",
    customerId: options.customerId ?? "",
    contactId: options.contactId ?? "",
    ownerId: options.ownerId ?? "",
    stage: "PROSPECT",
    // Wajib dipilih (2026-12-04); kosong sampai user memilih.
    salesProcess: "" as Input["salesProcess"],
    expectedCloseDate: "",
    salesOrderNo: "",
    notes: "",
    items: [],
  };
}

export function opportunityDefaults(opportunity: OpportunityDetail): Input {
  return {
    name: opportunity.name,
    customerId: opportunity.customerId,
    contactId: opportunity.contactId ?? "",
    ownerId: opportunity.ownerId,
    stage: opportunity.stage,
    // Data lama tanpa sales process → wajib dipilih saat disimpan.
    salesProcess: opportunity.salesProcess ?? ("" as Input["salesProcess"]),
    expectedCloseDate: opportunity.expectedCloseDate,
    salesOrderNo: opportunity.salesOrderNo ?? "",
    notes: opportunity.notes ?? "",
    items: opportunity.items.map((item) => ({
      description: item.description,
      brand: item.brand ?? "",
      sku: item.sku ?? "",
      category: item.category,
      licenseTerm: item.licenseTerm ?? "",
      serviceProvider: item.serviceProvider ?? "",
      hardwareType: item.hardwareType ?? "",
      // Services Internal: vendornya dikunci ke AMI oleh server.
      vendorId: item.serviceProvider === "LOCAL_AMI" ? "" : (item.vendor?.id ?? ""),
      quantity: String(item.quantity),
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
      paymentMode: item.paymentMode ?? "",
      fullDueDate: item.paymentMode === "FULL" ? (item.terms[0]?.dueDate ?? "") : "",
      installments:
        item.paymentMode === "INSTALLMENT" ? item.terms.map((term) => ({ dueDate: term.dueDate ?? "", amount: term.amount, cogs: term.cogsAmount, note: term.note ?? "" })) : [],
    })),
  };
}

/**
 * Duplikat opportunity (2026-12-04): semua isian & item (beserta cara bayarnya) disalin jadi opportunity baru — stage kembali
 * Prospek, status Pending, tanpa nomor SO; nama diberi akhiran "(salinan)". Contact yang tidak terlihat oleh user dikosongkan.
 */
export function duplicateOpportunityDefaults(opportunity: OpportunityDetail, visibleContactIds: string[]): Input {
  const base = opportunityDefaults(opportunity);
  return {
    ...base,
    name: `${opportunity.name} (salinan)`.slice(0, 150),
    contactId: opportunity.contactId && visibleContactIds.includes(opportunity.contactId) ? opportunity.contactId : "",
    stage: "PROSPECT",
    salesOrderNo: "",
    // Vendor yang sudah dihapus dari master tidak bisa dipakai opportunity baru → dikosongkan.
    items: base.items.map((item, index) => (opportunity.items[index]?.vendor?.deletedAt ? { ...item, vendorId: "" } : item)),
  };
}
