import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { getOpportunity, opportunityFormOptions } from "@/lib/services/sales-opportunity";
import { opportunityDefaults } from "../../form-defaults";
import { OpportunityForm } from "../../opportunity-form";

export const metadata: Metadata = { title: "Ubah Opportunity" };

export default async function EditOpportunityPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireSalesPortal();
  const { id } = await params;
  const opportunity = await getOpportunity(prisma, user, id);
  if (!opportunity) notFound();
  const options = await opportunityFormOptions(prisma, user);
  // Contact / pemilik lama yang tidak ada di pilihan (mis. contact milik sales lain) tetap tampil supaya bisa disimpan tanpa diganti.
  if (opportunity.contact && !options.contacts.some((c) => c.value === opportunity.contact!.id)) {
    options.contacts.push({ value: opportunity.contact.id, label: opportunity.contact.fullName, customerId: opportunity.customerId });
  }
  if (options.owners && !options.owners.some((o) => o.value === opportunity.ownerId)) {
    options.owners.push({ value: opportunity.ownerId, label: opportunity.ownerName });
  }
  // Vendor item yang sudah dihapus dari master tetap tampil dengan namanya (bukan ID) dan boleh disimpan tanpa diganti.
  for (const item of opportunity.items) {
    if (item.vendor && !options.vendors.some((v) => v.value === item.vendor!.id)) {
      options.vendors.push({ value: item.vendor.id, label: `${item.vendor.name} (sudah dihapus dari master)` });
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Ubah ${opportunity.number}`}
        description={opportunity.title}
        breadcrumbs={[
          { label: "Portal Sales", href: "/sales" },
          { label: "Opportunity", href: "/sales/opportunity" },
          { label: opportunity.number, href: `/sales/opportunity/${opportunity.id}` },
          { label: "Ubah" },
        ]}
      />
      <OpportunityForm
        opportunityId={opportunity.id}
        options={options}
        draftKey={`opportunity:${opportunity.id}:${user.id}`}
        defaultValues={opportunityDefaults(opportunity)}
        stageLocked={opportunity.status !== "PENDING"}
        legacyTermsNote={
          opportunity.legacyTerms.length
            ? `Opportunity ini punya ${opportunity.legacyTerms.length} termin lama (per tahun/kuartal) yang tidak terhubung ke item. Saat disimpan, termin lama diganti termin per item di bawah — atur ulang cara bayar tiap item.`
            : undefined
        }
      />
    </div>
  );
}
