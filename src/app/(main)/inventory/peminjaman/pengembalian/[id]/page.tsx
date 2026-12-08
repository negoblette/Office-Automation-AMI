import { notFound, redirect } from "next/navigation";
import { requireInventory } from "@/lib/auth/inventory";
import { prisma } from "@/lib/db";
import { loanIdOfRelease } from "@/lib/services/demo-loan-release";

/**
 * Link verifikasi pengembalian sebagian (email approval, lonceng, Approval Center — 2026-12-08) → halaman detail
 * peminjamannya, tempat verifikasi ditampilkan & diputuskan. Akses sama dengan halaman peminjaman (user Inventaris).
 */
export default async function LoanReleaseRedirectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireInventory("view");
  const { id } = await params;
  const loanId = await loanIdOfRelease(prisma, id);
  if (!loanId) notFound();
  redirect(`/inventory/peminjaman/${loanId}#pengembalian-sebagian`);
}
