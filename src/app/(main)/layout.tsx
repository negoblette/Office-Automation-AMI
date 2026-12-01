import { AppShell } from "@/components/layout/app-shell";
import { requireUser } from "@/lib/auth/guards";

/**
 * Shell portal Umum (sidebar + topbar). `requireUser()` di sini hanya untuk data user di shell; setiap page tetap
 * memanggil guard sendiri karena layout tidak di-render ulang saat navigasi.
 */
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <AppShell user={user} portal="main">
      {children}
    </AppShell>
  );
}
