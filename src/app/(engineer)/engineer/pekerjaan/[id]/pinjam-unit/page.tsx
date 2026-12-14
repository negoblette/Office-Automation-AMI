import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { LoanForm } from "@/app/(main)/inventory/peminjaman/loan-form";
import { PageHeader } from "@/components/shared/page-header";
import { requireEngineerPortal } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { ENGINEER_JOB_TYPE_LABEL } from "@/lib/engineer";
import { inventoryEnabled } from "@/lib/features";
import { getLoanFormOptions } from "@/lib/services/demo-loan-queries";
import { getJobLoanDefaults } from "@/lib/services/engineer-loan";
import { submitJobLoanAction } from "../../../actions";

export const metadata: Metadata = { title: "Pinjam Unit Demo" };

/** Form peminjaman Inventaris yang dibuka dari pekerjaan PoC / Tender, sebagian isiannya sudah terisi (2026-12-11). */
export default async function JobLoanPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireEngineerPortal();
  const { id } = await params;
  const defaults = inventoryEnabled(user) ? await getJobLoanDefaults(prisma, user, id) : null;
  if (!defaults) notFound();
  const options = await getLoanFormOptions(prisma);
  const { job, picId, ...values } = defaults;
  const jobHref = `/engineer/pekerjaan/${job.id}`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Pinjam Unit Demo"
        description={`Untuk ${ENGINEER_JOB_TYPE_LABEL[job.type]} ${job.number}, kegunaan POC.`}
        breadcrumbs={[
          { label: "Portal Engineer", href: "/engineer" },
          { label: "Pekerjaan", href: "/engineer/pekerjaan" },
          { label: job.number, href: jobHref },
          { label: "Pinjam Unit Demo" },
        ]}
      />
      <LoanForm
        loanId={null}
        draftKey={`loan:v2:${user.id}:pekerjaan:${job.id}`}
        options={options}
        poc={{ submit: submitJobLoanAction.bind(null, job.id), returnHref: jobHref }}
        defaultValues={{
          ...values,
          purpose: "POC",
          purposeDetail: "",
          assetIds: [],
          picId: options.pics.some((option) => option.value === picId) ? picId : "",
          remarks: "",
        }}
      />
    </div>
  );
}
