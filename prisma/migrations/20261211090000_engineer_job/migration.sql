-- 2026-12-11: Portal Engineer tahap 1 (presales) - pekerjaan engineer yang diminta Sales dari opportunity (Introduce, PoC, Tender).
-- Hanya tabel baru; data lama tidak berubah.

-- CreateEnum
CREATE TYPE "EngineerJobType" AS ENUM ('INTRODUCE', 'POC', 'TENDER');

-- CreateEnum
CREATE TYPE "EngineerJobStatus" AS ENUM ('REQUESTED', 'ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EngineerJobStepStatus" AS ENUM ('PENDING', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "PocResult" AS ENUM ('PASSED', 'FAILED');

-- CreateTable
CREATE TABLE "EngineerJob" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "type" "EngineerJobType" NOT NULL,
    "status" "EngineerJobStatus" NOT NULL DEFAULT 'REQUESTED',
    "opportunityId" TEXT NOT NULL,
    "need" TEXT NOT NULL,
    "targetDate" DATE,
    "requestedById" TEXT NOT NULL,
    "assignedById" TEXT,
    "conclusion" TEXT,
    "pocResult" "PocResult",
    "completedAt" TIMESTAMP(3),
    "completedById" TEXT,
    "cancelledAt" TIMESTAMP(3),
    "cancelledById" TEXT,
    "cancelReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EngineerJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngineerJobAssignee" (
    "jobId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EngineerJobAssignee_pkey" PRIMARY KEY ("jobId","userId")
);

-- CreateTable
CREATE TABLE "EngineerJobStep" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "code" TEXT NOT NULL,
    "status" "EngineerJobStepStatus" NOT NULL DEFAULT 'PENDING',
    "date" DATE,
    "note" TEXT,
    "fileKey" TEXT,
    "fileName" TEXT,
    "filledById" TEXT,
    "filledAt" TIMESTAMP(3),

    CONSTRAINT "EngineerJobStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EngineerJob_number_key" ON "EngineerJob"("number");

-- CreateIndex
CREATE INDEX "EngineerJob_opportunityId_idx" ON "EngineerJob"("opportunityId");

-- CreateIndex
CREATE INDEX "EngineerJob_status_createdAt_idx" ON "EngineerJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "EngineerJobAssignee_userId_idx" ON "EngineerJobAssignee"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EngineerJobStep_fileKey_key" ON "EngineerJobStep"("fileKey");

-- CreateIndex
CREATE UNIQUE INDEX "EngineerJobStep_jobId_code_key" ON "EngineerJobStep"("jobId", "code");

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_completedById_fkey" FOREIGN KEY ("completedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJob" ADD CONSTRAINT "EngineerJob_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJobAssignee" ADD CONSTRAINT "EngineerJobAssignee_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "EngineerJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJobAssignee" ADD CONSTRAINT "EngineerJobAssignee_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJobStep" ADD CONSTRAINT "EngineerJobStep_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "EngineerJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EngineerJobStep" ADD CONSTRAINT "EngineerJobStep_filledById_fkey" FOREIGN KEY ("filledById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

