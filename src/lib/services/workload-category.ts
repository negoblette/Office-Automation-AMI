// Kategori Workload (Tahap 2, 2026-12-17), diatur Admin di Setting → Engineer. Kategori tidak disimpan per agenda: halaman
// Workload mencocokkan setiap agenda saat dibuka (`categorize` di lib/workload.ts), jadi perubahan langsung berlaku.
import type { PrismaClient, WorkloadCategory } from "@/generated/prisma/client";
import type { WorkloadCategoryInput } from "@/lib/validators/workload";
import { logAudit } from "./audit";
import { ServiceError } from "./errors";

export const MAX_WORKLOAD_CATEGORIES = 30;

/** Urutan pencocokan: urutan terkecil dulu, lalu nama. */
export async function listWorkloadCategories(db: PrismaClient) {
  return db.workloadCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
}

const auditView = (category: WorkloadCategory) => ({ name: category.name, keywords: category.keywords, colorIds: category.colorIds, sortOrder: category.sortOrder });

/** Tambah (`id` null) atau ubah kategori. Nama tidak boleh sama (tanpa beda huruf besar/kecil). */
export async function saveWorkloadCategory(db: PrismaClient, actorId: string, id: string | null, input: WorkloadCategoryInput): Promise<WorkloadCategory> {
  return db.$transaction(async (tx) => {
    const before = id ? await tx.workloadCategory.findUnique({ where: { id } }) : null;
    if (id && !before) throw new ServiceError("Kategori tidak ditemukan");
    const same = await tx.workloadCategory.findFirst({ where: { name: { equals: input.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { id: true } });
    if (same) throw new ServiceError("Nama kategori sudah dipakai", "name");
    if (!id && (await tx.workloadCategory.count()) >= MAX_WORKLOAD_CATEGORIES) throw new ServiceError(`Maksimal ${MAX_WORKLOAD_CATEGORIES} kategori`);

    const data = { name: input.name, keywords: input.keywords, colorIds: input.colorIds, sortOrder: input.sortOrder };
    const saved = id ? await tx.workloadCategory.update({ where: { id }, data }) : await tx.workloadCategory.create({ data });
    await logAudit(tx, {
      actorId,
      action: id ? "UPDATE" : "CREATE",
      entity: "WorkloadCategory",
      entityId: saved.id,
      before: before ? auditView(before) : null,
      after: auditView(saved),
    });
    return saved;
  });
}

/** Hapus kategori (agenda yang tadinya masuk kategori ini pindah ke kategori lain yang cocok, atau Tanpa kategori). */
export async function deleteWorkloadCategory(db: PrismaClient, actorId: string, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    const before = await tx.workloadCategory.findUnique({ where: { id } });
    if (!before) throw new ServiceError("Kategori tidak ditemukan");
    await tx.workloadCategory.delete({ where: { id } });
    await logAudit(tx, { actorId, action: "DELETE", entity: "WorkloadCategory", entityId: id, before: auditView(before) });
  });
}
