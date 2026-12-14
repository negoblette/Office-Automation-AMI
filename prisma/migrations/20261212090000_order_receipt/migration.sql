-- 2026-12-11: penerimaan barang pesanan customer (Operational) dan jadwal + timer Implementation. Hanya menambah tabel & kolom; data lama tidak berubah.

-- AlterTable
ALTER TABLE "EngineerJob" ADD COLUMN     "dueDate" DATE;

-- AlterTable
ALTER TABLE "EngineerJobStep" ADD COLUMN     "plannedDate" DATE;

-- CreateTable
CREATE TABLE "OrderReceipt" (
    "id" TEXT NOT NULL,
    "hafNumber" TEXT NOT NULL,
    "opportunityId" TEXT NOT NULL,
    "ownership" "AssetOwnership" NOT NULL,
    "ownerName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "receivedDate" DATE NOT NULL,
    "picId" TEXT NOT NULL,
    "senderName" TEXT,
    "receiverId" TEXT NOT NULL,
    "note" TEXT,
    "complete" BOOLEAN NOT NULL DEFAULT false,
    "preparedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "OrderReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderReceiptItem" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "deviceName" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "serials" TEXT[],
    "condition" "ReturnCondition" NOT NULL DEFAULT 'GOOD',
    "note" TEXT,

    CONSTRAINT "OrderReceiptItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderReceipt_hafNumber_key" ON "OrderReceipt"("hafNumber");

-- CreateIndex
CREATE INDEX "OrderReceipt_opportunityId_idx" ON "OrderReceipt"("opportunityId");

-- CreateIndex
CREATE INDEX "OrderReceiptItem_receiptId_idx" ON "OrderReceiptItem"("receiptId");

-- AddForeignKey
ALTER TABLE "OrderReceipt" ADD CONSTRAINT "OrderReceipt_opportunityId_fkey" FOREIGN KEY ("opportunityId") REFERENCES "SalesOpportunity"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReceipt" ADD CONSTRAINT "OrderReceipt_picId_fkey" FOREIGN KEY ("picId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReceipt" ADD CONSTRAINT "OrderReceipt_receiverId_fkey" FOREIGN KEY ("receiverId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReceipt" ADD CONSTRAINT "OrderReceipt_preparedById_fkey" FOREIGN KEY ("preparedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderReceiptItem" ADD CONSTRAINT "OrderReceiptItem_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "OrderReceipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

