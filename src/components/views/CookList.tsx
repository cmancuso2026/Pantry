import type { RecipeSnapshot } from "@/lib/recipe/schema";
import { Icon } from "../Icon";

/** Cook-mode view: pick a recipe, then cook it one step at a time. */
export function CookList({ recipes, icons }: { recipes: RecipeSnapshot[]; icons: Record<string, string> }) {
  return (
    <ul className="gallery">
      {recipes.map((r) => (
        <li key={r.id}>
          <a href={`/r/${r.id}/cook`} className="gtile">
            <span className="gicon">
              <Icon paths={icons[r.icon]} />
            </span>
            <strong>{r.title}</strong>
            <span className="gmeta">
              {r.steps.length} steps{r.time ? ` · ${r.time}` : ""} · Start cooking →
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}
