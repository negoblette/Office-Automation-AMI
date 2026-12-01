import { Contact, TrendingUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { buttonVariants } from "@/components/ui/button";
import { requireSalesPortal } from "@/lib/auth/guards";

export const metadata: Metadata = { title: "Portal Sales" };

/**
 * Dashboard Portal Sales (2026-12-01, Tahap 1: kerangka). Modul Opportunity, Contact, Aktivitas, Target & Laporan
 * ditambahkan di tahap berikutnya.
 */
export default async function SalesDashboardPage() {
  const user = await requireSalesPortal();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Portal Sales"
        description={`Selamat datang, ${user.name}. Pipeline opportunity, aktivitas, dan target penjualan Anda ada di sini.`}
        breadcrumbs={[{ label: "Portal Sales" }, { label: "Dashboard" }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/dashboard" className={buttonVariants({ variant: "outline", size: "lg" })}>
              Ke Dashboard Umum
            </Link>
            <Link href="/sales/contact" className={buttonVariants({ size: "lg" })}>
              <Contact aria-hidden /> Contact
            </Link>
          </div>
        }
      />
      <EmptyState
        look="card"
        icon={TrendingUp}
        title="Modul sales sedang disiapkan"
        description="Contact sudah bisa dipakai. Opportunity, Aktivitas, Target, dan Laporan penjualan menyusul di menu ini. Absensi, reimburse, dan cuti tetap di Dashboard Umum."
      />
    </div>
  );
}
