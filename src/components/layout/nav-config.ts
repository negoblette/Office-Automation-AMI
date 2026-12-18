import type { Role } from "@/generated/prisma/enums";
import {
  BarChart3,
  Briefcase,
  CalendarDays,
  CheckCheck,
  Clock,
  Contact,
  DoorOpen,
  FileClock,
  Goal,
  Handshake,
  HardHat,
  Route,
  HeartPulse,
  Lock,
  LayoutGrid,
  MonitorSmartphone,
  PackageSearch,
  ReceiptText,
  Settings,
  Timer,
  TrendingUp,
  UserPlus,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { canApprove } from "@/lib/roles";

export type AppRole = Role;

/**
 * Yang menentukan isi menu: role, super admin, hak overtime (divisi Engineer), dan hak Inventory (Admin, Operational,
 * divisi Engineer & Sales — services/inventory-access.ts, 2026-11-17).
 */
export type NavViewer = {
  role: AppRole;
  isSuperAdmin: boolean;
  canOvertime: boolean;
  canInventory: boolean;
  /** Mengelola Inventaris: Admin & Operational (menu Barang Pesanan, 2026-12-11). */
  canManageInventory?: boolean;
  /** Tampilkan menu "Portal Sales": karyawan aktif divisi Sales saja, Admin tidak (`isSalesEmployee`, 2026-12-01). */
  canSales: boolean;
  /** Tampilkan menu "Portal Engineer": karyawan aktif divisi Engineer saja (`isEngineerEmployee`, 2026-12-11). */
  canEngineer: boolean;
  /** Portal yang sedang dibuka: menu Umum, Portal Sales, atau Portal Engineer. */
  portal: "main" | "sales" | "engineer";
  /** Kunci jam malam Engineer (2026-12-07, `services/night-lock.ts`): menu hanya Overtime, Reimburse Overtime, Approval. */
  nightLocked?: boolean;
};

export type NavChild = {
  label: string;
  href: string;
  adminOnly?: boolean;
  /** Hanya karyawan yang boleh overtime (divisi Engineer). */
  overtime?: boolean;
  /** Hanya Admin & Operational (`NavViewer.canManageInventory`). */
  manageInventory?: boolean;
};

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  adminOnly?: boolean;
  /** Bisa dilihat Admin & Approver (mis. halaman Approval). */
  approverOnly?: boolean;
  /** Label pengganti untuk Staf, mis. "Project" (Staf hanya melihat, tanpa Customer). */
  staffLabel?: string;
  /** Modul Inventory: Admin, Operational, divisi Engineer & Sales (`NavViewer.canInventory`). */
  inventory?: boolean;
  /** Pindah ke Portal Sales: hanya akun Sales (2026-12-01). */
  sales?: boolean;
  /** Pindah ke Portal Engineer: hanya akun Engineer (2026-12-11). */
  engineer?: boolean;
  /** Overtime: karyawan divisi Engineer + Admin (rekap), 2026-10-30. */
  overtime?: boolean;
  /** Menyala hanya di halaman itu sendiri, bukan di bawahnya (mis. `/sales` vs `/sales/laporan`). */
  exact?: boolean;
  children?: NavChild[];
};

export type NavGroup = {
  label: string;
  items: NavItem[];
};

/**
 * Menu sidebar sesuai docs/06-DESAIN-UI.md §2 dan hak akses docs/04-MAPPING-MENU.md.
 * Menyembunyikan menu bukan pengamanan — setiap page Admin memanggil `requireAdmin()`.
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Utama",
    items: [
      { label: "Dashboard", href: "/dashboard", icon: LayoutGrid },
      { label: "Portal Sales", href: "/sales", icon: TrendingUp, sales: true },
      { label: "Portal Engineer", href: "/engineer", icon: HardHat, engineer: true },
      { label: "Absensi", href: "/absensi", icon: Clock },
      { label: "Overtime", href: "/overtime", icon: Timer, overtime: true },
      {
        label: "Profil Saya",
        href: "/profil",
        icon: UserRound,
        children: [
          { label: "Data Diri", href: "/profil" },
          { label: "Dokumen & Keluarga", href: "/profil/dokumen" },
          { label: "Sertifikat", href: "/profil/sertifikat" },
          { label: "Asset Kantor", href: "/profil/aset" },
        ],
      },
    ],
  },
  {
    label: "Sumber Daya Manusia",
    items: [
      {
        label: "Karyawan & Dokumen",
        href: "/karyawan",
        icon: Users,
        adminOnly: true,
        children: [
          { label: "Daftar Aktif", href: "/karyawan" },
          { label: "Arsip", href: "/karyawan/arsip" },
        ],
      },
      { label: "Kandidat", href: "/kandidat", icon: UserPlus, adminOnly: true },
    ],
  },
  {
    label: "Operasional & Aset",
    items: [
      {
        label: "Inventaris / Unit Demo",
        href: "/inventory",
        icon: MonitorSmartphone,
        inventory: true,
        children: [
          { label: "Daftar Unit", href: "/inventory" },
          { label: "Peminjaman", href: "/inventory/peminjaman" },
          { label: "Penerimaan Barang", href: "/inventory/penerimaan" },
          { label: "Barang Pesanan", href: "/inventory/pesanan", manageInventory: true },
        ],
      },
      {
        label: "Project & Customer",
        href: "/project",
        icon: Briefcase,
        staffLabel: "Project",
        children: [
          { label: "Daftar Project", href: "/project" },
          { label: "Customer & Project", href: "/project/customer", adminOnly: true },
        ],
      },
      {
        // Booking ruang meeting (Fase 17, 2026-11-23): semua karyawan.
        label: "Ruang Meeting",
        href: "/ruang-meeting",
        icon: DoorOpen,
        children: [
          { label: "Kalender", href: "/ruang-meeting" },
          { label: "Booking Saya", href: "/ruang-meeting/saya" },
        ],
      },
    ],
  },
  {
    label: "Pengajuan & Keuangan",
    items: [
      {
        label: "Reimburse",
        href: "/reimburse",
        icon: ReceiptText,
        children: [
          { label: "Daftar Reimburse", href: "/reimburse" },
          { label: "Pengajuan Baru", href: "/reimburse/baru" },
          { label: "Reimburse Overtime", href: "/reimburse/overtime", overtime: true },
        ],
      },
      {
        label: "Cuti & Libur",
        href: "/cuti",
        icon: CalendarDays,
        children: [
          { label: "Pengajuan Cuti", href: "/cuti" },
          { label: "Saldo Cuti", href: "/cuti/saldo" },
          { label: "Kalender Libur", href: "/cuti/kalender" },
        ],
      },
      {
        label: "Kesehatan & Plafon",
        href: "/kesehatan",
        icon: HeartPulse,
        children: [
          { label: "Klaim Kesehatan", href: "/kesehatan" },
          { label: "Jadwal Pembayaran", href: "/kesehatan/pembayaran", adminOnly: true },
        ],
      },
    ],
  },
  {
    label: "Kontrol & Sistem",
    items: [
      // Badge jumlah approval pending: dihitung di (main)/layout.tsx.
      { label: "Approval", href: "/approval", icon: CheckCheck, approverOnly: true },
      {
        label: "Setting",
        href: "/setting",
        icon: Settings,
        adminOnly: true,
        children: [
          { label: "Ringkasan", href: "/setting" },
          { label: "User & Role", href: "/setting/user" },
          { label: "Approval Flow", href: "/setting/approval" },
          { label: "Divisi", href: "/setting/divisi" },
          { label: "Inventaris & Rak", href: "/setting/inventaris" },
          { label: "Engineer", href: "/setting/engineer" },
          { label: "Jatah Cuti & Carry Over", href: "/setting/cuti" },
          { label: "Plafon Kesehatan", href: "/setting/kesehatan" },
          { label: "Ruang Meeting", href: "/setting/ruang-meeting" },
          { label: "Master Data", href: "/setting/master" },
        ],
      },
    ],
  },
];

/**
 * Menu Portal Sales (2026-12-01). Modul sales (Opportunity, Contact, Target, Laporan; Aktivitas dihapus 2026-12-11) ditambahkan per tahap;
 * "Dashboard Umum" kembali ke menu biasa (absensi, reimburse, dst.).
 */
export const SALES_NAV_GROUPS: NavGroup[] = [
  {
    label: "Portal Sales",
    items: [
      { label: "Dashboard Sales", href: "/sales", icon: TrendingUp, exact: true },
      { label: "Opportunity", href: "/sales/opportunity", icon: Handshake },
      { label: "Pending Invoice", href: "/sales/invoice", icon: FileClock },
      { label: "Contact", href: "/sales/contact", icon: Contact },
      { label: "Target", href: "/sales/target", icon: Goal },
      { label: "Laporan", href: "/sales/laporan", icon: BarChart3 },
      // Master barang / jasa, hanya Admin yang melihat & mengisi (2026-12-10).
      { label: "Database Item", href: "/sales/item", icon: PackageSearch, adminOnly: true },
    ],
  },
  { label: "Lainnya", items: [{ label: "Dashboard Umum", href: "/dashboard", icon: LayoutGrid }] },
];

/** Menu Portal Engineer (2026-12-11): presales & Implementation, Workload (2026-12-17). Support menyusul. */
export const ENGINEER_NAV_GROUPS: NavGroup[] = [
  {
    label: "Portal Engineer",
    items: [
      { label: "Dashboard Engineer", href: "/engineer", icon: BarChart3, exact: true },
      { label: "Pekerjaan", href: "/engineer/pekerjaan", icon: HardHat },
      { label: "Per Opportunity", href: "/engineer/opportunity", icon: Route },
      // Agenda Google Calendar & beban per engineer (2026-12-17).
      { label: "Workload", href: "/engineer/workload", icon: CalendarDays },
    ],
  },
  { label: "Lainnya", items: [{ label: "Dashboard Umum", href: "/dashboard", icon: LayoutGrid }] },
];

/** Menu yang boleh dilihat user tertentu; grup kosong dibuang. */
/** Menu selama kunci jam malam Engineer (20.00–06.00 WIB malam hari kerja): halaman lain diarahkan ke /terkunci. */
function nightLockedNav(role: AppRole, canOvertime: boolean): NavGroup[] {
  const items: NavItem[] = [{ label: "Jam Kunci Malam", href: "/terkunci", icon: Lock }];
  if (canOvertime) {
    items.push(
      { label: "Overtime", href: "/overtime", icon: Timer },
      { label: "Reimburse Overtime", href: "/reimburse/overtime", icon: ReceiptText },
    );
  }
  if (canApprove(role)) items.push({ label: "Approval", href: "/approval", icon: CheckCheck });
  return [{ label: "Jam Kunci Malam", items }];
}

export function getNavFor({ role, canOvertime, canInventory, canManageInventory, canSales, canEngineer, portal, nightLocked }: NavViewer): NavGroup[] {
  if (nightLocked) return nightLockedNav(role, canOvertime);
  const isAdmin = role === "ADMIN";
  if (portal === "engineer") return ENGINEER_NAV_GROUPS;
  if (portal === "sales") return SALES_NAV_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => isAdmin || !item.adminOnly) }));
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items
      .filter(
        (item) =>
          (isAdmin || !item.adminOnly) &&
          (!item.approverOnly || canApprove(role)) &&
          (!item.inventory || canInventory) &&
          (!item.sales || canSales) &&
          (!item.engineer || canEngineer) &&
          (!item.overtime || canOvertime || isAdmin),
      )
      .map((item) => {
        const children = item.children?.filter(
          (child) => (isAdmin || !child.adminOnly) && (!child.overtime || canOvertime) && (!child.manageInventory || canManageInventory),
        );
        // Sub-menu dengan satu isi saja tidak perlu ditampilkan.
        return {
          ...item,
          label: !isAdmin && item.staffLabel ? item.staffLabel : item.label,
          children: children && children.length > 1 ? children : undefined,
        };
      }),
  })).filter((group) => group.items.length > 0);
}

/** Route aktif jika sama persis atau berada di bawahnya. */
export function isPathActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Sub-menu aktif = href terpanjang yang cocok (supaya `/cuti/saldo` tidak ikut menyalakan `/cuti`). */
export function getActiveChildHref(pathname: string, children: NavChild[]): string | undefined {
  return children
    .filter((child) => isPathActive(pathname, child.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}
