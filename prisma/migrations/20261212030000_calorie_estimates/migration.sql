-- AI calorie estimates per serving, stored apart from recipes.
-- CreateTable
CREATE TABLE "CalorieEstimate" (
    "recipeId" TEXT NOT NULL,
    "caloriesPerServing" INTEGER NOT NULL,
    "basis" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalorieEstimate_pkey" PRIMARY KEY ("recipeId")
);

