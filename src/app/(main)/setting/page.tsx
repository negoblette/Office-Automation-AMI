import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCog, ChevronRight, Clock, Database, DoorOpen, GitBranch, HardHat, HeartPulse, KeyRound, UserCog, Warehouse, type LucideIcon } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { requireAdmin } from "@/lib/auth/guards";
import { isRecoveryKeyHolder } from "@/lib/services/recovery-key";

export const metadata: Metadata = { title: "Setting" };

const SETTING_SECTIONS: { title: string; description?: string; href: string; icon: LucideIcon }[] = [
  {
    title: "User & Role",
    href: "/setting/user",
    icon: UserCog,
  },
  {
    title: "Approval Flow",
    href: "/setting/approval",
    icon: GitBranch,
  },
  {
    title: "Jatah Cuti & Carry Over",
    href: "/setting/cuti",
    icon: CalendarCog,
  },
  {
    title: "Jam Kerja & Absensi",
    href: "/setting/absensi",
    icon: Clock,
  },
  {
    title: "Plafon Kesehatan",
    href: "/setting/kesehatan",
    icon: HeartPulse,
  },
  {
    title: "Master Data",
    description: "Tipe reimburse & kategori klaim kesehatan",
    href: "/setting/master",
    icon: Database,
  },
  {
    title: "Inventaris & Rak",
    description: "Operational, nomor form & rak",
    href: "/setting/inventaris",
    icon: Warehouse,
  },
  {
    title: "Engineer",
    description: "Timer Implementation, Google Calendar",
    href: "/setting/engineer",
    icon: HardHat,
  },
  {
    title: "Ruang Meeting",
    href: "/setting/ruang-meeting",
    icon: DoorOpen,
  },
];

/** Hanya untuk pemegang kunci (env RECOVERY_KEY_HOLDERS). */
const RECOVERY_KEY_SECTION = {
  title: "Kunci Pemulihan",
  description: "Kata sandi darurat untuk membuka backup",
  href: "/setting/kunci-pemulihan",
  icon: KeyRound,
};

export default async function SettingPage() {
  const user = await requireAdmin();
  const sections = isRecoveryKeyHolder(user.email) ? [...SETTING_SECTIONS, RECOVERY_KEY_SECTION] : SETTING_SECTIONS;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Setting"
        breadcrumbs={[{ label: "Kontrol & Sistem" }, { label: "Setting" }]}
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {sections.map(({ title, description, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="group flex items-center gap-4 rounded-2xl bg-card p-5 shadow-card transition-shadow outline-none hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info-soft text-primary">
              <Icon className="size-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-foreground">{title}</span>
              {description && <span className="mt-0.5 block text-sm text-muted-foreground">{description}</span>}
            </span>
            <ChevronRight
              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
              aria-hidden
            />
          </Link>
        ))}
      </div>
    </div>
  );
}
