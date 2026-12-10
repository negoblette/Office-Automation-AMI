"use client";

import { useId, useState } from "react";
import { cn } from "@/lib/utils";

/** Tab isi Laporan (2026-12-10): hanya satu kelompok tabel yang tampil. Pilihan tab bertahan saat filter diganti. */
export function ReportTabs({ tabs }: { tabs: { label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Bagian laporan" className="flex gap-1 overflow-x-auto overflow-y-hidden shadow-[inset_0_-1px_0_var(--border)]">
        {tabs.map((tab, index) => (
          <button
            key={tab.label}
            type="button"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={active === index}
            aria-controls={`${id}-panel`}
            onClick={() => setActive(index)}
            className={cn(
              "cursor-pointer border-b-2 px-4 py-2.5 text-sm font-semibold whitespace-nowrap transition-colors",
              active === index ? "border-brand text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div key={active} role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${active}`} className="flex min-w-0 flex-col gap-6">
        {tabs[active].content}
      </div>
    </div>
  );
}
