import type { Category, RecipeSnapshot, StoreCategory } from "./recipe/schema";
import type { ViewConfig } from "./views";

export interface AppData {
  recipes: RecipeSnapshot[];
  categories: Category[];
  storeCategories: StoreCategory[];
  icons: Record<string, string>;
  /** Original photos per recipe id (only recipes that have them). */
  originals: Record<string, { id: string; width: number; height: number }[]>;
  tags: { id: string; label: string }[];
  /** tag ids per recipe id */
  recipeTags: Record<string, string[]>;
  views: ViewConfig[];
  /** Estimated calories per serving by recipe id (AI estimate; missing until made). */
  calories: Record<string, number>;
}

export interface Me {
  owner: boolean;
  role: "Owner" | "Editor" | "Viewer";
  user: { name: string | null; email: string } | null;
  slackConfigured: boolean;
  demo: boolean;
  slackDest: { id: string | null; name: string };
}
