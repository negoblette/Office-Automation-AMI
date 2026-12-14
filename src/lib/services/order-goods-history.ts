// Riwayat barang pesanan (permintaan user 2026-12-11): diterima, ditandai lengkap, dijadwalkan, dikirim, dipasang, beserta
// pelakunya. Sumbernya AuditLog, sama dengan riwayat unit (`asset-history.ts`), jadi perubahan yang dibatalkan pun terlihat.
// Penerimaan yang dihapus Admin tidak ikut: pemanggil hanya memberi id penerimaan yang masih ada.
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { engineerStepDefinition } from "@/lib/engineer";
import { formatDate } from "@/lib/format";

type Db = Prisma.TransactionClient | PrismaClient;
type Json = Record<string, unknown>;

const obj = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {});
const str = (value: unknown) => (typeof value === "string" && value !== "" ? value : null);
const dateText = (value: unknown) => (str(value) ? formatDate(value as string, "short") : null);
const join = (...parts: (string | null | false)[]) => parts.filter(Boolean).join(", ");

const GOODS_STEPS = ["ARRIVAL", "DELIVERY", "INSTALLATION"];

/** Asal catatan riwayat, supaya riwayat gabungan per opportunity tidak menampilkan kejadian yang sama dua kali. */
export type GoodsHistorySource = "receipt" | "schedule" | "skip" | "ARRIVAL" | "DELIVERY" | "INSTALLATION";
const stepLabel = (code: string) => engineerStepDefinition("IMPLEMENTATION", code).label;

/** "menerima Switch ×2, Router ×1 (lengkap)" */
function receiptText(after: Json): string {
  const items = (Array.isArray(after.items) ? after.items : []).map(obj).map((item) => `${str(item.deviceName) ?? "barang"} ×${Number(item.quantity).toLocaleString("id-ID")}`);
  return `menerima ${items.join(", ")} (${after.complete ? "lengkap" : "baru sebagian"})`;
}

/** Perubahan status langkah; `null` = tidak perlu tampil (mis. hanya catatannya yang diubah). */
function stepText(code: string, before: Json, after: Json): string | null {
  if (before.status === after.status) return null;
  if (after.status === "PENDING" && before.status === "SKIPPED") return `tidak jadi melewati ${stepLabel(code)}`;
  // Kedatangan sudah tercatat dari penerimaannya.
  if (code === "ARRIVAL") return null;
  if (after.status === "SKIPPED") return `melewati ${stepLabel(code)}`;
  if (code === "DELIVERY") {
    if (after.status !== "DONE") return "membatalkan pengiriman";
    const note = str(after.note);
    return `menandai barang dikirim ${join(dateText(after.date), dateText(after.dueDate) && `batas selesai ${dateText(after.dueDate)}`)}${note ? `. Catatan: ${note}` : ""}`;
  }
  return after.status === "DONE" ? `menyelesaikan pemasangan ${dateText(after.date) ?? ""}`.trim() : "menandai pemasangan belum selesai";
}

/** Jadwal kirim / pasang yang diatur atau digeser, dan langkah barang yang dilewati. */
function jobText(before: Json, after: Json): string | null {
  if (Array.isArray(after.skippedSteps)) {
    const skipped = after.skippedSteps.filter((code): code is string => GOODS_STEPS.includes(code as string));
    return skipped.length ? `melewati ${skipped.map(stepLabel).join(", ")}` : null;
  }
  const changed = (["deliveryPlan", "installPlan"] as const).filter((key) => str(after[key]) && after[key] !== before[key]);
  if (changed.length === 0) return null;
  const verb = changed.some((key) => str(before[key])) ? "mengubah" : "mengatur";
  return `${verb} jadwal ${join(...changed.map((key) => `${key === "deliveryPlan" ? "kirim" : "pasang"} ${dateText(after[key])}`))}`;
}

/** Riwayat barang satu pesanan, terbaru dulu. Hak lihat pesanan / pekerjaannya sudah dicek pemanggil. */
export async function orderGoodsHistory(db: Db, source: { receiptIds: string[]; jobs: { id: string; steps: { id: string; code: string }[] }[] }) {
  const stepCode = new Map(source.jobs.flatMap((job) => job.steps).filter((step) => GOODS_STEPS.includes(step.code)).map((step) => [step.id, step.code]));
  const logs = await db.auditLog.findMany({
    where: {
      action: { in: ["CREATE", "UPDATE"] },
      OR: [
        { entity: "OrderReceipt", entityId: { in: source.receiptIds } },
        { entity: "EngineerJobStep", entityId: { in: [...stepCode.keys()] } },
        { entity: "EngineerJob", entityId: { in: source.jobs.map((job) => job.id) } },
      ],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, action: true, entity: true, entityId: true, before: true, after: true, createdAt: true, user: { select: { email: true, employee: { select: { fullName: true } } } } },
  });
  return logs.flatMap((log) => {
    const [before, after] = [obj(log.before), obj(log.after)];
    const text =
      log.entity === "EngineerJobStep"
        ? stepText(stepCode.get(log.entityId)!, before, after)
        : log.entity === "EngineerJob"
          ? jobText(before, after)
          : log.action === "CREATE"
            ? receiptText(after)
            : `menandai pesanan ${after.complete ? "lengkap" : "belum lengkap"}`;
    const source: GoodsHistorySource =
      log.entity === "EngineerJobStep" ? (stepCode.get(log.entityId) as GoodsHistorySource) : log.entity === "EngineerJob" ? (Array.isArray(after.skippedSteps) ? "skip" : "schedule") : "receipt";
    return text ? [{ key: log.id, at: log.createdAt, actor: log.user ? (log.user.employee?.fullName ?? log.user.email) : null, text, tone: "default" as const, source }] : [];
  });
}
