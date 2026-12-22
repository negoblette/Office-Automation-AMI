// Perusahaan sendiri (PT Artha Mitra Interdata) sebagai vendor item Services Internal — dipakai opportunity & Database Item.
import type { CompanyRole, Prisma } from "@/generated/prisma/client";
import { AMI_COMPANY_NAME, SUPPLIER_ROLES } from "@/lib/sales";

/** Services Internal: vendornya selalu perusahaan sendiri dan tidak bisa diganti (2026-12-21). */
export const isInternalService = (item: { category: string; serviceProvider: string | null }) => item.category === "SERVICE" && item.serviceProvider === "LOCAL_AMI";

/**
 * Id PT Artha Mitra Interdata di master Customer, dicari tanpa membedakan huruf besar/kecil (yang aktif lebih dulu). Belum ada
 * → dibuat berlabel Vendor; sudah dihapus → dipulihkan; belum berlabel pemasok → diberi label Vendor.
 */
export async function amiVendorId(tx: Prisma.TransactionClient): Promise<string> {
  const found = await tx.customer.findFirst({
    where: { name: { contains: "artha mitra interdata", mode: "insensitive" } },
    orderBy: [{ deletedAt: { sort: "desc", nulls: "first" } }, { createdAt: "asc" }],
    select: { id: true, roles: true, deletedAt: true },
  });
  if (!found) return (await tx.customer.create({ data: { name: AMI_COMPANY_NAME, roles: ["VENDOR"] }, select: { id: true } })).id;
  const supplier = found.roles.some((role) => (SUPPLIER_ROLES as readonly CompanyRole[]).includes(role));
  if (found.deletedAt || !supplier) {
    await tx.customer.update({ where: { id: found.id }, data: { deletedAt: null, ...(supplier ? {} : { roles: { push: "VENDOR" } }) } });
  }
  return found.id;
}
