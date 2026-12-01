import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { opportunityFormOptions } from "@/lib/services/sales-opportunity";
import { newOpportunityDefaults } from "../form-defaults";
import { OpportunityForm } from "../opportunity-form";

export const metadata: Metadata = { title: "Tambah Opportunity" };

/** `?contact=<id>` (dari halaman contact) mengisi customer & contact otomatis. */
export default async function NewOpportunityPage({ searchParams }: { searchParams: Promise<{ contact?: string }> }) {
  const user = await requireSalesPortal();
  const { contact: contactParam } = await searchParams;
  const options = await opportunityFormOptions(prisma, user);
  const contact = options.contacts.find((c) => c.value === contactParam);
  const defaultOwnerId = options.owners?.some((o) => o.value === user.id) ? user.id : undefined;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Tambah Opportunity"
        description="Nilai opportunity dihitung otomatis dari item (qty × harga satuan)."
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Opportunity", href: "/sales/opportunity" }, { label: "Tambah" }]}
      />
      <OpportunityForm
        opportunityId={null}
        options={options}
        draftKey={`opportunity:new:${user.id}`}
        defaultValues={newOpportunityDefaults({ customerId: contact?.customerId, contactId: contact?.value, ownerId: defaultOwnerId })}
      />
    </div>
  );
}
