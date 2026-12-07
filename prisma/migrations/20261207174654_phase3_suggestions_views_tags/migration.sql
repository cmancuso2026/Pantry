-- CreateEnum
CREATE TYPE "Layout" AS ENUM ('flip', 'cook', 'gallery', 'list', 'print');

-- AlterTable
ALTER TABLE "Submission" ADD COLUMN     "baseRevisionId" TEXT,
ADD COLUMN     "ipHash" TEXT,
ADD COLUMN     "sentAt" TIMESTAMP(3),
ADD COLUMN     "submitterNote" TEXT,
ADD COLUMN     "suggesterKeyHash" TEXT;

-- CreateTable
CREATE TABLE "Tag" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "Tag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeTag" (
    "recipeId" TEXT NOT NULL,
    "tagId" TEXT NOT NULL,

    CONSTRAINT "RecipeTag_pkey" PRIMARY KEY ("recipeId","tagId")
);

-- CreateTable
CREATE TABLE "DisplayView" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "layout" "Layout" NOT NULL,
    "filter" JSONB NOT NULL,
    "sort" TEXT NOT NULL DEFAULT 'collection',
    "options" JSONB NOT NULL,
    "accent" TEXT,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DisplayView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "RecipeTag_tagId_idx" ON "RecipeTag"("tagId");

-- CreateIndex
CREATE UNIQUE INDEX "DisplayView_slug_key" ON "DisplayView"("slug");

-- CreateIndex
CREATE INDEX "Submission_ipHash_createdAt_idx" ON "Submission"("ipHash", "createdAt");

-- AddForeignKey
ALTER TABLE "RecipeTag" ADD CONSTRAINT "RecipeTag_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeTag" ADD CONSTRAINT "RecipeTag_tagId_fkey" FOREIGN KEY ("tagId") REFERENCES "Tag"("id") ON DELETE CASCADE ON UPDATE CASCADE;
