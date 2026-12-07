import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Lock } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { nightLockActive, requireUser } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { canApprove } from "@/lib/roles";
import { NIGHT_LOCK_LABEL } from "@/lib/services/night-lock";
import { canUseOvertime } from "@/lib/services/overtime";

export const metadata: Metadata = { title: "Jam kunci malam" };

/**
 * Tujuan redirect `requireUser()` selama kunci jam malam divisi Engineer (2026-12-07, `services/night-lock.ts`). Di luar jam
 * kunci halaman ini kembali ke Dashboard.
 */
export default async function NightLockPage() {
  const user = await requireUser({ nightLock: "allow" });
  if (!(await nightLockActive(user))) redirect("/dashboard");
  const canOvertime = await canUseOvertime(prisma, user.employeeId);

  return (
    <div className="flex flex-1 items-center justify-center py-10">
      <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-2xl bg-card px-8 py-12 text-center shadow-card">
        <div className="flex size-14 items-center justify-center rounded-2xl bg-warning-soft text-warning">
          <Lock className="size-7" aria-hidden />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Jam kunci malam</h1>
          <p className="text-sm text-muted-foreground">
            Pukul {NIGHT_LOCK_LABEL} pada hari kerja, aplikasi untuk divisi Engineer hanya bisa dipakai untuk Overtime, Reimburse
            Overtime, dan Approval pengajuan overtime. Menu lain terbuka kembali pukul 06.00 WIB.
          </p>
        </div>
        <div className="mt-2 flex flex-wrap justify-center gap-2">
          {canOvertime ? (
            <>
              <Link href="/overtime" className={buttonVariants({ size: "lg", className: "px-4" })}>
                Buka Overtime
              </Link>
              <Link href="/reimburse/overtime" className={buttonVariants({ size: "lg", variant: "outline", className: "px-4" })}>
                Reimburse Overtime
              </Link>
            </>
          ) : null}
          {canApprove(user.role) ? (
            <Link href="/approval" className={buttonVariants({ size: "lg", variant: canOvertime ? "outline" : "default", className: "px-4" })}>
              Approval
            </Link>
          ) : null}
        </div>
      </div>
    </div>
  );
}
