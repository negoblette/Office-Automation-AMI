import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { requireSalesPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listCatalogItems } from "@/lib/services/sales-catalog";
import { itemSuggestions } from "@/lib/services/sales-opportunity";
import { CatalogItemDialog, CatalogTable } from "./catalog-table";

export const metadata: Metadata = { title: "Database Item" };

/** Database Item (2026-12-10): master barang / jasa Portal Sales, dilihat & diisi semua sales (2026-12-21). */
export default async function CatalogPage() {
  const user = await requireSalesPortal();
  const [rows, { vendors, hardwareTypes, brands }] = await Promise.all([listCatalogItems(prisma, user), itemSuggestions(prisma)]);
  const options = { vendors, hardwareTypes, brands };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Database Item"
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Database Item" }]}
        actions={<CatalogItemDialog options={options} />}
      />
      {rows.length === 0 ? (
        <EmptyState look="card" icon={PackageSearch} title="Belum ada item" description="Klik Tambah Item untuk mulai." />
      ) : (
        <CatalogTable rows={rows} options={options} />
      )}
    </div>
  );
}
