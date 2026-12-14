"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { signIn } from "@/lib/auth";
import { isPortal, type Portal, PORTAL_HOME } from "@/lib/services/portal";
import { loginSchema } from "@/lib/validators/auth";

/** `mfa` = password benar, form perlu menampilkan kolom kode MFA (langkah kedua). */
export type LoginResult = { error?: string; mfa?: boolean };

/** Hanya path internal (`/…`, bukan `//…`) yang boleh dipakai sebagai tujuan setelah login. */
function safeRedirectPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) {
    return "/dashboard";
  }
  return value;
}

/** Tujuan setelah login: portal → halaman awalnya (atau halaman di portal itu yang diminta); Umum → callbackUrl / dashboard. */
function redirectAfterLogin(portal: Portal | undefined, callbackUrl: unknown): string {
  const path = safeRedirectPath(callbackUrl);
  if (!portal) return path;
  const home = PORTAL_HOME[portal];
  return path === home || path.startsWith(`${home}/`) ? path : home;
}

/** `portal` (2026-12-01): "sales" = Login Sales, "engineer" = Login Engineer; kosong = login Umum (default). */
export async function loginAction(input: unknown, callbackUrl?: string, portal?: string): Promise<LoginResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Data login tidak valid" };
  }
  const chosenPortal = isPortal(portal) ? portal : undefined;

  try {
    await signIn("credentials", {
      email: parsed.data.email,
      password: parsed.data.password,
      code: parsed.data.code ?? "",
      portal: chosenPortal ?? "",
      redirectTo: redirectAfterLogin(chosenPortal, callbackUrl),
    });
  } catch (error) {
    if (error instanceof AuthError) {
      if (error.type === "CredentialsSignin") {
        const code = error instanceof CredentialsSignin ? error.code : undefined;
        if (code === "inactive") return { error: "Akun Anda nonaktif. Hubungi Admin." };
        if (code === "mfa_required") return { mfa: true };
        if (code === "mfa_invalid") return { mfa: true, error: "Kode verifikasi salah atau sudah dipakai. Coba kode berikutnya." };
        if (code === "rate_limited") return { error: "Terlalu banyak percobaan login gagal. Coba lagi dalam 15 menit." };
        if (code === "portal_denied") {
          return { error: `Akun Anda bukan divisi ${chosenPortal === "engineer" ? "Engineer" : "Sales"}. Silakan masuk lewat Login Umum.` };
        }
        return { error: "Email atau password salah" };
      }
      return { error: "Terjadi kesalahan saat login. Silakan coba lagi." };
    }
    // Redirect setelah login sukses dilempar sebagai error — teruskan.
    throw error;
  }

  return {};
}
