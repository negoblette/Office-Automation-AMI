import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser, homePathFor } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { canUseSalesPortal, isPortal } from "@/lib/services/portal";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Masuk" };

/** `callbackUrl` dari proxy bisa berupa URL lengkap; ambil path-nya saja (tetap di aplikasi ini). */
function toInternalPath(value: string | string[] | undefined): string | undefined {
  if (typeof value !== "string" || value === "") return undefined;
  try {
    const url = new URL(value, "http://internal.invalid");
    return `${url.pathname}${url.search}`;
  } catch {
    return undefined;
  }
}

const PORTAL_TEXT = {
  umum: { title: "Masuk ke akun Anda", description: "Absensi, reimburse, cuti, kesehatan, dan pengajuan lainnya." },
  sales: { title: "Login Sales", description: "Portal Sales — khusus karyawan divisi Sales dan Admin." },
} as const;

/**
 * Halaman login per portal (2026-12-01): Umum (default) → dashboard biasa; Sales (`?portal=sales`) → Portal Sales,
 * hanya divisi Sales & Admin (dicek saat login); Engineer belum tersedia. Satu path `/login` supaya tetap satu-satunya
 * halaman publik (`isPublicPath`) dan terkena batas login nginx.
 */
export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const { callbackUrl, pesan, portal: portalParam } = await searchParams;
  const portal = isPortal(portalParam) ? portalParam : undefined;

  // Sudah login (dan akun masih aktif) → langsung ke tujuan. Dicek di sini, bukan di proxy, supaya akun nonaktif dengan
  // token lama tidak berputar-putar.
  const user = await getCurrentUser();
  if (user) {
    const ready = !user.mustChangePassword && !user.mustSetupMfa;
    redirect(ready && portal === "sales" && (await canUseSalesPortal(prisma, user)) ? "/sales" : homePathFor(user));
  }

  const text = PORTAL_TEXT[portal ?? "umum"];
  return (
    <main className="flex flex-1 items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-base font-bold text-primary-foreground shadow-sm">
            OA
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Office Automation</h1>
            <p className="text-sm text-muted-foreground">PT Artha Mitra Interdata</p>
          </div>
        </div>

        <div className="overflow-hidden rounded-2xl bg-card shadow-card">
          <div className="p-6 sm:p-8">
            <div className="mb-6 space-y-1">
              {portal && <p className="text-xs font-bold tracking-widest text-primary uppercase">Portal {portal === "sales" ? "Sales" : ""}</p>}
              <h2 className="text-lg font-semibold text-foreground">{text.title}</h2>
              <p className="text-sm text-muted-foreground">{text.description}</p>
            </div>
            {pesan === "password-diganti" && (
              <p role="status" className="mb-5 rounded-lg bg-success-soft px-3 py-2.5 text-sm font-medium text-success">
                Password berhasil diganti. Silakan masuk dengan password baru.
              </p>
            )}
            <LoginForm key={portal ?? "umum"} callbackUrl={toInternalPath(callbackUrl)} portal={portal} />
          </div>

          {/* Pilihan portal (seperti "Login as Staff / Super Admin"): Umum default, Sales, Engineer menyusul. */}
          <nav aria-label="Pilih portal login" className="flex flex-col border-t border-border bg-muted/40 text-xs font-semibold tracking-wider uppercase">
            {portal && <PortalLink href="/login">Login Umum</PortalLink>}
            {portal !== "sales" && <PortalLink href="/login?portal=sales">Login sebagai Sales</PortalLink>}
            <span aria-disabled className="flex min-h-11 items-center justify-center gap-2 border-t border-border px-4 text-muted-foreground/60 first:border-t-0">
              Login sebagai Engineer
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] tracking-normal normal-case">segera hadir</span>
            </span>
          </nav>
        </div>

        <p className="mt-6 text-center text-xs text-muted-foreground">Lupa password? Hubungi Admin untuk reset.</p>
      </div>
    </main>
  );
}

function PortalLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="flex min-h-11 items-center justify-center border-t border-border px-4 text-muted-foreground first:border-t-0 hover:bg-muted hover:text-foreground"
    >
      {children}
    </Link>
  );
}
