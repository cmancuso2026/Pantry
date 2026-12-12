-- Phase 5: Gmail connection, receipt emails, receipts and their lines, item names/categories.
-- CreateEnum
CREATE TYPE "ReceiptEmailStatus" AS ENUM ('Imported', 'Duplicate', 'NotReceipt', 'Failed');

-- CreateTable
CREATE TABLE "GmailConnection" (
    "id" TEXT NOT NULL DEFAULT 'owner',
    "email" TEXT NOT NULL,
    "refreshToken" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "connectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "fullSyncDone" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "GmailConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptEmail" (
    "id" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "fromAddr" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "status" "ReceiptEmailStatus" NOT NULL,
    "reason" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "receiptId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReceiptEmail_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Receipt" (
    "id" TEXT NOT NULL,
    "store" TEXT NOT NULL,
    "storeName" TEXT NOT NULL,
    "location" TEXT,
    "purchasedAt" TIMESTAMP(3),
    "purchasedAtText" TEXT,
    "subtotalCents" INTEGER,
    "taxCents" INTEGER,
    "totalCents" INTEGER,
    "savingsCents" INTEGER,
    "flags" TEXT[],
    "engine" TEXT NOT NULL,
    "fingerprint" TEXT,
    "messageId" TEXT,
    "via" TEXT NOT NULL,
    "rawText" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Receipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReceiptLine" (
    "id" TEXT NOT NULL,
    "receiptId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "printed" TEXT[],
    "qty" DECIMAL(65,30),
    "weight" DECIMAL(65,30),
    "unit" TEXT,
    "unitPriceCents" INTEGER,
    "deal" TEXT,
    "priceCents" INTEGER,
    "savingsCents" INTEGER,
    "taxFlag" TEXT,
    "itemKey" TEXT NOT NULL,
    "flags" TEXT[],

    CONSTRAINT "ReceiptLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ItemInfo" (
    "key" TEXT NOT NULL,
    "store" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "name" TEXT,
    "category" TEXT,
    "detail" TEXT,
    "source" TEXT NOT NULL DEFAULT 'none',
    "model" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemInfo_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_fingerprint_key" ON "Receipt"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "Receipt_messageId_key" ON "Receipt"("messageId");

-- CreateIndex
CREATE INDEX "Receipt_purchasedAt_idx" ON "Receipt"("purchasedAt");

-- CreateIndex
CREATE INDEX "ReceiptLine_receiptId_position_idx" ON "ReceiptLine"("receiptId", "position");

-- CreateIndex
CREATE INDEX "ReceiptLine_itemKey_idx" ON "ReceiptLine"("itemKey");

-- CreateIndex
CREATE INDEX "ItemInfo_source_idx" ON "ItemInfo"("source");

-- AddForeignKey
ALTER TABLE "ReceiptLine" ADD CONSTRAINT "ReceiptLine_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "Receipt"("id") ON DELETE CASCADE ON UPDATE CASCADE;

