import type { Category, HouseholdItem, RecipeSnapshot, StoreCategory } from "./recipe/schema";
import type { ReminderSettings } from "./reminder";

export interface AppData {
  recipes: RecipeSnapshot[];
  categories: Category[];
  storeCategories: StoreCategory[];
  icons: Record<string, string>;
  household: HouseholdItem[];
  reminder: ReminderSettings;
}

export interface Me {
  owner: boolean;
  role: "Owner" | "Editor" | "Viewer";
  user: { name: string | null; email: string } | null;
  slackConfigured: boolean;
  demo: boolean;
  slackDest: { id: string | null; name: string };
}
