-- Phase 4: quick-add items (replacing HouseholdItem, data carried over) and the shared shopping list.

-- CreateTable
CREATE TABLE "ShopItem" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "section" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShopItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ShopItem_key_key" ON "ShopItem"("key");

-- Carry the household items over unchanged: same id, name, order and date; group → section "hh:<group>".
INSERT INTO "ShopItem" ("id", "name", "key", "section", "position", "createdAt")
SELECT "id", "name", lower(btrim("name")), 'hh:' || "group", "position", "createdAt"
FROM "HouseholdItem"
ON CONFLICT ("key") DO NOTHING;

-- DropTable
DROP TABLE "HouseholdItem";

-- CreateTable
CREATE TABLE "ShoppingList" (
    "id" TEXT NOT NULL DEFAULT 'household',
    "recipes" JSONB NOT NULL DEFAULT '[]',
    "items" JSONB NOT NULL DEFAULT '[]',
    "checked" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingList_pkey" PRIMARY KEY ("id")
);
