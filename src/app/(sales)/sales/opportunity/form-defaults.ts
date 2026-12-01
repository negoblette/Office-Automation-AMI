// Nilai awal form opportunity (dipakai halaman server & form client).
import type { z } from "zod";
import { quarterToPeriod } from "@/lib/sales";
import type { OpportunityDetail } from "@/lib/services/sales-opportunity";
import type { salesOpportunitySchema } from "@/lib/validators/sales";

type Input = z.input<typeof salesOpportunitySchema>;

export const emptyItem = () => ({ description: "", quantity: "1", unitPrice: null as unknown as number });

export function newOpportunityDefaults(options: { customerId?: string; contactId?: string; ownerId?: string }): Input {
  return {
    name: "",
    customerId: options.customerId ?? "",
    contactId: options.contactId ?? "",
    ownerId: options.ownerId ?? "",
    stage: "PROSPECT",
    expectedCloseDate: "",
    notes: "",
    items: [emptyItem()],
    terms: [],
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
    items: opportunity.items.map((item) => ({ description: item.description, quantity: String(item.quantity), unitPrice: item.unitPrice })),
    terms: opportunity.terms.map((term) => ({ year: String(term.year), period: quarterToPeriod(term.quarter), amount: term.amount, note: term.note ?? "" })),
  };
}
