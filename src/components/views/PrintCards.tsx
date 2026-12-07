"use client";

import { useState } from "react";
import type { Category, RecipeSnapshot } from "@/lib/recipe/schema";
import type { ViewOptions } from "@/lib/views";

type Size = "4x6" | "letter";
const PAGE: Record<Size, string> = { "4x6": "@page { size: 6in 4in; margin: 0.22in; }", letter: "@page { size: letter; margin: 0.5in; }" };

/** Printable cards (SPEC §8): 4×6 index cards or letter pages. Same data, print-friendly type. */
export function PrintCards({ recipes, categories, options, single }: { recipes: RecipeSnapshot[]; categories: Category[]; options?: ViewOptions; single?: boolean }) {
  const [size, setSize] = useState<Size>("letter");
  const label = (id: string) => categories.find((c) => c.id === id)?.label ?? "";
  return (
    <>
      <style>{PAGE[size]}</style>
      <div className="printbar noprint">
        <label className="check">
          Card size
          <select className="txt" style={{ width: "auto" }} value={size} onChange={(e) => setSize(e.target.value as Size)} aria-label="Card size">
            <option value="letter">Letter page</option>
            <option value="4x6">4×6 index card</option>
          </select>
        </label>
        <button type="button" className="primary" onClick={() => print()}>
          Print {single ? "" : `${recipes.length} recipe${recipes.length === 1 ? "" : "s"}`}
        </button>
        {single ? (
          <a className="secondary" href={`/r/${recipes[0]?.id ?? ""}`}>
            Back to recipe
          </a>
        ) : null}
      </div>
      <div className={`pcards s-${size}`}>
        {recipes.map((r) => {
          const pills = [label(r.categoryId), r.serves ? `Serves ${r.serves}` : null, r.time, r.extra].filter(Boolean);
          return (
            <article className="pcard" key={r.id}>
              <h2>{r.title}</h2>
              <p className="pmeta">{pills.join(" · ")}</p>
              <div className="pcols">
                <section>
                  <h3>Ingredients</h3>
                  {r.groups.map((g, gi) => (
                    <div key={gi}>
                      <h4>{g.name}</h4>
                      <ul>
                        {g.ingredients.map((i, ii) => (
                          <li key={ii}>{i.displayText}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </section>
                <section>
                  <h3>Steps</h3>
                  <ol>
                    {r.steps.map((s, si) => (
                      <li key={si}>
                        {s.subtitle ? <b>{s.subtitle}. </b> : null}
                        {s.text}
                        {s.timer ? <em> ({s.timer})</em> : null}
                      </li>
                    ))}
                  </ol>
                </section>
              </div>
              {options?.showNotes !== false && r.notes.length ? (
                <section className="pnotes">
                  <h3>Notes</h3>
                  <ul>
                    {r.notes.map((n, i) => (
                      <li key={i}>{n}</li>
                    ))}
                  </ul>
                </section>
              ) : null}
              {options?.showSource !== false ? <p className="psource">{`Source: ${r.sourceLabel}`}</p> : null}
            </article>
          );
        })}
      </div>
    </>
  );
}
