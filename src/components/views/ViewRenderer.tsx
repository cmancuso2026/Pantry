import type { AppData } from "@/lib/types";
import { accentStyle, applyView, type ViewConfig } from "@/lib/views";
import { Flipbook } from "../Flipbook";
import { CompactList } from "./CompactList";
import { CookList } from "./CookList";
import { Gallery } from "./Gallery";
import { PrintCards } from "./PrintCards";
import { ViewShell } from "./ViewShell";
import { ViewTabs } from "./ViewTabs";

/** Renders a saved view in its layout. `initialId` opens a recipe in flip layout. */
export function ViewRenderer({ data, view, path, initialId }: { data: AppData; view: ViewConfig; path: string; initialId?: string }) {
  const recipes = applyView(data.recipes, data.recipeTags, view);
  if (view.layout === "flip" && recipes.length) {
    return (
      <div style={accentStyle(view.accent)}>
        <Flipbook
          data={{ ...data, recipes }}
          initialId={initialId && recipes.some((r) => r.id === initialId) ? initialId : recipes[0]!.id}
          view={{ path, options: view.options }}
          nav={<ViewTabs views={data.views} current={view.slug} />}
        />
      </div>
    );
  }
  return (
    <ViewShell views={data.views} view={view} count={recipes.length}>
      {!recipes.length ? (
        <p className="empty panel">No recipes match this view yet.</p>
      ) : view.layout === "gallery" ? (
        <Gallery recipes={recipes} categories={data.categories} icons={data.icons} />
      ) : view.layout === "list" ? (
        <CompactList recipes={recipes} categories={data.categories} />
      ) : view.layout === "cook" ? (
        <CookList recipes={recipes} icons={data.icons} />
      ) : (
        <PrintCards recipes={recipes} categories={data.categories} options={view.options} />
      )}
    </ViewShell>
  );
}
