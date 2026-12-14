import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/page-header";
import { requireAdmin } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { getEngineerTimers } from "@/lib/services/engineer-setting";
import { TimersDialog } from "./timers-dialog";

export const metadata: Metadata = { title: "Engineer" };

/** Setting → Engineer (2026-12-11): lama timer pekerjaan engineer. */
export default async function SettingEngineerPage() {
  await requireAdmin();
  const timers = await getEngineerTimers(prisma);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Engineer" breadcrumbs={[{ label: "Kontrol & Sistem" }, { label: "Setting", href: "/setting" }, { label: "Engineer" }]} />
      <section className="flex max-w-xl flex-wrap items-center justify-between gap-4 rounded-2xl bg-card p-5 shadow-card sm:p-6" aria-labelledby="timer-implementation">
        <div>
          <h2 id="timer-implementation" className="font-semibold">
            Timer Implementation
          </h2>
          <p className="mt-1 text-2xl font-bold tabular-nums">{timers.implementationDays} hari</p>
          <p className="mt-1 text-sm text-muted-foreground">Hari kalender, sejak barang dikirim ke customer.</p>
        </div>
        <TimersDialog timers={timers} />
      </section>
    </div>
  );
}
