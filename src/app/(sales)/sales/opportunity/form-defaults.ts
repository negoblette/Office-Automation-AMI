// Nilai awal form opportunity (dipakai halaman server & form client).
import type { z } from "zod";
import type { OpportunityDetail } from "@/lib/services/sales-opportunity";
import type { salesOpportunitySchema } from "@/lib/validators/sales";

type Input = z.input<typeof salesOpportunitySchema>;
type ItemInput = Input["items"][number];

export const emptyInstallment = () => ({ dueDate: "", amount: null as unknown as number, note: "" });

export const emptyItem = (): ItemInput => ({
  description: "",
  category: "HARDWARE",
  licenseTerm: "",
  serviceProvider: "",
  hardwareType: "",
  vendor: "",
  quantity: "1",
  unitPrice: null as unknown as number,
  unitCost: null,
  paymentMode: "FULL",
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
    expectedCloseDate: "",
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
    expectedCloseDate: opportunity.expectedCloseDate,
    notes: opportunity.notes ?? "",
    items: opportunity.items.map((item) => ({
      description: item.description,
      category: item.category,
      licenseTerm: item.licenseTerm ?? "",
      serviceProvider: item.serviceProvider ?? "",
      hardwareType: item.hardwareType ?? "",
      vendor: item.vendor ?? "",
      quantity: String(item.quantity),
      unitPrice: item.unitPrice,
      unitCost: item.unitCost,
      paymentMode: item.paymentMode,
      fullDueDate: item.paymentMode === "FULL" ? (item.terms[0]?.dueDate ?? "") : "",
      installments: item.paymentMode === "INSTALLMENT" ? item.terms.map((term) => ({ dueDate: term.dueDate, amount: term.amount, note: term.note ?? "" })) : [],
    })),
  };
}
