import { z } from "zod";

/**
 * The structured recipe shape used everywhere: prisma/seed/recipes.json,
 * RecipeRevision snapshots, the client, and (later) AI extraction output.
 * Mirrors SPEC §4. `serves`, `time`, `extra`, `unit` are strings on purpose.
 */
export const ShoppingLineSchema = z.object({
  storeCategory: z.string().min(1),
  item: z.string().min(1),
  qty: z.number().finite().nullable(),
  unit: z.string().min(1).nullable(),
});

export const IngredientSchema = z.object({
  displayText: z.string().min(1),
  shopping: z.array(ShoppingLineSchema),
});

export const IngredientGroupSchema = z.object({
  name: z.string(),
  ingredients: z.array(IngredientSchema),
});

export const StepSchema = z.object({
  subtitle: z.string().min(1).nullable(),
  text: z.string().min(1),
  timer: z.string().min(1).nullable(),
});

export const RecipeStatusSchema = z.enum(["Draft", "Published", "Archived"]);

export const RecipeSnapshotSchema = z.object({
  id: z
    .string()
    .min(1)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "id must be a lowercase slug"),
  title: z.string().min(1),
  description: z.string(),
  icon: z.string().min(1),
  categoryId: z.string().min(1),
  serves: z.string().min(1).nullable(),
  time: z.string().min(1).nullable(),
  extra: z.string().min(1).nullable(),
  notes: z.array(z.string()),
  sourceLabel: z.string(),
  sourceUrl: z.string().url().nullable(),
  status: RecipeStatusSchema,
  position: z.number().int(),
  groups: z.array(IngredientGroupSchema),
  steps: z.array(StepSchema),
});

export type ShoppingLine = z.infer<typeof ShoppingLineSchema>;
export type Ingredient = z.infer<typeof IngredientSchema>;
export type IngredientGroup = z.infer<typeof IngredientGroupSchema>;
export type Step = z.infer<typeof StepSchema>;
export type RecipeSnapshot = z.infer<typeof RecipeSnapshotSchema>;

export const CategorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  icon: z.string().min(1),
  position: z.number().int(),
});
export type Category = z.infer<typeof CategorySchema>;

export const StoreCategorySchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  position: z.number().int(),
});
export type StoreCategory = z.infer<typeof StoreCategorySchema>;

export const HOUSEHOLD_GROUPS = ["Baby", "Pet", "Paper Goods", "Cleaning", "Other"] as const;
export type HouseholdGroup = (typeof HOUSEHOLD_GROUPS)[number];
export const HouseholdItemSchema = z.object({
  name: z.string().trim().min(1).max(80),
  group: z.enum(HOUSEHOLD_GROUPS),
});
export type HouseholdItem = z.infer<typeof HouseholdItemSchema>;

/** prisma/seed/recipes.json */
export const SeedFileSchema = z.object({
  generatedFrom: z.string(),
  categories: z.array(CategorySchema),
  storeCategories: z.array(StoreCategorySchema),
  icons: z.record(z.string()),
  household: z.object({
    items: z.array(HouseholdItemSchema),
    reminder: z.object({
      repeat: z.enum(["weekly", "monthly"]),
      day: z.number().int(),
      time: z.string().regex(/^\d{2}:\d{2}$/),
      enabled: z.boolean(),
    }),
  }),
  recipes: z.array(RecipeSnapshotSchema),
});
export type SeedFile = z.infer<typeof SeedFileSchema>;
