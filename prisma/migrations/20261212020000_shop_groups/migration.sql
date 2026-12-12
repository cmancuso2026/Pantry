-- Shopping groups (e.g. "Seasonings"): picked on the shopping list like a recipe.
-- AlterTable
ALTER TABLE "ShoppingList" ADD COLUMN     "groups" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "ShopGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "items" JSONB NOT NULL DEFAULT '[]',
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopGroup_pkey" PRIMARY KEY ("id")
);

