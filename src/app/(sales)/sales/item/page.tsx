import { PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { listCatalogItems } from "@/lib/services/sales-catalog";
import { itemSuggestions } from "@/lib/services/sales-opportunity";
import { CatalogItemDialog, CatalogTable } from "./catalog-table";

export const metadata: Metadata = { title: "Database Item" };

/** Database Item (2026-12-10): master barang / jasa Portal Sales, hanya Admin yang melihat & mengisi. */
export default async function CatalogPage() {
  const user = await requireAdmin();
  const [rows, { vendors, hardwareTypes }] = await Promise.all([listCatalogItems(prisma, user), itemSuggestions(prisma)]);
  const options = { vendors, hardwareTypes };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Database Item"
        description="Daftar barang dan jasa yang diisi Admin. Sales memilihnya saat mengisi item opportunity, jadi SKU, jenis, dan vendor ikut terisi."
        breadcrumbs={[{ label: "Portal Sales", href: "/sales" }, { label: "Database Item" }]}
        actions={<CatalogItemDialog options={options} />}
      />
      {rows.length === 0 ? (
        <EmptyState look="card" icon={PackageSearch} title="Belum ada item" description="Tambahkan barang atau jasa lewat tombol Tambah Item." />
      ) : (
        <CatalogTable rows={rows} options={options} />
      )}
    </div>
  );
}
