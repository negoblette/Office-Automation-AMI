// Barang pesanan customer (2026-12-11): aturan kecil yang dipakai server & tampilan Inventaris dan Portal Engineer.
import type { SalesItemCategory } from "@/generated/prisma/enums";

/** Barang fisik dalam opportunity; lisensi, garansi & jasa tidak diterima Operational. */
export const PHYSICAL_ITEM_CATEGORIES = ["HARDWARE", "OTHER"] as const satisfies readonly SalesItemCategory[];

export const isPhysicalItem = (category: SalesItemCategory): boolean => (PHYSICAL_ITEM_CATEGORIES as readonly SalesItemCategory[]).includes(category);

type ReceivedItem = { deviceName: string; quantity: number };

const nameKey = (name: string) => name.trim().toLowerCase();

/**
 * Cocokkan yang dipesan dengan yang sudah datang lewat namanya (tanpa beda huruf besar / kecil). Nama yang dipesan di beberapa
 * baris diisi berurutan, kelebihannya masuk baris terakhir. `extra` = barang datang yang namanya tidak ada di pesanan.
 */
export function matchOrderItems<T extends { description: string; quantity: number }>(ordered: readonly T[], receivedItems: readonly ReceivedItem[]) {
  const arrived = new Map<string, ReceivedItem>();
  for (const item of receivedItems) {
    const key = nameKey(item.deviceName);
    arrived.set(key, { deviceName: item.deviceName, quantity: (arrived.get(key)?.quantity ?? 0) + item.quantity });
  }
  const rows = ordered.map((item, index) => {
    const key = nameKey(item.description);
    const entry = arrived.get(key);
    if (!entry) return { ...item, received: 0 };
    const isLast = !ordered.slice(index + 1).some((other) => nameKey(other.description) === key);
    const received = isLast ? entry.quantity : Math.min(entry.quantity, item.quantity);
    arrived.set(key, { ...entry, quantity: entry.quantity - received });
    return { ...item, received };
  });
  return { rows, extra: [...arrived.values()].filter((item) => item.quantity > 0) };
}
