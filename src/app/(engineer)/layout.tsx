import { AppShell } from "@/components/layout/app-shell";
import { requireEngineerPortal } from "@/lib/auth/guards";

/**
 * Shell Portal Engineer (2026-12-11): tampilan sama dengan portal lain, menu khusus engineer. Hanya divisi Engineer & Admin
 * (`requireEngineerPortal`); setiap page tetap memanggil guard sendiri.
 */
export default async function EngineerLayout({ children }: { children: React.ReactNode }) {
  const user = await requireEngineerPortal();
  return (
    <AppShell user={user} portal="engineer">
      {children}
    </AppShell>
  );
}
