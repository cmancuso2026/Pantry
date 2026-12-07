"use client";

import { useMemo } from "react";
import type { DraftRecipe } from "@/lib/recipe/draft";
import type { RecipeSnapshot } from "@/lib/recipe/schema";
import { buildList } from "@/lib/shopping";
import { RecipeCard } from "../RecipeCard";
import type { EditorVocab } from "./DraftEditor";

/** Lenient snapshot for previewing an unfinished draft (blank rows are skipped, as on publish). */
export function previewSnapshot(d: DraftRecipe): RecipeSnapshot {
  const t = (s: string | null) => (s && s.trim() ? s.trim() : null);
  return {
    id: "__preview__",
    title: d.title.trim() || "Untitled recipe",
    description: d.description.trim(),
    icon: d.icon,
    categoryId: d.categoryId,
    serves: t(d.serves),
    time: t(d.time),
    extra: t(d.extra),
    notes: d.notes.map((n) => n.trim()).filter(Boolean),
    sourceLabel: d.sourceLabel.trim(),
    sourceUrl: t(d.sourceUrl),
    status: "Draft",
    position: 0,
    groups: d.groups
      .map((g) => ({
        name: g.name.trim(),
        ingredients: g.ingredients
          .filter((i) => i.displayText.trim())
          .map((i) => ({ displayText: i.displayText.trim(), shopping: i.shopping.filter((l) => l.item.trim()).map((l) => ({ ...l, item: l.item.trim(), unit: t(l.unit) })) })),
      }))
      .filter((g) => g.ingredients.length),
    steps: d.steps.filter((s) => s.text.trim()).map((s) => ({ subtitle: t(s.subtitle), text: s.text.trim(), timer: t(s.timer) })),
  };
}

const noop = () => {};

export function DraftPreview({ recipe, vocab, originals }: { recipe: DraftRecipe; vocab: EditorVocab; originals?: { id: string; width: number; height: number }[] }) {
  const snap = useMemo(() => previewSnapshot(recipe), [recipe]);
  const cats = useMemo(() => buildList([snap.id], [snap], vocab.storeCategories, []), [snap, vocab.storeCategories]);
  const cat = vocab.categories.find((c) => c.id === snap.categoryId);
  return (
    <div className="editor previewbox">
      <h3 className="label">Preview · recipe card</h3>
      <RecipeCard recipe={snap} categoryLabel={cat?.label ?? ""} iconPaths={vocab.icons[snap.icon]} done={new Set()} inList={false} onToggle={noop} onMarkAll={noop} onToggleList={noop} originals={originals} preview />
      <h3 className="label">Preview · shopping list lines</h3>
      {cats.length ? (
        <div className="cats panel">
          {cats.map((c) => (
            <div className="cat" key={c.k}>
              <h3>{c.label}</h3>
              <ul>
                {c.items.map((i) => (
                  <li key={i.key}>
                    <div className="item" style={{ cursor: "default" }}>
                      <span />
                      <span>
                        <span className="name">{i.name}</span>
                      </span>
                      <span className="amt">{i.amount}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : (
        <p className="empty">No shopping lines yet.</p>
      )}
    </div>
  );
}
