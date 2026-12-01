"use client";

import { Eye, EyeOff } from "lucide-react";
import { createContext, useContext, useState } from "react";
import { formatRupiah } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * Nominal yang disembunyikan sampai pengguna menekan ikon mata (2026-12-01: angka plafon kesehatan).
 * Hanya penyamaran tampilan (layar terlihat orang lain / share screen), bukan pengamanan: angkanya tetap dikirim ke
 * browser pemilik data. Setiap halaman dibuka, nominal kembali tersembunyi (status tidak disimpan).
 */
type Visibility = { visible: boolean; toggle: () => void };

const VisibilityContext = createContext<Visibility | null>(null);

/** Satu area (kartu/dialog): semua <SensitiveAmount> di dalamnya tampil/sembunyi bersama lewat satu tombol. */
export function AmountVisibilityProvider({ children }: { children: React.ReactNode }) {
  const [visible, setVisible] = useState(false);
  return (
    <VisibilityContext.Provider value={{ visible, toggle: () => setVisible((current) => !current) }}>
      {children}
    </VisibilityContext.Provider>
  );
}

function useVisibility(): Visibility {
  const context = useContext(VisibilityContext);
  if (!context) throw new Error("SensitiveAmount & AmountVisibilityToggle wajib di dalam AmountVisibilityProvider");
  return context;
}

/** Rupiah yang tampil "Rp ••••••" selama disembunyikan. Pembaca layar membaca "disembunyikan". */
export function SensitiveAmount({ value }: { value: number }) {
  const { visible } = useVisibility();
  if (visible) return <>{formatRupiah(value)}</>;
  return (
    <>
      <span aria-hidden>Rp ••••••</span>
      <span className="sr-only">disembunyikan</span>
    </>
  );
}

/** Tombol ikon mata. Label tetap, statusnya lewat aria-pressed (pola sama dengan PasswordInput). */
export function AmountVisibilityToggle({ label = "Tampilkan nominal", className }: { label?: string; className?: string }) {
  const { visible, toggle } = useVisibility();
  const Icon = visible ? EyeOff : Eye;
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={visible}
      onClick={toggle}
      className={cn(
        "inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[12px] text-ink-3 transition-colors duration-200 hover:text-ink focus-visible:outline-2 focus-visible:outline-ink",
        className,
      )}
    >
      <Icon className="size-[18px]" aria-hidden />
    </button>
  );
}
