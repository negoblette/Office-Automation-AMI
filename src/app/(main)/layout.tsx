import { AppShell } from "@/components/layout/app-shell";
import { nightLockActive, requireUser } from "@/lib/auth/guards";

/**
 * Shell portal Umum (sidebar + topbar). `requireUser()` di sini hanya untuk data user di shell; setiap page tetap
 * memanggil guard sendiri karena layout tidak di-render ulang saat navigasi.
 */
export default async function MainLayout({ children }: { children: React.ReactNode }) {
  // Kunci jam malam Engineer (2026-12-07): layout tetap tampil (halaman /terkunci, Overtime, …); menu dibatasi.
  const user = await requireUser({ nightLock: "allow" });
  return (
    <AppShell user={user} portal="main" nightLocked={await nightLockActive(user)}>
      {children}
    </AppShell>
  );
}
