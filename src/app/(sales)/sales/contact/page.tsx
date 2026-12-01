import { Contact } from "lucide-react";
import type { Metadata } from "next";
import { CustomerDialog } from "@/app/(main)/project/project-dialogs";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listSalesOwners, seesAllSales } from "@/lib/services/portal";
import { listContacts } from "@/lib/services/sales-contact";
import { ContactDialog } from "./contact-dialogs";
import { ContactTable } from "./contact-table";

export const metadata: Metadata = { title: "Contact" };

/** Contact (Portal Sales Tahap 2): staf Sales melihat contact miliknya; Kepala Divisi Sales & Admin melihat semua. */
export default async function SalesContactPage() {
  const user = await requireSalesPortal();
  const [rows, seeAll, customers] = await Promise.all([
    listContacts(prisma, user),
    seesAllSales(prisma, user),
    prisma.customer.findMany({ where: { deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  const owners = seeAll ? (await listSalesOwners(prisma)).map((o) => ({ value: o.id, label: o.name })) : undefined;
  const customerOptions = customers.map((c) => ({ value: c.id, label: c.name }));
  const addContact = (
    <ContactDialog customers={customerOptions} owners={owners} defaultOwnerId={owners?.some((o) => o.value === user.id) ? user.id : undefined} openAfterCreate />
  );

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Contact"
        description={
          seeAll
            ? "Semua contact customer milik tim Sales."
            : "Contact customer milik Anda. Contact hanya terlihat oleh Anda, Kepala Divisi Sales, dan Admin."
        }
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Contact" }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <CustomerDialog
              trigger={
                <Button variant="outline" size="lg">
                  Tambah Customer
                </Button>
              }
            />
            {addContact}
          </div>
        }
      />

      {rows.length === 0 ? (
        <EmptyState look="card" icon={Contact} title="Belum ada contact" description="Tambahkan orang yang Anda hubungi di perusahaan customer lewat tombol Tambah Contact." />
      ) : (
        <ContactTable rows={rows} owners={owners} />
      )}
    </div>
  );
}
