import { cn } from "@/lib/utils";
import { AppBrand } from "./app-brand";
import shell from "./app-shell.module.css";
import type { NavViewer } from "./nav-config";
import { type NavBadges, SidebarNav } from "./sidebar-nav";

/** Sidebar kiri untuk layar lebar (≥ lg), di atas latar bertitik; bisa disembunyikan di Portal Sales & Engineer (`SidebarToggle`). Di HP diganti drawer `MobileNav`. */
export function AppSidebar({ viewer, badges }: { viewer: NavViewer; badges?: NavBadges }) {
  return (
    <aside
      id="menu-samping"
      className={cn(
        "fixed inset-y-0 left-0 z-30 hidden w-[252px] flex-col overflow-hidden transition-[translate,visibility] duration-300 ease-smooth group-data-[sidebar=hidden]/shell:invisible group-data-[sidebar=hidden]/shell:-translate-x-full motion-reduce:transition-none lg:flex",
        shell.sidebar,
      )}
    >
      <div className="shrink-0 pt-[22px] pr-1 pl-4">
        <AppBrand />
      </div>
      {/* Batang gulir disembunyikan supaya tidak memotong label menu; sidebar tetap bisa digulir. */}
      <div className="flex-1 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <SidebarNav viewer={viewer} badges={badges} />
      </div>
    </aside>
  );
}
