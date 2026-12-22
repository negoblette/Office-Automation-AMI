"use client";

import { Menu } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { SIDEBAR_COOKIE } from "./sidebar-cookie";

const SidebarContext = createContext<{ hidden: boolean; toggle: () => void }>({ hidden: false, toggle: () => {} });

function rememberSidebar(hidden: boolean) {
  document.cookie = `${SIDEBAR_COOKIE}=${hidden ? "hidden" : "open"}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * Pembungkus shell yang menyimpan keadaan sidebar kiri (2026-12-21): tampil / disembunyikan di balik tombol hamburger. Bagian
 * shell mengikuti lewat `group-data-[sidebar=hidden]/shell:`. HP tidak terpengaruh (tetap drawer `MobileNav`).
 */
export function SidebarFrame({ defaultHidden, className, children }: { defaultHidden: boolean; className?: string; children: React.ReactNode }) {
  const [hidden, setHidden] = useState(defaultHidden);
  const toggle = () => {
    rememberSidebar(!hidden);
    setHidden(!hidden);
  };
  return (
    <SidebarContext value={{ hidden, toggle }}>
      <div data-sidebar={hidden ? "hidden" : "open"} className={cn("group/shell", className)}>
        {children}
      </div>
    </SidebarContext>
  );
}

/** Tombol hamburger di topbar layar lebar (Portal Sales & Engineer, `hasSidebarToggle`): sembunyikan / tampilkan menu kiri. */
export function SidebarToggle() {
  const { hidden, toggle } = useContext(SidebarContext);
  const label = hidden ? "Tampilkan menu" : "Sembunyikan menu";
  return (
    <Button
      variant="ghost"
      size="icon"
      className="hidden size-11 rounded-[14px] text-ink-2 hover:bg-ink/[0.06] hover:text-ink lg:inline-flex"
      aria-expanded={!hidden}
      aria-controls="menu-samping"
      aria-label={label}
      title={label}
      onClick={toggle}
    >
      <Menu className="size-5" />
    </Button>
  );
}
