import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { getOpportunity, opportunityFormOptions } from "@/lib/services/sales-opportunity";
import { duplicateOpportunityDefaults, newOpportunityDefaults } from "../form-defaults";
import { OpportunityForm } from "../opportunity-form";

export const metadata: Metadata = { title: "Tambah Opportunity" };

/**
 * `?contact=<id>` (dari halaman contact) mengisi customer & contact otomatis. `?dari=<id>` (tombol Duplikat, 2026-12-04)
 * menyalin opportunity yang terlihat oleh user — pemiliknya user ini bila ia sales.
 */
export default async function NewOpportunityPage({ searchParams }: { searchParams: Promise<{ contact?: string; dari?: string }> }) {
  const user = await requireSalesPortal();
  const { contact: contactParam, dari } = await searchParams;
  const [options, source] = await Promise.all([opportunityFormOptions(prisma, user), dari ? getOpportunity(prisma, user, dari) : null]);
  const contact = options.contacts.find((c) => c.value === contactParam);
  const defaultOwnerId = options.owners?.some((o) => o.value === user.id) ? user.id : undefined;
  const defaults = source
    ? { ...duplicateOpportunityDefaults(source, options.contacts.map((c) => c.value)), ownerId: defaultOwnerId ?? source.ownerId }
    : newOpportunityDefaults({ customerId: contact?.customerId, contactId: contact?.value, ownerId: defaultOwnerId });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={source ? "Duplikat Opportunity" : "Tambah Opportunity"}
        description={source ? `Salinan dari ${source.number} · ${source.title}. Ubah seperlunya lalu simpan sebagai opportunity baru.` : "Nilai opportunity dihitung otomatis dari item (qty × harga satuan)."}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Opportunity", href: "/sales/opportunity" }, { label: source ? "Duplikat" : "Tambah" }]}
      />
      <OpportunityForm
        opportunityId={null}
        options={options}
        draftKey={source ? `opportunity:copy:${source.id}:${user.id}` : `opportunity:new:${user.id}`}
        defaultValues={defaults}
      />
    </div>
  );
}
