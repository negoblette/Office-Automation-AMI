import { AppShell } from "@/components/layout/app-shell";
import { requireSalesPortal } from "@/lib/auth/guards";

/**
 * Shell Portal Sales (2026-12-01): tampilan sama dengan portal Umum, menu khusus sales. Hanya divisi Sales & Admin
 * (`requireSalesPortal`); setiap page tetap memanggil guard sendiri.
 */
export default async function SalesLayout({ children }: { children: React.ReactNode }) {
  const user = await requireSalesPortal();
  return (
    <AppShell user={user} portal="sales">
      {children}
    </AppShell>
  );
}
