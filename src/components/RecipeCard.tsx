"use client";

import { useState } from "react";
import type { RecipeSnapshot } from "@/lib/recipe/schema";
import type { ViewOptions } from "@/lib/views";
import { Icon } from "./Icon";
import { scaleText } from "@/lib/scale";
import { fmtNum, MULTIPLIERS, servesNumber, servingsLabel } from "@/lib/shopping";

interface Props {
  recipe: RecipeSnapshot;
  /** Kept for callers that still pass it; the category no longer shows on the card. */
  categoryLabel?: string;
  iconPaths: string | undefined;
  done: Set<string>;
  inList: boolean;
  onToggle: (key: string) => void;
  onMarkAll: (keys: string[]) => void;
  onToggleList: () => void;
  /** Original photos (shown only when the recipe has them, so legacy cards render unchanged). */
  originals?: { id: string; width: number; height: number }[];
  /** Review-screen preview: no check-off or list button. */
  preview?: boolean;
  /** Saved-view display options (all shown by default). */
  options?: ViewOptions;
  /** Main action shown first in the card's action row (Cook mode). */
  lead?: React.ReactNode;
  /** Smaller actions after "Add to shopping list" (keep screen on, print, edit). */
  trail?: React.ReactNode;
  /** Servings multiplier (1 = as written). With onFactor, the card shows a servings control. */
  factor?: number;
  onFactor?: (factor: number) => void;
}

/** The one-line facts under a recipe title: serves, time, and any extra (e.g. oven temperature). */
export function recipeMeta(r: Pick<RecipeSnapshot, "serves" | "time" | "extra">): string[] {
  const out: string[] = [];
  if (r.serves) out.push(`Serves ${r.serves}`);
  if (r.time) out.push(r.time);
  if (r.extra) out.push(r.extra);
  return out;
}

/** The flip card. Markup and classes mirror the legacy renderCard() so the legacy CSS applies unchanged. */
export function RecipeCard({ recipe: r, iconPaths, done, inList, onToggle, onMarkAll, onToggleList, originals, preview, options, lead, trail, factor = 1, onFactor }: Props) {
  const scaling = !!onFactor && !preview;
  // With the servings control, "Serves N" moves out of the facts line into the control.
  const pills = recipeMeta(scaling ? { ...r, serves: null } : r);
  const n = servesNumber(r.serves);
  // Phones show one column at a time; wider screens show both side by side.
  const [pane, setPane] = useState<"ingredients" | "steps">("ingredients");
  const showList = !preview && options?.showShopping !== false;

  return (
    <article className="card" id="card" aria-live="polite" key={r.id} data-recipe={r.id}>
      <header className="head">
        <div className="icon">
          <Icon paths={iconPaths} />
        </div>
        <div className="head-text">
          <h2>{r.title}</h2>
          <p className="desc">{r.description}</p>
          <div className="meta" hidden={!pills.length}>
            {pills.map((p, i) => (
              <span className="pill" key={i}>
                {p}
              </span>
            ))}
          </div>
          {scaling ? (
            <div className="servingsctl" id="cardServings">
              {n ? (
                <span className="stepper">
                  <button type="button" aria-label="Fewer servings" disabled={n * factor <= 1} onClick={() => onFactor!(Math.max(1, Math.round(n * factor) - 1) / n)}>
                    −
                  </button>
                  <span className="sval" aria-live="polite">
                    {servingsLabel(r.serves, factor)}
                  </span>
                  <button type="button" aria-label="More servings" disabled={n * factor >= n * 20} onClick={() => onFactor!((Math.round(n * factor) + 1) / n)}>
                    +
                  </button>
                </span>
              ) : (
                <select className="txt mult" aria-label="Amount" value={String(factor)} onChange={(e) => onFactor!(Number(e.target.value))}>
                  {[...new Set([...MULTIPLIERS, factor])].sort((a, b) => a - b).map((m) => (
                    <option key={m} value={m}>
                      {fmtNum(m)}×{r.serves ? ` (serves ${r.serves})` : ""}
                    </option>
                  ))}
                </select>
              )}
              {factor !== 1 ? (
                <button type="button" className="linkbtn" id="resetServings" onClick={() => onFactor!(1)}>
                  Reset
                </button>
              ) : null}
            </div>
          ) : null}
          {preview ? null : (
            <div className="cardactions">
              {lead}
              {showList ? (
                <button type="button" className={`pillbtn addlist${inList ? " on" : ""}`} id="addList" onClick={onToggleList}>
                  {inList ? "✓ On shopping list" : "+ Add to shopping list"}
                </button>
              ) : null}
              {trail}
            </div>
          )}
        </div>
      </header>
      <div className="paneswitch" role="tablist" aria-label="Show">
        <button type="button" role="tab" aria-selected={pane === "ingredients"} onClick={() => setPane("ingredients")}>
          Ingredients
        </button>
        <button type="button" role="tab" aria-selected={pane === "steps"} onClick={() => setPane("steps")}>
          Steps
        </button>
      </div>
      <div className="body" data-pane={pane}>
        <section className="pane-ing">
          <h3 className="label">Ingredients</h3>
          {scaling && factor !== 1 ? (
            <p className="scalenote" id="scaleNote">
              Amounts are {n ? `for ${servingsLabel(r.serves, factor).replace(/^serves /, "")} servings` : `×${fmtNum(factor)}`}. Lines marked * have no amount to scale, and amounts in the steps are as written.
            </p>
          ) : null}
          <div className="groups">
            {r.groups.map((g, gi) => {
              const keys = g.ingredients.map((_, i) => `i${gi}-${i}`);
              const allDone = keys.every((k) => done.has(k));
              return (
                <div className="group" key={gi}>
                  <h4>
                    {g.name}
                    <button type="button" className={`markall${allDone ? " done" : ""}`} data-g={gi} onClick={() => onMarkAll(keys)}>
                      {allDone ? "Undo" : "Mark all"}
                    </button>
                  </h4>
                  <ul>
                    {g.ingredients.map((ing, i) => {
                      const k = `i${gi}-${i}`;
                      const sc = scaling ? scaleText(ing.displayText, factor) : { text: ing.displayText, scaled: true };
                      return (
                        <li key={k}>
                          <button type="button" className="ing" data-k={k} aria-pressed={done.has(k)} onClick={() => onToggle(k)}>
                            {sc.text}
                            {sc.scaled ? null : <span className="unscaled" title="No amount to scale"> *</span>}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
          </div>
        </section>
        <section className="pane-steps">
          <h3 className="label">Steps</h3>
          <ol className="steps">
            {r.steps.map((s, i) => {
              const k = `s${i}`;
              return (
                <li key={k}>
                  <button type="button" className="step" data-k={k} aria-pressed={done.has(k)} onClick={() => onToggle(k)}>
                    <span className="num">{i + 1}</span>
                    <span>
                      {s.subtitle ? <span className="sub">{s.subtitle}</span> : null}
                      {s.text}
                      {s.timer ? (
                        <>
                          <br />
                          <span className="timer">{s.timer}</span>
                        </>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
      {options?.showNotes === false && options?.showSource === false && !originals?.length ? null : (
      <section className="notes">
        {options?.showNotes === false ? null : <h3 className="label">Notes</h3>}
        {r.notes.length && options?.showNotes !== false ? (
          <ul>
            {r.notes.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        ) : null}
        {options?.showSource === false ? null : <p className="source">{`Source: ${r.sourceLabel}`}</p>}
        {originals?.length ? (
          <details className="originals">
            <summary>{originals.length === 1 ? "View the original" : `View the originals (${originals.length})`}</summary>
            <div className="orig-grid">
              {originals.map((m, i) => (
                <a key={m.id} href={`/media/${m.id}`} target="_blank" rel="noopener">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/media/${m.id}`} width={m.width} height={m.height} loading="lazy" alt={`Original ${i + 1} of ${originals.length} for ${r.title}`} />
                </a>
              ))}
            </div>
          </details>
        ) : null}
      </section>
      )}
    </article>
  );
}
