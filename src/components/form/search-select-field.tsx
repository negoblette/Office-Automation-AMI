"use client";

import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import { INPUT_CLASS } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { SelectOption } from "./select-field";

/**
 * Pilihan tunggal yang bisa dicari dengan mengetik (2026-12-21), untuk daftar panjang seperti customer & vendor. Beda dengan
 * `AutocompleteInput`: hanya pilihan di daftar yang bisa dipakai — teks yang tidak dipilih kembali ke pilihan terakhir saat
 * ditutup. Mengosongkan teks = tanpa pilihan (`null`). Keyboard: ↑/↓ memilih, Enter mengisi, Esc menutup.
 */
export function SearchSelectField({
  id,
  options,
  value,
  onChange,
  placeholder = "Ketik untuk mencari…",
  emptyText = "Tidak ditemukan",
  disabled,
  ...aria
}: {
  id: string;
  options: SelectOption[];
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  "aria-required"?: boolean;
}) {
  return (
    <Combobox.Root
      items={options}
      value={options.find((option) => option.value === value) ?? null}
      onValueChange={(option: SelectOption | null) => onChange(option?.value ?? null)}
      isItemEqualToValue={(a: SelectOption, b: SelectOption) => a.value === b.value}
      autoHighlight
      disabled={disabled}
    >
      <Combobox.InputGroup className="relative">
        <Combobox.Input
          id={id}
          placeholder={placeholder}
          // Nama yang sudah dipilih langsung tersorot, jadi mengetik langsung mencari yang lain.
          onFocus={(event) => event.currentTarget.select()}
          className={cn(INPUT_CLASS, "pr-11 text-ellipsis")}
          {...aria}
        />
        <Combobox.Trigger
          aria-label="Tampilkan pilihan"
          className="absolute inset-y-1 right-1 flex w-9 cursor-pointer items-center justify-center rounded-[10px] text-ink-3 transition-colors duration-200 outline-none hover:bg-panel hover:text-ink focus-visible:outline-2 focus-visible:outline-ink data-disabled:pointer-events-none data-popup-open:text-ink [&[data-popup-open]>svg]:rotate-180"
        >
          <ChevronDown className="size-4 transition-transform duration-200" aria-hidden />
        </Combobox.Trigger>
      </Combobox.InputGroup>
      <Combobox.Portal>
        <Combobox.Positioner sideOffset={6} className="isolate z-50 outline-none">
          <Combobox.Popup className="max-h-[min(var(--available-height),20rem)] w-(--anchor-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-[16px] bg-white p-1 text-ink shadow-(--elev-menu) transition-[opacity,transform] duration-150 outline-none data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0">
            <Combobox.Empty className="px-3 py-2.5 text-[13px] text-ink-3 empty:hidden">{emptyText}</Combobox.Empty>
            <Combobox.List>
              {(option: SelectOption) => (
                <Combobox.Item
                  key={option.value}
                  value={option}
                  className="flex min-h-10 cursor-default items-center gap-2.5 rounded-[10px] py-2 pr-2.5 pl-2.5 text-sm outline-none select-none data-highlighted:bg-panel data-selected:font-semibold"
                >
                  <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
                  <Combobox.ItemIndicator>
                    <Check className="size-4 shrink-0 text-brand" aria-hidden />
                  </Combobox.ItemIndicator>
                </Combobox.Item>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
