import type { NavViewer } from "./nav-config";

/** Cookie pilihan sidebar layar lebar ("hidden" / "open"): dibaca server supaya halaman tidak berkedip saat dimuat. */
export const SIDEBAR_COOKIE = "oa_sidebar";

/**
 * Portal yang sidebar-nya bisa disembunyikan lewat tombol hamburger: Sales (2026-12-21) & Engineer (2026-12-22, permintaan
 * user). Satu cookie untuk keduanya, jadi pilihan terbawa saat pindah portal. Portal Umum: sidebar selalu tampil.
 */
export const hasSidebarToggle = (portal: NavViewer["portal"]) => portal === "sales" || portal === "engineer";
