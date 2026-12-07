"use client";

/**
 * Editable structured recipe for the review and edit screens. Shows the AI's
 * provenance flags: guesses (inferred), hard-to-read (low confidence) and
 * "not in source" fields are highlighted until the reviewer edits them or
 * marks them "Looks right". Nothing here rewrites what the user typed.
 */
import { useEffect, useId, useState } from "react";
import { insertAt, openFlag, remapFlags, removeAt, swap, LOW_CONFIDENCE, type Draft, type Flag } from "@/lib/recipe/draft";
import type { Category, StoreCategory } from "@/lib/recipe/schema";
import { Icon } from "../Icon";

export interface EditorVocab {
  categories: Category[];
  storeCategories: StoreCategory[];
  icons: Record<string, string>;
}

type Mut = (fn: (d: Draft) => void) => void;

function flagClass(f: Flag | undefined) {
  if (!openFlag(f)) return "";
  if (f!.missing) return " f-missing";
  if (f!.p === "inferred") return " f-guess";
  return " f-unsure";
}

function FlagNote({ path, flag, mut }: { path: string; flag: Flag | undefined; mut: Mut }) {
  if (!openFlag(flag)) return null;
  const f = flag!;
  const msg = f.missing ? (
    <>
      <b>Not in source — fill in or leave blank.</b> {f.missing !== "Not in source" ? f.missing : null}
    </>
  ) : f.p === "inferred" ? (
    <>
      <b>AI&apos;s guess</b>
      {f.c !== undefined && f.c < LOW_CONFIDENCE ? ` (${Math.round(f.c * 100)}% sure)` : ""} — not written in the source.
    </>
  ) : (
    <>
      <b>Hard to read</b> ({Math.round((f.c ?? 0) * 100)}% sure) — check it against the original.
    </>
  );
  return (
    <span className="flagnote" data-flag={path}>
      <span>{msg}</span>
      <button
        type="button"
        className="linkbtn"
        onClick={() =>
          mut((d) => {
            d.flags[path] = { ...d.flags[path], reviewed: true };
          })
        }
      >
        Looks right
      </button>
    </span>
  );
}

/** A text field bound to a draft path, with its flag highlight. */
function Field(props: {
  label?: string;
  path: string;
  value: string | null;
  set: (d: Draft, v: string) => void;
  draft: Draft;
  mut: Mut;
  multiline?: boolean;
  placeholder?: string;
  flags: boolean;
  aria?: string;
}) {
  const id = useId();
  const flag = props.flags ? props.draft.flags[props.path] : undefined;
  const onChange = (v: string) =>
    props.mut((d) => {
      props.set(d, v);
      if (d.flags[props.path]) d.flags[props.path] = { ...d.flags[props.path], reviewed: true };
    });
  const common = {
    id,
    className: "txt",
    value: props.value ?? "",
    placeholder: props.placeholder,
    "aria-label": props.aria ?? props.label,
    "data-path": props.path,
  };
  return (
    <div className={`fl${flagClass(flag)}`}>
      {props.label ? (
        <label className="sublabel" htmlFor={id}>
          {props.label}
        </label>
      ) : null}
      {props.multiline ? (
        <textarea {...common} rows={2} style={{ minHeight: 0 }} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input {...common} onChange={(e) => onChange(e.target.value)} />
      )}
      <FlagNote path={props.path} flag={flag} mut={props.mut} />
    </div>
  );
}

function RowBtns({ i, n, move, remove, label }: { i: number; n: number; move: (a: number, b: number) => void; remove: () => void; label: string }) {
  return (
    <span className="rowbtns">
      <button type="button" aria-label={`Move ${label} up`} disabled={i === 0} onClick={() => move(i, i - 1)}>
        ↑
      </button>
      <button type="button" aria-label={`Move ${label} down`} disabled={i === n - 1} onClick={() => move(i, i + 1)}>
        ↓
      </button>
      <button type="button" aria-label={`Remove ${label}`} onClick={remove}>
        ×
      </button>
    </span>
  );
}

const num = (s: string) => {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Amount box: free typing, parsed on blur (blank or not a positive number → no amount). */
function QtyInput({ value, onCommit }: { value: number | null; onCommit: (q: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  return (
    <input
      className="txt"
      aria-label="Amount"
      inputMode="decimal"
      value={text}
      placeholder="Qty"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const q = num(text);
        if (q !== value) onCommit(q);
        else setText(value === null ? "" : String(value));
      }}
    />
  );
}

export function DraftEditor({ draft, onChange, vocab, flags = true }: { draft: Draft; onChange: (d: Draft) => void; vocab: EditorVocab; flags?: boolean }) {
  const mut: Mut = (fn) => {
    const d = structuredClone(draft);
    fn(d);
    onChange(d);
  };
  const r = draft.recipe;
  const fp = { draft, mut, flags };
  const catFlag = flags ? draft.flags["categoryId"] : undefined;
  const iconFlag = flags ? draft.flags["icon"] : undefined;
  const defaultStore = vocab.storeCategories.find((c) => c.id === "pantry")?.id ?? vocab.storeCategories[0]?.id ?? "";

  const moveList = (prefix: string, arr: (d: Draft) => unknown[]) => (a: number, b: number) =>
    mut((d) => {
      const list = arr(d);
      [list[a], list[b]] = [list[b], list[a]];
      d.flags = remapFlags(d.flags, prefix, swap(a, b));
    });
  const removeFrom = (prefix: string, arr: (d: Draft) => unknown[], i: number) =>
    mut((d) => {
      arr(d).splice(i, 1);
      d.flags = remapFlags(d.flags, prefix, removeAt(i));
    });
  const appendTo = (prefix: string, arr: (d: Draft) => unknown[], item: unknown) =>
    mut((d) => {
      const list = arr(d);
      d.flags = remapFlags(d.flags, prefix, insertAt(list.length));
      list.push(item);
    });

  return (
    <div className="editor">
      <section className="ed-sec">
        <h3 className="label">About</h3>
        <Field label="Title" path="title" value={r.title} set={(d, v) => (d.recipe.title = v)} {...fp} />
        <Field label="Description" path="description" value={r.description} set={(d, v) => (d.recipe.description = v)} multiline {...fp} />
        <div className="formgrid">
          <Field label="Serves" path="serves" value={r.serves} set={(d, v) => (d.recipe.serves = v)} placeholder="e.g. 4" {...fp} />
          <Field label="Time" path="time" value={r.time} set={(d, v) => (d.recipe.time = v)} placeholder="e.g. 45 min" {...fp} />
          <Field label="Extra (oven, etc.)" path="extra" value={r.extra} set={(d, v) => (d.recipe.extra = v)} placeholder="e.g. Oven 425°F" {...fp} />
        </div>
        <div className="formgrid">
          <Field label="Source" path="sourceLabel" value={r.sourceLabel} set={(d, v) => (d.recipe.sourceLabel = v)} placeholder="e.g. Grandma's card" {...fp} />
          <Field label="Source link" path="sourceUrl" value={r.sourceUrl} set={(d, v) => (d.recipe.sourceUrl = v || null)} placeholder="https://…" {...fp} />
        </div>
        <div className={`fl${flagClass(catFlag)}`}>
          <label className="sublabel" htmlFor="ed-cat">
            Category
          </label>
          <select
            id="ed-cat"
            className="txt"
            value={r.categoryId}
            onChange={(e) =>
              mut((d) => {
                d.recipe.categoryId = e.target.value;
                if (d.flags.categoryId) d.flags.categoryId.reviewed = true;
              })
            }
          >
            {vocab.categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <FlagNote path="categoryId" flag={catFlag} mut={mut} />
        </div>
        <div className={`fl${flagClass(iconFlag)}`}>
          <span className="sublabel">Icon</span>
          <div className="iconpick" role="group" aria-label="Icon">
            {Object.entries(vocab.icons).map(([id, paths]) => (
              <button
                key={id}
                type="button"
                title={id}
                aria-label={id}
                aria-pressed={r.icon === id}
                onClick={() =>
                  mut((d) => {
                    d.recipe.icon = id;
                    if (d.flags.icon) d.flags.icon.reviewed = true;
                  })
                }
              >
                <Icon paths={paths} />
              </button>
            ))}
          </div>
          <FlagNote path="icon" flag={iconFlag} mut={mut} />
        </div>
      </section>

      <section className="ed-sec">
        <h3 className="label">Ingredients</h3>
        {flags && draft.groupingInferred ? <p className="notice warn">The source didn&apos;t group its ingredients; the group names below are the AI&apos;s suggestion.</p> : null}
        {r.groups.map((g, gi) => {
          const gPrefix = `groups.${gi}.ingredients`;
          const ings = (d: Draft) => d.recipe.groups[gi]!.ingredients;
          return (
            <div className="ed-group" key={gi} data-group={gi}>
              <div className="ed-row">
                <Field label={`Group ${gi + 1} name`} path={`groups.${gi}.name`} value={g.name} set={(d, v) => (d.recipe.groups[gi]!.name = v)} placeholder="e.g. Sauce" {...fp} />
                <RowBtns i={gi} n={r.groups.length} label={`group ${g.name || gi + 1}`} move={moveList("groups", (d) => d.recipe.groups)} remove={() => removeFrom("groups", (d) => d.recipe.groups, gi)} />
              </div>
              {g.ingredients.map((ing, ii) => {
                const base = `${gPrefix}.${ii}`;
                const shopFlag = flags ? draft.flags[`${base}.shopping`] : undefined;
                return (
                  <div className="ed-ing" key={ii} data-ing={`${gi}-${ii}`}>
                    <div className="ed-row">
                      <Field aria={`Ingredient ${ii + 1}`} path={`${base}.displayText`} value={ing.displayText} set={(d, v) => (ings(d)[ii]!.displayText = v)} placeholder="e.g. 2 cups rice" {...fp} />
                      <RowBtns i={ii} n={g.ingredients.length} label={`ingredient ${ii + 1}`} move={moveList(gPrefix, ings)} remove={() => removeFrom(gPrefix, ings, ii)} />
                    </div>
                    <div className={`fl${flagClass(shopFlag)}`}>
                      <div className="ed-lines">
                        <span className="sublabel">On the shopping list as</span>
                        {ing.shopping.map((l, li) => {
                          const setLine = (fn: (x: typeof l) => void) =>
                            mut((d) => {
                              fn(ings(d)[ii]!.shopping[li]!);
                              const k = `${base}.shopping`;
                              if (d.flags[k]) d.flags[k] = { ...d.flags[k], reviewed: true };
                            });
                          return (
                            <div className="ed-line" key={li}>
                              <input className="txt" aria-label="Shopping item" value={l.item} placeholder="Item" onChange={(e) => setLine((x) => (x.item = e.target.value))} />
                              <QtyInput value={l.qty} onCommit={(q) => setLine((x) => (x.qty = q))} />
                              <input className="txt" aria-label="Unit" value={l.unit ?? ""} placeholder="unit" onChange={(e) => setLine((x) => (x.unit = e.target.value || null))} />
                              <select className="txt" aria-label="Store section" value={l.storeCategory} onChange={(e) => setLine((x) => (x.storeCategory = e.target.value))}>
                                {vocab.storeCategories.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.label}
                                  </option>
                                ))}
                              </select>
                              <span className="rowbtns">
                                <button
                                  type="button"
                                  aria-label="Remove shopping line"
                                  onClick={() =>
                                    mut((d) => {
                                      ings(d)[ii]!.shopping.splice(li, 1);
                                    })
                                  }
                                >
                                  ×
                                </button>
                              </span>
                            </div>
                          );
                        })}
                        <button
                          type="button"
                          className="addrow"
                          onClick={() =>
                            mut((d) => {
                              ings(d)[ii]!.shopping.push({ storeCategory: defaultStore, item: "", qty: null, unit: null });
                            })
                          }
                        >
                          + Shopping line
                        </button>
                      </div>
                      <FlagNote path={`${base}.shopping`} flag={shopFlag} mut={mut} />
                    </div>
                  </div>
                );
              })}
              <button type="button" className="addrow" onClick={() => appendTo(gPrefix, ings, { displayText: "", shopping: [] })}>
                + Ingredient
              </button>
            </div>
          );
        })}
        <button type="button" className="addrow" onClick={() => appendTo("groups", (d) => d.recipe.groups, { name: "", ingredients: [{ displayText: "", shopping: [] }] })}>
          + Ingredient group
        </button>
      </section>

      <section className="ed-sec">
        <h3 className="label">Instructions</h3>
        {r.steps.map((st, si) => (
          <div className="ed-step" key={si} data-step={si}>
            <span className="num">{si + 1}</span>
            <div className="editor" style={{ gap: 6 }}>
              <Field aria={`Step ${si + 1} subtitle`} path={`steps.${si}.subtitle`} value={st.subtitle} set={(d, v) => (d.recipe.steps[si]!.subtitle = v || null)} placeholder="Subtitle (optional)" {...fp} />
              <Field aria={`Step ${si + 1}`} path={`steps.${si}.text`} value={st.text} set={(d, v) => (d.recipe.steps[si]!.text = v)} multiline placeholder="What to do" {...fp} />
              <Field aria={`Step ${si + 1} timer`} path={`steps.${si}.timer`} value={st.timer} set={(d, v) => (d.recipe.steps[si]!.timer = v || null)} placeholder="Timer (optional), e.g. 20 minutes" {...fp} />
            </div>
            <RowBtns i={si} n={r.steps.length} label={`step ${si + 1}`} move={moveList("steps", (d) => d.recipe.steps)} remove={() => removeFrom("steps", (d) => d.recipe.steps, si)} />
          </div>
        ))}
        <button type="button" className="addrow" onClick={() => appendTo("steps", (d) => d.recipe.steps, { subtitle: null, text: "", timer: null })}>
          + Step
        </button>
      </section>

      <section className="ed-sec">
        <h3 className="label">Notes</h3>
        {r.notes.map((n, ni) => (
          <div className="ed-row" key={ni}>
            <Field aria={`Note ${ni + 1}`} path={`notes.${ni}`} value={n} set={(d, v) => (d.recipe.notes[ni] = v)} multiline {...fp} />
            <RowBtns i={ni} n={r.notes.length} label={`note ${ni + 1}`} move={moveList("notes", (d) => d.recipe.notes)} remove={() => removeFrom("notes", (d) => d.recipe.notes, ni)} />
          </div>
        ))}
        <button type="button" className="addrow" onClick={() => appendTo("notes", (d) => d.recipe.notes, "")}>
          + Note
        </button>
      </section>
    </div>
  );
}

/** Number of highlighted fields still waiting for a look. */
export const openFlagCount = (d: Draft) => Object.values(d.flags).filter(openFlag).length;
