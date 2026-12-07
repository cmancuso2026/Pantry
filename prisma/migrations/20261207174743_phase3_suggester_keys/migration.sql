/*
  Warnings:

  - You are about to drop the column `suggesterKeyHash` on the `Submission` table. All the data in the column will be lost.

*/
-- AlterTable
ALTER TABLE "Submission" DROP COLUMN "suggesterKeyHash",
ADD COLUMN     "suggesterKeyHashes" TEXT[];
