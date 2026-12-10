"use client";

import { AlertCircle } from "lucide-react";
import { type FieldErrors, type FieldValues, useFormContext } from "react-hook-form";

/** Nama baris untuk path bertingkat, mis. items.0.installments.1 → "Item 1 · Termin 2". */
const ROW_LABEL: Record<string, string> = { items: "Item", installments: "Termin", visits: "Kunjungan", lines: "Baris", quarters: "Kuartal" };

type Entry = { path: string; message: string };

/** Ratakan pohon error react-hook-form jadi daftar path + pesan (error akar array memakai path array-nya). */
function flatten(errors: FieldErrors<FieldValues>, prefix = ""): Entry[] {
  const entries: Entry[] = [];
  for (const [key, value] of Object.entries(errors ?? {})) {
    if (!value || typeof value !== "object") continue;
    const path = key === "root" ? prefix : prefix ? `${prefix}.${key}` : key;
    const node = value as { message?: unknown; type?: unknown; ref?: unknown };
    if (typeof node.message === "string" && node.message && ("type" in node || "ref" in node)) {
      entries.push({ path, message: node.message });
      if (key === "root") continue;
    }
    if (key !== "ref") entries.push(...flatten(value as FieldErrors<FieldValues>, path));
  }
  // Satu path cukup sekali.
  return entries.filter((entry, index) => entries.findIndex((other) => other.path === entry.path) === index);
}

/** Label field dari DOM (label[for], legend fieldset) — tanpa tanda wajib. */
function labelOf(path: string): string {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\*/g, "").trim();
  if (typeof document !== "undefined" && path) {
    const label = document.querySelector(`label[for="${CSS.escape(path)}"]`);
    if (label) return clean(label.textContent);
    const legend = document.getElementById(path)?.closest("fieldset")?.querySelector("legend");
    if (legend) return clean(legend.textContent);
  }
  return "";
}

/** "Item 2 · Termin 1 · Nominal" dari path + label. */
function describe(path: string): string {
  const segments = path.split(".");
  const parts: string[] = [];
  segments.forEach((segment, index) => {
    if (/^\d+$/.test(segment)) parts.push(`${ROW_LABEL[segments[index - 1]] ?? "Baris"} ${Number(segment) + 1}`);
  });
  const label = labelOf(path);
  if (label && !/^\d+$/.test(segments.at(-1) ?? "")) parts.push(label);
  return parts.join(" · ") || label;
}

function focusField(path: string) {
  const element = document.getElementById(path) ?? document.querySelector<HTMLElement>(`[name="${CSS.escape(path)}"]`);
  if (!element) return;
  element.scrollIntoView({ block: "center", behavior: "smooth" });
  element.focus({ preventScroll: true });
}

/**
 * Ringkasan isian yang belum diisi / belum benar setelah tombol simpan ditekan (2026-12-04, permintaan user: "kasih tahu
 * yang mana yang belum keisi"). Tiap baris bisa diklik untuk loncat ke isiannya. Dipakai di dalam `FormProvider`.
 */
export function FormErrorSummary({ title = "Masih ada isian yang belum lengkap:" }: { title?: string }) {
  const { formState } = useFormContext();
  if (formState.submitCount === 0) return null;
  const entries = flatten(formState.errors);
  if (entries.length === 0) return null;

  return (
    <div role="alert" className="flex gap-2.5 rounded-[14px] bg-red-soft px-4 py-3 text-sm text-red-deep">
      <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {entries.map((entry) => {
            const name = describe(entry.path);
            return (
              <li key={entry.path || entry.message}>
                <button type="button" onClick={() => focusField(entry.path)} className="cursor-pointer text-left hover:underline">
                  {name ? <span className="font-semibold">{name}</span> : null}
                  {name ? " — " : ""}
                  {entry.message}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
