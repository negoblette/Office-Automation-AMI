-- 2026-12-01 (Portal Sales Tahap 3): Opportunity — item (qty x harga), termin pembayaran per tahun/kuartal, stage dengan
-- probabilitas, status Pending/Win/Lost, dan riwayat stage. Data lama tidak berubah.

-- CreateEnum
CREATE TYPE "SalesStage" AS ENUM ('PROSPECT', 'QUALIFICATION', 'PRESENTATION', 'PROPOSAL', 'NEGOTIATION');

-- CreateEnum
CREATE TYPE "SalesOpportunityStatus" AS ENUM ('PENDING', 'WON', 'LOST');

-- CreateTable
CREATE TABLE "SalesOpportunity" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "contactId" TEXT,
    "ownerId" TEXT NOT NULL,
    "stage" "SalesStage" NOT NULL DEFAULT 'PROSPECT',
    "status" "SalesOpportunityStatus" NOT NULL DEFAULT 'PENDING',
    "amount" BIGINT NOT NULL,
    "expectedCloseDate" DATE NOT NULL,
    "closedDate" DATE,
    "lostReason" TEXT,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SalesOpportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesOpportunityItem" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPrice" BIGINT NOT NULL,

    CONSTRAINT "SalesOpportunityItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesPaymentTerm" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "quarter" INTEGER,
    "amount" BIGINT NOT NULL,
    "note" TEXT,

    CONSTRAINT "SalesPaymentTerm_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesOpportunityHistory" (
    "id" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "stage" "SalesStage" NOT NULL,
    "status" "SalesOpportunityStatus" NOT NULL,
    "amount" BIGINT NOT NULL,
    "note" TEXT,
    "changedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SalesOpportunityHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SalesOpportunity_number_key" ON "SalesOpportunity"("number");

-- CreateIndex
CREATE INDEX "SalesOpportunity_ownerId_deletedAt_idx" ON "SalesOpportunity"("ownerId", "deletedAt");

-- CreateIndex
CREATE INDEX "SalesOpportunity_status_closedDate_idx" ON "SalesOpportunity"("status", "closedDate");

-- CreateIndex
CREATE INDEX "SalesOpportunity_customerId_idx" ON "SalesOpportunity"("customerId");

-- CreateIndex
CREATE INDEX "SalesOpportunity_contactId_idx" ON "SalesOpportunity"("contactId");

-- CreateIndex
CREATE INDEX "SalesOpportunityItem_opportunityId_idx" ON "SalesOpportunityItem"("opportunityId");

-- CreateIndex
CREATE INDEX "SalesPaymentTerm_opportunityId_idx" ON "SalesPaymentTerm"("opportunityId");

-- CreateIndex
CREATE INDEX "SalesOpportunityHistory_opportunityId_createdAt_idx" ON "SalesOpportunityHistory"("opportunityId", "createdAt");

-- AddForeignKey
ALTER TABLE "SalesOpportunity" ADD CONSTRAINT "SalesOpportunity_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunity" ADD CONSTRAINT "SalesOpportunity_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "SalesContact"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunity" ADD CONSTRAINT "SalesOpportunity_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunity" ADD CONSTRAINT "SalesOpportunity_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunityItem" ADD CONSTRAINT "SalesOpportunityItem_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesPaymentTerm" ADD CONSTRAINT "SalesPaymentTerm_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunityHistory" ADD CONSTRAINT "SalesOpportunityHistory_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesOpportunityHistory" ADD CONSTRAINT "SalesOpportunityHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

