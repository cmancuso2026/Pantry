-- Pantry staples: items Cole likely has at home, left off the list unless shown.
ALTER TABLE "ShoppingList" ADD COLUMN "showStaples" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "staples" JSONB;
