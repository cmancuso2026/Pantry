import "server-only";
import type { EditorVocab } from "@/components/admin/DraftEditor";
import { getAppData } from "./data";

export async function getVocab(): Promise<EditorVocab> {
  const d = await getAppData();
  return { categories: d.categories, storeCategories: d.storeCategories, icons: d.icons };
}
