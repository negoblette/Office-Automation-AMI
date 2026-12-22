import { cookies } from "next/headers";
import { AppSidebar } from "@/components/layout/app-sidebar";
import shell from "@/components/layout/app-shell.module.css";
import { AppTopbar } from "@/components/layout/app-topbar";
import type { NavViewer } from "@/components/layout/nav-config";
import { hasSidebarToggle, SIDEBAR_COOKIE } from "@/components/layout/sidebar-cookie";
import { SidebarFrame } from "@/components/layout/sidebar-toggle";
import { DivisionsProvider } from "@/components/shared/divisions-context";
import type { CurrentUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { inventoryEnabled } from "@/lib/features";
import { canApprove } from "@/lib/roles";
import { countPendingApprovals } from "@/lib/services/approval-queries";
import { listDivisions } from "@/lib/services/division";
import { inventoryAccess } from "@/lib/services/inventory-access";
import { getNotifications } from "@/lib/services/notifications";
import { canUseOvertime } from "@/lib/services/overtime";
import { isEngineerEmployee, isSalesEmployee } from "@/lib/services/portal";
import { cn } from "@/lib/utils";

/**
 * Shell aplikasi (sidebar + topbar) untuk portal Umum `(main)`, Portal Sales `(sales)`, dan Portal Engineer `(engineer)` —
 * yang berbeda hanya isi menu (`portal`). Guard tetap dipanggil di layout & setiap page.
 *
 * Tampilan: sidebar di atas latar bertitik, topbar + konten di satu lembar putih membulat.
 * Portal Sales (2026-12-21) & Portal Engineer (2026-12-22), `hasSidebarToggle`: sidebar bisa disembunyikan lewat tombol
 * hamburger (`SidebarFrame`), isi halaman ikut melebar. Portal Umum: sidebar selalu tampil, tanpa tombol.
 * `overflow-clip` (bukan hidden) supaya topbar tetap sticky terhadap layar.
 */
export async function AppShell({
  user,
  portal,
  nightLocked = false,
  children,
}: {
  user: CurrentUser;
  portal: NavViewer["portal"];
  /** Kunci jam malam Engineer (2026-12-07): menu dibatasi ke Overtime, Reimburse Overtime, Approval. */
  nightLocked?: boolean;
  children: React.ReactNode;
}) {
  const badges = canApprove(user.role) ? { "/approval": await countPendingApprovals(prisma, user.id) } : undefined;
  const divisions = (await listDivisions(prisma, { includeInactive: true })).map((d) => ({ code: d.code, name: d.name, isActive: d.isActive }));
  const inventory = inventoryEnabled(user) ? await inventoryAccess(prisma, user) : null;
  const viewer: NavViewer = {
    role: user.role,
    isSuperAdmin: user.isSuperAdmin,
    canOvertime: await canUseOvertime(prisma, user.employeeId),
    canInventory: Boolean(inventory?.canView),
    canManageInventory: Boolean(inventory?.canManage),
    canSales: await isSalesEmployee(prisma, user.employeeId), // menu "Portal Sales": akun Sales saja
    canEngineer: await isEngineerEmployee(prisma, user.employeeId), // menu "Portal Engineer": akun Engineer saja
    portal,
    nightLocked,
  };

  const sidebarHidden = hasSidebarToggle(portal) && (await cookies()).get(SIDEBAR_COOKIE)?.value === "hidden";

  return (
    <SidebarFrame defaultHidden={sidebarHidden} className={cn("flex min-h-screen flex-1 flex-col", shell.ground)}>
      <a
        href="#konten"
        className="absolute -top-16 left-4 z-[60] rounded-full bg-ink px-4 py-2.5 text-sm font-bold text-white transition-[top] duration-300 ease-smooth focus:top-3 motion-reduce:transition-none"
      >
        Lewati ke konten
      </a>
      <AppSidebar viewer={viewer} badges={badges} />
      <div className="flex min-h-screen flex-1 flex-col p-2 transition-[padding] duration-300 ease-smooth motion-reduce:transition-none lg:py-3 lg:pr-3 lg:pl-[264px] lg:group-data-[sidebar=hidden]/shell:pl-3">
        <div className="flex min-w-0 flex-1 flex-col overflow-clip rounded-[22px] bg-sheet shadow-(--elev-sheet) lg:rounded-[28px]">
          <AppTopbar user={{ name: user.name, role: user.role }} viewer={viewer} badges={badges} notifications={await getNotifications(prisma, user)} />
          <main id="konten" tabIndex={-1} className="mx-auto w-full max-w-[1200px] flex-1 group-data-[sidebar=hidden]/shell:lg:max-w-[1440px] px-[clamp(18px,3vw,36px)] pt-3.5 pb-12 outline-none">
            <DivisionsProvider divisions={divisions}>{children}</DivisionsProvider>
          </main>
        </div>
      </div>
    </SidebarFrame>
  );
}
