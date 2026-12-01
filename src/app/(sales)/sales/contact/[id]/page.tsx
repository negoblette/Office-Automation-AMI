import { Building2, Handshake, Mail, Phone, Plus, UserRound } from "lucide-react";
import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button, buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { listSalesOwners, seesAllSales } from "@/lib/services/portal";
import { activityFormOptions, listActivities } from "@/lib/services/sales-activity";
import { getContact } from "@/lib/services/sales-contact";
import { listOpportunities } from "@/lib/services/sales-opportunity";
import { ActivityDialog, ActivityList } from "../../aktivitas/activity-ui";
import { OpportunityTable } from "../../opportunity/opportunity-table";
import { ContactDialog, DeleteContactButton } from "../contact-dialogs";

export const metadata: Metadata = { title: "Detail Contact" };

function InfoRow({ icon: Icon, label, children }: { icon: typeof Mail; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-panel text-ink-3">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">{label}</dt>
        <dd className="text-sm font-medium break-words text-foreground">{children}</dd>
      </div>
    </div>
  );
}

/** Detail contact (Portal Sales Tahap 2) beserta opportunity (Tahap 3) dan aktivitasnya (Tahap 4). */
export default async function SalesContactDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireSalesPortal();
  const { id } = await params;
  const contact = await getContact(prisma, user, id);
  if (!contact) notFound();

  const [seeAll, customers, opportunities, activities, activityOptions] = await Promise.all([
    seesAllSales(prisma, user),
    prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listOpportunities(prisma, user, { contactId: contact.id }),
    listActivities(prisma, user, { contactId: contact.id }),
    activityFormOptions(prisma, user),
  ]);
  const owners = seeAll ? (await listSalesOwners(prisma)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  // Pemilik lama yang sudah bukan Sales tetap tampil sebagai pilihan supaya form bisa disimpan tanpa memindah pemilik.
  if (owners && !owners.some((o) => o.value === contact.ownerId)) owners.push({ value: contact.ownerId, label: contact.ownerName });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={contact.fullName}
        description={[contact.position, contact.department, contact.customer.name].filter(Boolean).join(" · ")}
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Contact", href: "/sales/contact" }, { label: contact.fullName }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <ContactDialog contact={contact} customers={customers.map((c) => ({ value: c.id, label: c.name }))} owners={owners} />
            <DeleteContactButton contact={contact} />
          </div>
        }
      />

      <section className="grid gap-6 rounded-2xl bg-card p-5 shadow-card sm:p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <dl className="grid gap-4">
          <InfoRow icon={Building2} label="Customer">
            {contact.customer.name}
          </InfoRow>
          <InfoRow icon={Phone} label="Telepon / HP">
            {contact.phone ? (
              <a href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`} className="hover:underline">
                {contact.phone}
              </a>
            ) : (
              "—"
            )}
          </InfoRow>
          <InfoRow icon={Mail} label="Email">
            {contact.email ? (
              <a href={`mailto:${contact.email}`} className="hover:underline">
                {contact.email}
              </a>
            ) : (
              "—"
            )}
          </InfoRow>
          <InfoRow icon={UserRound} label="Sales pemilik">
            {contact.ownerName}
          </InfoRow>
        </dl>
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">Catatan</h2>
          <p className="min-h-20 rounded-xl bg-panel px-4 py-3 text-sm whitespace-pre-line text-foreground">{contact.notes ?? "Belum ada catatan."}</p>
          <p className="text-xs text-muted-foreground">Terakhir diubah {formatDateTime(contact.updatedAt)}</p>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold">Opportunity</h2>
          <Link href={`/sales/opportunity/baru?contact=${contact.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
            <Plus aria-hidden /> Tambah Opportunity
          </Link>
        </div>
        {opportunities.length === 0 ? (
          <EmptyState look="card" icon={Handshake} title="Belum ada opportunity dengan contact ini" />
        ) : (
          <OpportunityTable rows={opportunities} showCustomer={false} compact />
        )}
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-semibold">Aktivitas</h2>
          <ActivityDialog
            options={activityOptions}
            prefill={{ customerId: contact.customer.id, contactId: contact.id }}
            defaultOwnerId={activityOptions.owners?.some((o) => o.value === user.id) ? user.id : undefined}
            trigger={
              <Button variant="outline" size="sm">
                <Plus aria-hidden /> Tambah Aktivitas
              </Button>
            }
          />
        </div>
        <ActivityList rows={activities} options={activityOptions} emptyText="Belum ada aktivitas dengan contact ini." />
      </section>
    </div>
  );
}
