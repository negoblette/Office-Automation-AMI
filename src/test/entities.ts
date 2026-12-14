// Entitas nyata per modul approval untuk test engine/email. Efek final (approval-effects.ts)
// meng-update tabel modul, jadi entityId harus menunjuk ke baris yang benar-benar ada.
import { randomUUID } from "node:crypto";
import type { ApprovalModule } from "@/generated/prisma/client";
import { testDb } from "./db";

/** Buat entitas minimal milik `requesterUserId` untuk modul; kembalikan id-nya. */
export async function createApprovalEntity(module: ApprovalModule, requesterUserId: string): Promise<string> {
  const user = await testDb.user.findUniqueOrThrow({ where: { id: requesterUserId }, include: { employee: true } });
  switch (module) {
    case "REIMBURSE": {
      const reimbursement = await testDb.reimbursement.create({
        data: { employeeId: user.employeeId!, division: user.employee!.division, number: `DRAFT-${randomUUID()}`, status: "PENDING" },
      });
      return reimbursement.id;
    }
    case "LEAVE": {
      const request = await testDb.leaveRequest.create({
        data: {
          number: `UJI-${randomUUID()}`,
          employeeId: user.employeeId!,
          startDate: new Date(),
          endDate: new Date(),
          workingDays: 1,
          deductDays: 1,
          reason: "uji",
          status: "PENDING",
        },
      });
      return request.id;
    }
    case "HEALTH": {
      const year = new Date().getFullYear();
      await testDb.healthPlafond.upsert({
        where: { employeeId_year: { employeeId: user.employeeId!, year } },
        create: { employeeId: user.employeeId!, year, annualAmount: 12_000_000n },
        update: {},
      });
      const category = await testDb.healthCategory.findFirstOrThrow();
      const claim = await testDb.healthClaim.create({
        data: {
          number: `UJI-${randomUUID()}`,
          employeeId: user.employeeId!,
          categoryId: category.id,
          claimDate: new Date(),
          amount: 100_000n,
          status: "PENDING",
        },
      });
      return claim.id;
    }
    case "EXPENSE": {
      const customer = await testDb.customer.upsert({ where: { name: "UJI Customer" }, create: { name: "UJI Customer" }, update: {} });
      const project = await testDb.project.upsert({
        where: { customerId_name: { customerId: customer.id, name: "UJI Project" } },
        create: { customerId: customer.id, name: "UJI Project", type: "RUNNING" },
        update: {},
      });
      const data = { number: `UJI-${randomUUID()}`, projectId: project.id, date: new Date(), description: "uji", amount: 100_000n, status: "PENDING" as const, createdById: requesterUserId };
      return (await testDb.projectExpense.create({ data: { ...data, paymentMethod: "PERSONAL" } })).id;
    }
    case "CERTIFICATE": {
      const certificate = await testDb.certificate.create({
        data: { employeeId: user.employeeId!, type: "PROFESSIONAL", name: "Sertifikat Uji", startDate: new Date(), endDate: new Date(Date.now() + 365 * 86_400_000) },
      });
      return certificate.id;
    }
    case "OVERTIME": {
      const at = new Date(Date.now() - 86_400_000 * Math.ceil(Math.random() * 300));
      const overtime = await testDb.overtime.create({
        data: { employeeId: user.employeeId!, date: at, clockIn: at, clockOut: new Date(at.getTime() + 3_600_000), activity: "uji", status: "PENDING" },
      });
      return overtime.id;
    }
    case "OVERTIME_REIMBURSE":
      throw new Error("OVERTIME_REIMBURSE hanya modul Approval Flow; pengajuannya modul REIMBURSE");
    case "OVERTIME_PLAN": {
      // Planning overtime (2026-11-30).
      const customer = await testDb.customer.upsert({ where: { name: "UJI Customer" }, create: { name: "UJI Customer" }, update: {} });
      const project = await testDb.project.upsert({
        where: { customerId_name: { customerId: customer.id, name: "UJI Project" } },
        create: { customerId: customer.id, name: "UJI Project", type: "RUNNING" },
        update: {},
      });
      const plan = await testDb.overtimePlan.create({
        data: {
          number: `UJI-${randomUUID()}`,
          employeeId: user.employeeId!,
          startDate: new Date(),
          endDate: new Date(),
          startTime: "19:00",
          endTime: "22:00",
          customerId: customer.id,
          projectId: project.id,
          activity: "uji",
        },
      });
      return plan.id;
    }
    case "ATTENDANCE_APPEAL": {
      const appeal = await testDb.attendanceAppeal.create({
        data: { number: `UJI-${randomUUID()}`, employeeId: user.employeeId!, date: new Date(Date.now() - 86_400_000 * Math.ceil(Math.random() * 300)), reason: "SICK", note: "uji" },
      });
      return appeal.id;
    }
    case "DEMO_LOAN": {
      const loan = await testDb.demoLoan.create({
        data: {
          number: `UJI-${randomUUID()}`,
          purpose: "POC",
          requesterId: requesterUserId,
          picId: user.employeeId!,
          unitOwner: "AMI",
          borrowerName: "PT Uji",
          contactName: "Kontak Uji",
          contactEmail: "kontak@uji.test",
          startDate: new Date(),
          dueDate: new Date(Date.now() + 30 * 86_400_000),
          submittedAt: new Date(),
        },
      });
      return loan.id;
    }
    case "DEMO_LOAN_EXTENSION": {
      // Perpanjangan (Tahap 16.4): peminjaman yang sedang dipinjam + perpanjangan 30 hari.
      const dueDate = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate() + 30));
      const loan = await testDb.demoLoan.create({
        data: {
          number: `UJI-${randomUUID()}`,
          status: "ON_LOAN",
          purpose: "POC",
          requesterId: requesterUserId,
          picId: user.employeeId!,
          unitOwner: "AMI",
          borrowerName: "PT Uji",
          contactName: "Kontak Uji",
          contactEmail: "kontak@uji.test",
          startDate: new Date(),
          dueDate,
          submittedAt: new Date(),
          deliveredAt: new Date(),
        },
      });
      const extension = await testDb.demoLoanExtension.create({
        data: { loanId: loan.id, requesterId: requesterUserId, previousDueDate: dueDate, newDueDate: new Date(dueDate.getTime() + 30 * 86_400_000), reason: "uji" },
      });
      return extension.id;
    }
    case "DEMO_LOAN_RETURN": {
      // Verifikasi Pengecekan Unit (2026-11-20): entityId = DemoLoan.id yang sedang RETURN_REVIEW.
      const loan = await testDb.demoLoan.create({
        data: {
          number: `UJI-${randomUUID()}`,
          status: "RETURN_REVIEW",
          purpose: "POC",
          requesterId: requesterUserId,
          picId: user.employeeId!,
          unitOwner: "AMI",
          borrowerName: "PT Uji",
          contactName: "Kontak Uji",
          contactEmail: "kontak@uji.test",
          startDate: new Date(),
          dueDate: new Date(Date.now() + 30 * 86_400_000),
          submittedAt: new Date(),
          deliveredAt: new Date(),
        },
      });
      return loan.id;
    }
    case "DEMO_LOAN_RELEASE": {
      // Verifikasi pengembalian sebagian (2026-12-08): peminjaman Perlu Tindak Lanjut + verifikasi berisi satu unit Baik.
      const loan = await testDb.demoLoan.create({
        data: {
          number: `UJI-${randomUUID()}`,
          status: "FOLLOW_UP",
          purpose: "POC",
          requesterId: requesterUserId,
          picId: user.employeeId!,
          unitOwner: "AMI",
          borrowerName: "PT Uji",
          contactName: "Kontak Uji",
          contactEmail: "kontak@uji.test",
          startDate: new Date(),
          dueDate: new Date(Date.now() + 30 * 86_400_000),
          submittedAt: new Date(),
          deliveredAt: new Date(),
          returnedAt: new Date(),
        },
      });
      const asset = await testDb.asset.create({ data: { deviceName: `Unit Uji ${randomUUID()}`, category: "DEMO_UNIT" } });
      const item = await testDb.demoLoanItem.create({ data: { loanId: loan.id, assetId: asset.id, deviceName: asset.deviceName, returnCondition: "GOOD" } });
      const release = await testDb.demoLoanRelease.create({ data: { loanId: loan.id, requesterId: requesterUserId, items: { create: [{ itemId: item.id }] } } });
      return release.id;
    }
    case "ENGINEER_JOB": {
      // Pemeriksaan pekerjaan engineer (2026-12-14): entityId = EngineerJob.id yang menunggu diperiksa (REVIEW).
      const customer = await testDb.customer.create({ data: { name: `PT Uji ${randomUUID()}` } });
      const opportunity = await testDb.salesOpportunity.create({
        data: { number: `UJI-${randomUUID()}`, name: "Uji", customerId: customer.id, ownerId: requesterUserId, createdById: requesterUserId, amount: 0n, expectedCloseDate: new Date() },
      });
      const job = await testDb.engineerJob.create({
        data: {
          number: `UJI-${randomUUID()}`,
          type: "INTRODUCE",
          status: "REVIEW",
          opportunityId: opportunity.id,
          need: "uji",
          requestedById: requesterUserId,
          conclusion: "uji",
          completedById: requesterUserId,
          submittedAt: new Date(),
          steps: { create: [{ sortOrder: 0, code: "PRESENTATION", status: "DONE", date: new Date() }] },
        },
      });
      return job.id;
    }
  }
}
