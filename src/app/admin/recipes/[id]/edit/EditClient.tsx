"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { EditorVocab } from "@/components/admin/DraftEditor";
import { Icon } from "@/components/Icon";
import type { DraftRecipe } from "@/lib/recipe/draft";
import { groupsToText, guessShoppingLine, notesToText, stepsToText, textToGroups, textToNotes, textToSteps, type ShoppingLine } from "@/lib/recipe/text-edit";

interface Props {
  id: string;
  status: string;
  initial: DraftRecipe;
  vocab: EditorVocab;
  media: { id: string; width: number; height: number }[];
  /** Shopping items used in all recipes, for guessing new lines' item and store section. */
  knownItems: { item: string; storeCategory: string }[];
}

/** A text box that grows with its content. */
function Box({ id, label, hint, value, onChange, minRows = 3 }: { id: string; label: string; hint?: string; value: string; onChange: (v: string) => void; minRows?: number }) {
  const rows = Math.max(minRows, value.split("\n").length + 1);
  return (
    <div className="se-field">
      <label htmlFor={id}>{label}</label>
      {hint ? (
        <p className="se-hint" id={`${id}-hint`}>
          {hint}
        </p>
      ) : null}
      <textarea id={id} className="txt" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} aria-describedby={hint ? `${id}-hint` : undefined} spellCheck />
    </div>
  );
}

/**
 * The simple recipe editor: basics, then ingredients, steps and notes as plain
 * text. Shopping-list details are worked out per ingredient line (kept exactly for
 * lines that didn't change) and tucked into one section; rarely used fields sit
 * under "More details". Saving still makes a new version (see History).
 */
export function EditClient({ id, status, initial, vocab, media, knownItems }: Props) {
  const [recipe, setRecipe] = useState<DraftRecipe>(initial);
  const [ingText, setIngText] = useState(() => groupsToText(initial.groups));
  const [stepText, setStepText] = useState(() => stepsToText(initial.steps));
  const [noteText, setNoteText] = useState(() => notesToText(initial.notes));
  const [fresh, setFresh] = useState<string[]>([]);
  const [showOriginal, setShowOriginal] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirtyRef.current) e.preventDefault();
    };
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, []);

  const sections = useMemo(() => [...vocab.storeCategories].sort((a, b) => a.position - b.position), [vocab.storeCategories]);
  const guess = (line: string) => guessShoppingLine(line, knownItems);

  const touch = () => {
    setDirty(true);
    setMsg(null);
    setProblems([]);
  };
  const set = <K extends keyof DraftRecipe>(k: K, v: DraftRecipe[K]) => {
    setRecipe((r) => ({ ...r, [k]: v }));
    touch();
  };
  const onIngredients = (text: string) => {
    setIngText(text);
    // Reuse shopping lines from the current recipe (keeps your edits below), guess only for new lines.
    const parsed = textToGroups(text, [...recipe.groups, ...initial.groups], guess, initial.groups[0]?.name);
    const original = new Set(initial.groups.flatMap((g) => g.ingredients.map((i) => i.displayText)));
    setFresh(parsed.groups.flatMap((g) => g.ingredients.map((i) => i.displayText)).filter((t) => !original.has(t)));
    setRecipe((r) => ({ ...r, groups: parsed.groups }));
    touch();
  };
  const onSteps = (text: string) => {
    setStepText(text);
    setRecipe((r) => ({ ...r, steps: textToSteps(text, initial.steps) }));
    touch();
  };
  const onNotes = (text: string) => {
    setNoteText(text);
    setRecipe((r) => ({ ...r, notes: textToNotes(text) }));
    touch();
  };
  const editLine = (gi: number, ii: number, li: number, change: Partial<ShoppingLine> | null) => {
    setRecipe((r) => {
      const groups = structuredClone(r.groups);
      const ing = groups[gi]!.ingredients[ii]!;
      if (change === null) ing.shopping.splice(li, 1);
      else if (li >= ing.shopping.length) ing.shopping.push({ storeCategory: sections[0]?.id ?? "produce", item: "", qty: null, unit: null, ...change });
      else ing.shopping[li] = { ...ing.shopping[li]!, ...change };
      return { ...r, groups };
    });
    touch();
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    setProblems([]);
    const res = await fetch(`/api/recipes/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ recipe }) });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) {
      setDirty(false);
      setFresh([]);
      setMsg({ ok: true, text: data.changed ? "Saved. The old version is in History." : "No changes to save." });
    } else if (res.status === 422) {
      setProblems(data.problems ?? []);
      if ((data.problems ?? []).some((p: string) => /source/i.test(p))) setMoreOpen(true);
    } else setMsg({ ok: false, text: data.error ?? "Couldn't save." });
  };

  const toCheck = fresh.length;
  const lineCount = recipe.groups.reduce((a, g) => a + g.ingredients.length, 0);

  return (
    <div className="simple-edit">
      <div className="se-top">
        <h2>Edit recipe</h2>
        <p className="se-links">
          {status === "Published" ? <a href={`/r/${id}`}>View recipe</a> : null}
          <a href={`/admin/recipes/${id}/history`}>History</a>
          {media.length ? (
            <button type="button" className="linkbtn" aria-expanded={showOriginal} onClick={() => setShowOriginal((s) => !s)}>
              {showOriginal ? "Hide original" : "Show original"}
            </button>
          ) : null}
        </p>
      </div>

      {showOriginal ? (
        <section className="panel se-original" aria-label="Original">
          {media.map((m, i) => (
            <a key={m.id} href={`/media/${m.id}`} target="_blank" rel="noopener">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/media/${m.id}`} width={m.width} height={m.height} alt={`Original photo ${i + 1}`} />
            </a>
          ))}
        </section>
      ) : null}

      <section className="panel se-panel">
        <div className="se-field">
          <label htmlFor="se-title">Title</label>
          <input id="se-title" className="txt se-title" value={recipe.title} onChange={(e) => set("title", e.target.value)} />
        </div>
        <div className="se-field">
          <label htmlFor="se-desc">Description</label>
          <textarea id="se-desc" className="txt" rows={2} value={recipe.description} onChange={(e) => set("description", e.target.value)} />
        </div>
        <div className="se-row">
          <div className="se-field">
            <label htmlFor="se-serves">Serves</label>
            <input id="se-serves" className="txt" value={recipe.serves ?? ""} placeholder="e.g. 4" onChange={(e) => set("serves", e.target.value || null)} />
          </div>
          <div className="se-field">
            <label htmlFor="se-time">Time</label>
            <input id="se-time" className="txt" value={recipe.time ?? ""} placeholder="e.g. 45 min" onChange={(e) => set("time", e.target.value || null)} />
          </div>
          <div className="se-field">
            <label htmlFor="se-cat">Category</label>
            <select id="se-cat" className="txt" value={recipe.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
              {vocab.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      <section className="panel se-panel">
        <Box id="se-ing" label="Ingredients" hint={"One per line. A line ending in “:” starts a group, like “Sauce:”."} value={ingText} onChange={onIngredients} minRows={6} />

        <details className="se-shop" open={toCheck > 0 || undefined}>
          <summary>
            Shopping list details <span className="se-count">{lineCount} lines</span>
            {toCheck ? <span className="tag">{toCheck} to check</span> : null}
          </summary>
          <p className="se-hint">What each ingredient adds to the shopping list. New or changed lines were filled in from their wording; check them.</p>
          <table className="se-shoptable">
            <thead>
              <tr>
                <th scope="col">Ingredient</th>
                <th scope="col">Buy</th>
                <th scope="col" className="hide-sm">
                  Amount
                </th>
                <th scope="col">Section</th>
                <th scope="col">
                  <span className="sr-only">Remove</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {recipe.groups.flatMap((g, gi) =>
                g.ingredients.map((ing, ii) => {
                  const isNew = fresh.includes(ing.displayText);
                  const lines = ing.shopping.length ? ing.shopping : [null];
                  return lines.map((l, li) => (
                    <tr key={`${gi}-${ii}-${li}`} className={isNew ? "fresh" : undefined}>
                      {li === 0 ? (
                        <th scope="row" rowSpan={lines.length}>
                          {ing.displayText}
                          {isNew ? <span className="tag">check</span> : null}
                        </th>
                      ) : null}
                      {l ? (
                        <>
                          <td>
                            <input className="txt" aria-label={`Buy for ${ing.displayText}`} value={l.item} onChange={(e) => editLine(gi, ii, li, { item: e.target.value })} />
                          </td>
                          <td className="hide-sm se-amt">
                            <input
                              className="txt"
                              aria-label="Amount"
                              inputMode="decimal"
                              value={l.qty ?? ""}
                              onChange={(e) => editLine(gi, ii, li, { qty: e.target.value === "" || Number.isNaN(Number(e.target.value)) ? null : Number(e.target.value) })}
                            />
                            <input className="txt" aria-label="Unit" placeholder="unit" value={l.unit ?? ""} onChange={(e) => editLine(gi, ii, li, { unit: e.target.value || null })} />
                          </td>
                          <td>
                            <select className="txt" aria-label="Store section" value={l.storeCategory} onChange={(e) => editLine(gi, ii, li, { storeCategory: e.target.value })}>
                              {sections.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <button type="button" className="se-x" aria-label={`Don't add ${l.item || ing.displayText} to the shopping list`} onClick={() => editLine(gi, ii, li, null)}>
                              ×
                            </button>
                          </td>
                        </>
                      ) : (
                        <td colSpan={4} className="se-none">
                          Not added to the shopping list.{" "}
                          <button type="button" className="linkbtn" onClick={() => editLine(gi, ii, 0, guess(ing.displayText) ?? { item: "" })}>
                            Add it
                          </button>
                        </td>
                      )}
                    </tr>
                  ));
                }),
              )}
            </tbody>
          </table>
        </details>
      </section>

      <section className="panel se-panel">
        <Box
          id="se-steps"
          label="Steps"
          hint={"Leave a blank line between steps. Optional: a short first line ending in “:” is the step’s heading, and a last line like “Timer: 20 min” adds a timer."}
          value={stepText}
          onChange={onSteps}
          minRows={8}
        />
        <p className="se-hint se-count2">{recipe.steps.length} steps</p>
      </section>

      <section className="panel se-panel">
        <Box id="se-notes" label="Notes" hint="Leave a blank line between notes." value={noteText} onChange={onNotes} minRows={2} />
      </section>

      <details className="panel se-more" open={moreOpen || undefined} onToggle={(e) => setMoreOpen((e.target as HTMLDetailsElement).open)}>
        <summary>More details</summary>
        <div className="se-row">
          <div className="se-field">
            <label htmlFor="se-extra">Extra (oven, etc.)</label>
            <input id="se-extra" className="txt" value={recipe.extra ?? ""} placeholder="e.g. Oven 425°F" onChange={(e) => set("extra", e.target.value || null)} />
          </div>
          <div className="se-field">
            <label htmlFor="se-source">Source</label>
            <input id="se-source" className="txt" value={recipe.sourceLabel} placeholder="e.g. Grandma's card" onChange={(e) => set("sourceLabel", e.target.value)} />
          </div>
          <div className="se-field">
            <label htmlFor="se-link">Source link</label>
            <input id="se-link" className="txt" value={recipe.sourceUrl ?? ""} placeholder="https://…" onChange={(e) => set("sourceUrl", e.target.value || null)} />
          </div>
        </div>
        <div className="se-field">
          <span className="se-label">Icon</span>
          <div className="iconpick" role="group" aria-label="Icon">
            {Object.entries(vocab.icons).map(([iid, paths]) => (
              <button key={iid} type="button" title={iid} aria-label={iid} aria-pressed={recipe.icon === iid} onClick={() => set("icon", iid)}>
                <Icon paths={paths} />
              </button>
            ))}
          </div>
        </div>
      </details>

      <div className="stickybar se-bar">
        {problems.length ? (
          <ul className="problems" role="alert">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        ) : null}
        <button className="primary" type="button" onClick={save} disabled={busy || !dirty}>
          {busy ? "Saving…" : "Save"}
        </button>
        {msg ? <span className={`status ${msg.ok ? "ok" : "err"}`}>{msg.text}</span> : dirty ? <span className="status">Unsaved changes</span> : null}
      </div>
    </div>
  );
}
