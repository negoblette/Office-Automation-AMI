import "server-only";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { Role } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { auth } from "./index";
import { canApprove, mfaRequired } from "@/lib/roles";
import { isNightLocked } from "@/lib/services/night-lock";
import { canUsePortal, type Portal } from "@/lib/services/portal";

export type CurrentUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  employeeId: string | null;
  /** true = wajib ganti password dulu (akun baru / habis di-reset Admin). */
  mustChangePassword: boolean;
  /** true = role wajib MFA (semua role sejak 2026-10-30) tapi authenticator belum didaftarkan → wajib ke /mfa dulu (hardening Tahap 5). */
  mustSetupMfa: boolean;
  /** Super admin (2026-10-30): menyetujui semua pengajuan, membuka modul yang ditunda, tidak bisa diubah Admin lain. */
  isSuperAdmin: boolean;
};

/**
 * User yang sedang login, dibaca ulang dari database (bukan hanya dari token JWT),
 * supaya akun yang dinonaktifkan/di-resign, role yang diubah, atau password yang diganti
 * langsung berlaku. Di-cache per request.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) return null;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      role: true,
      isActive: true,
      employeeId: true,
      sessionVersion: true,
      mustChangePassword: true,
      mfaSecret: true,
      isSuperAdmin: true,
      employee: { select: { fullName: true } },
    },
  });
  // Akun nonaktif, atau password sudah diganti/di-reset setelah token ini dibuat → sesi tidak berlaku.
  if (!user?.isActive || user.sessionVersion !== session.user.sessionVersion) return null;

  return {
    id: user.id,
    email: user.email,
    name: user.employee?.fullName ?? user.email,
    role: user.role,
    employeeId: user.employeeId,
    mustChangePassword: user.mustChangePassword,
    mustSetupMfa: mfaRequired(user.role) && !user.mfaSecret,
    isSuperAdmin: user.role === "ADMIN" && user.isSuperAdmin,
  };
});

/**
 * Kunci jam malam divisi Engineer (2026-12-07, `services/night-lock.ts`): true = user sedang terkunci (20.00–06.00 WIB malam
 * hari kerja). Di-cache per request (objek user dari `getCurrentUser` sama selama satu request).
 */
export const nightLockActive = cache((user: CurrentUser): Promise<boolean> => isNightLocked(prisma, user));

/**
 * Untuk halaman/aksi yang dibuka saat kunci jam malam (`nightLock: "allow"`) tapi hanya untuk data overtime: selama kunci
 * aktif, `isAllowed` (dicek hanya saat terkunci) harus true — selain itu diarahkan ke /terkunci. Panggil DI LUAR try/catch
 * (redirect = throw).
 */
export async function assertNightLockAllows(user: CurrentUser, isAllowed: () => boolean | Promise<boolean>): Promise<void> {
  if ((await nightLockActive(user)) && !(await isAllowed())) redirect("/terkunci");
}

/**
 * Untuk route API (`/api/files`, export): user login yang sudah menyelesaikan langkah wajib (ganti password awal,
 * daftar MFA) dan tidak sedang terkena kunci jam malam. Halaman memakai `requireUser` yang mengarahkan ke langkah tersebut.
 */
export async function getReadyUser(): Promise<CurrentUser | null> {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword || user.mustSetupMfa) return null;
  return (await nightLockActive(user)) ? null : user;
}

/** Halaman tujuan untuk user yang baru login / masih punya langkah wajib. */
export function homePathFor(user: CurrentUser): string {
  if (user.mustChangePassword) return "/ganti-password";
  if (user.mustSetupMfa) return "/mfa";
  return "/dashboard";
}

/**
 * Wajib login. Dipakai di setiap page `(main)` dan Server Action. Akun yang wajib ganti
 * password diarahkan ke /ganti-password, kecuali halaman & aksi ganti password itu sendiri.
 * Setelah itu, user yang belum mendaftarkan MFA diarahkan ke /mfa (hardening Tahap 5; semua role sejak 2026-10-30).
 * Kunci jam malam Engineer (2026-12-07): user yang sedang terkunci diarahkan ke /terkunci, KECUALI halaman/aksi yang
 * sengaja dibuka dengan `nightLock: "allow"` (Overtime, Reimburse Overtime, Approval overtime, layout & notifikasi) —
 * default terkunci, jadi fitur baru otomatis ikut terkunci.
 */
export async function requireUser({
  allowPasswordChange = false,
  allowMfaSetup = false,
  nightLock,
}: { allowPasswordChange?: boolean; allowMfaSetup?: boolean; nightLock?: "allow" } = {}): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) {
    if (!allowPasswordChange) redirect("/ganti-password");
    return user;
  }
  if (user.mustSetupMfa) {
    if (!allowMfaSetup) redirect("/mfa");
    return user;
  }
  if (nightLock !== "allow" && (await nightLockActive(user))) redirect("/terkunci");
  return user;
}

/** Wajib role yang boleh menyetujui (ADMIN / APPROVER) — halaman & aksi Approval. */
export async function requireApprover(options: { nightLock?: "allow" } = {}): Promise<CurrentUser> {
  const user = await requireUser(options);
  if (!canApprove(user.role)) redirect("/akses-ditolak");
  return user;
}

async function requirePortal(portal: Portal): Promise<CurrentUser> {
  // Belum daftar MFA (mis. baru login lewat Login Sales): ke /mfa dulu, lalu kembali ke portal itu.
  const pending = await getCurrentUser();
  if (pending && !pending.mustChangePassword && pending.mustSetupMfa) redirect(`/mfa?lanjut=${portal}`);
  const user = await requireUser();
  if (!(await canUsePortal(prisma, portal, user))) redirect("/akses-ditolak");
  return user;
}

/** Portal Sales (2026-12-01): Admin atau karyawan aktif divisi Sales; selain itu "Akses ditolak". */
export const requireSalesPortal = () => requirePortal("sales");

/** Portal Engineer (2026-12-11): Admin atau karyawan aktif divisi Engineer. Ikut kunci jam malam Engineer (`requireUser`). */
export const requireEngineerPortal = () => requirePortal("engineer");

/** Wajib role ADMIN. Staf diarahkan ke halaman "Akses ditolak". */
export async function requireAdmin(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== "ADMIN") redirect("/akses-ditolak");
  return user;
}
