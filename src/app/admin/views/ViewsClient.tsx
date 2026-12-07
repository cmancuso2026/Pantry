"use client";

import { useMemo, useState } from "react";
import { slugify } from "@/lib/recipe/draft";
import type { RecipeSnapshot } from "@/lib/recipe/schema";
import { ACCENTS, applyView, emptyView, LAYOUT_LABELS, LAYOUTS, SORT_LABELS, SORTS, type AccentKey, type ViewConfig, type ViewInput } from "@/lib/views";

type TagRow = { id: string; label: string; count: number };
interface Props {
  initialViews: ViewConfig[];
  initialTags: TagRow[];
  categories: { id: string; label: string }[];
  recipes: RecipeSnapshot[];
  recipeTags: Record<string, string[]>;
}

async function call(url: string, method: string, body?: unknown) {
  const res = await fetch(url, { method, headers: body !== undefined ? { "Content-Type": "application/json" } : undefined, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, data };
}

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

export function ViewsClient({ initialViews, initialTags, categories, recipes, recipeTags }: Props) {
  const [views, setViews] = useState(initialViews);
  const [tags, setTags] = useState(initialTags);
  const [editing, setEditing] = useState<{ id: string | null; input: ViewInput; slugTouched: boolean } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [newTag, setNewTag] = useState("");

  const matches = useMemo(() => (editing ? applyView(recipes, recipeTags, editing.input).length : 0), [editing, recipes, recipeTags]);
  const set = (patch: Partial<ViewInput>) => editing && setEditing({ ...editing, input: { ...editing.input, ...patch } });
  const setFilter = (patch: Partial<ViewInput["filter"]>) => editing && set({ filter: { ...editing.input.filter, ...patch } });
  const setOpt = (patch: Partial<ViewInput["options"]>) => editing && set({ options: { ...editing.input.options, ...patch } });

  const save = async () => {
    if (!editing) return;
    setBusy(true);
    setMsg(null);
    const r = editing.id ? await call(`/api/admin/views/${editing.id}`, "PUT", editing.input) : await call("/api/admin/views", "POST", editing.input);
    setBusy(false);
    if (r.ok) {
      setViews(r.data.views);
      setEditing(null);
      setMsg({ ok: true, text: "View saved." });
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't save the view." });
  };

  const remove = async (v: ViewConfig) => {
    if (!confirm(`Delete the view "${v.name}"? Recipes aren't affected.`)) return;
    const r = await call(`/api/admin/views/${v.id}`, "DELETE");
    if (r.ok) setViews(r.data.views);
    else setMsg({ ok: false, text: r.data.error ?? "Couldn't delete." });
  };

  const move = async (v: ViewConfig, dir: -1 | 1) => {
    const r = await call(`/api/admin/views/${v.id}/move`, "POST", { dir });
    if (r.ok) setViews(r.data.views);
  };

  const addTag = async () => {
    if (!newTag.trim()) return;
    const r = await call("/api/admin/tags", "POST", { label: newTag });
    if (r.ok) {
      setTags(r.data.tags.map((t: { id: string; label: string; _count: { recipes: number } }) => ({ id: t.id, label: t.label, count: t._count.recipes })));
      setNewTag("");
    } else setMsg({ ok: false, text: r.data.error ?? "Couldn't add the tag." });
  };

  const removeTag = async (t: TagRow) => {
    if (!confirm(`Delete the tag "${t.label}"? It comes off ${t.count} recipe${t.count === 1 ? "" : "s"}.`)) return;
    const r = await call(`/api/admin/tags/${t.id}`, "DELETE");
    if (r.ok) setTags(r.data.tags.map((x: { id: string; label: string; _count: { recipes: number } }) => ({ id: x.id, label: x.label, count: x._count.recipes })));
  };

  const e = editing?.input;

  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Views</h2>
          <p>Each view is its own page with a layout, filters and a colour. The default view is the home page.</p>
        </div>
        {views.length ? (
          <ul className="admin-list" aria-label="Views">
            {views.map((v, i) => (
              <li key={v.id} data-view={v.slug}>
                <div>
                  <a className="t" href={v.isDefault ? "/" : `/v/${v.slug}`}>
                    {v.accent ? <span className="swatch" style={{ background: ACCENTS[v.accent].accent }} aria-hidden /> : null}
                    {v.name}
                  </a>
                  <small>
                    {LAYOUT_LABELS[v.layout]} · /v/{v.slug} · {applyView(recipes, recipeTags, v).length} recipes
                  </small>
                </div>
                <div className="actions">
                  {v.isDefault ? <span className="tag ok">Home page</span> : null}
                  <button className="secondary" type="button" aria-label={`Move ${v.name} up`} disabled={i === 0} onClick={() => move(v, -1)}>
                    ↑
                  </button>
                  <button className="secondary" type="button" aria-label={`Move ${v.name} down`} disabled={i === views.length - 1} onClick={() => move(v, 1)}>
                    ↓
                  </button>
                  <button className="secondary" type="button" onClick={() => setEditing({ id: v.id, input: { ...v }, slugTouched: true })}>
                    Edit
                  </button>
                  <button className="secondary danger" type="button" onClick={() => remove(v)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No views yet, so the home page is the flip card for every recipe.</p>
        )}
        {!editing ? (
          <div className="actions" style={{ marginTop: 14 }}>
            <button className="primary" type="button" onClick={() => setEditing({ id: null, input: emptyView(), slugTouched: false })}>
              New view
            </button>
          </div>
        ) : null}
        {msg && !editing ? <p className={`status ${msg.ok ? "ok" : "err"}`} role="status">{msg.text}</p> : null}
      </section>

      {editing && e ? (
        <section className="panel" aria-label={editing.id ? "Edit view" : "New view"}>
          <div className="panel-head">
            <h2>{editing.id ? `Edit “${views.find((v) => v.id === editing.id)?.name ?? e.name}”` : "New view"}</h2>
            <p data-testid="match-count">
              Shows {matches} of {recipes.length} recipes
            </p>
          </div>
          <div className="formgrid">
            <div className="field">
              <label htmlFor="v-name">Name</label>
              <input
                id="v-name"
                className="txt"
                value={e.name}
                maxLength={60}
                onChange={(ev) => setEditing({ ...editing, input: { ...e, name: ev.target.value, slug: editing.slugTouched ? e.slug : slugify(ev.target.value).slice(0, 60) } })}
              />
            </div>
            <div className="field">
              <label htmlFor="v-slug">Address</label>
              <input id="v-slug" className="txt" value={e.slug} maxLength={60} onChange={(ev) => setEditing({ ...editing, slugTouched: true, input: { ...e, slug: ev.target.value } })} />
            </div>
            <div className="field">
              <label htmlFor="v-layout">Layout</label>
              <select id="v-layout" className="txt" value={e.layout} onChange={(ev) => set({ layout: ev.target.value as ViewInput["layout"] })}>
                {LAYOUTS.map((l) => (
                  <option key={l} value={l}>
                    {LAYOUT_LABELS[l]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="v-sort">Order</label>
              <select id="v-sort" className="txt" value={e.sort} onChange={(ev) => set({ sort: ev.target.value as ViewInput["sort"] })}>
                {SORTS.map((s) => (
                  <option key={s} value={s}>
                    {SORT_LABELS[s]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <fieldset className="vfield">
            <legend>Colour</legend>
            <div className="chips">
              <label className="check">
                <input type="radio" name="accent" checked={e.accent === null} onChange={() => set({ accent: null })} /> Default
              </label>
              {(Object.keys(ACCENTS) as AccentKey[]).map((k) => (
                <label key={k} className="check">
                  <input type="radio" name="accent" checked={e.accent === k} onChange={() => set({ accent: k })} />
                  <span className="swatch" style={{ background: ACCENTS[k].accent }} aria-hidden />
                  {ACCENTS[k].label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="vfield">
            <legend>Categories (none ticked = all)</legend>
            <div className="chips">
              {categories.map((c) => (
                <label key={c.id} className="check">
                  <input type="checkbox" checked={e.filter.categories.includes(c.id)} onChange={() => setFilter({ categories: toggle(e.filter.categories, c.id) })} /> {c.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="vfield">
            <legend>Tags (any of)</legend>
            {tags.length ? (
              <div className="chips">
                {tags.map((t) => (
                  <label key={t.id} className="check">
                    <input type="checkbox" checked={e.filter.tags.includes(t.id)} onChange={() => setFilter({ tags: toggle(e.filter.tags, t.id) })} /> {t.label}
                  </label>
                ))}
              </div>
            ) : (
              <p className="status">No tags yet. Add some below.</p>
            )}
          </fieldset>

          <div className="formgrid">
            <div className="field">
              <label htmlFor="v-max">Max total time (minutes)</label>
              <input
                id="v-max"
                className="txt"
                type="number"
                min={1}
                inputMode="numeric"
                value={e.filter.maxMinutes ?? ""}
                onChange={(ev) => setFilter({ maxMinutes: ev.target.value ? Math.max(1, Math.round(Number(ev.target.value))) : null })}
              />
            </div>
            <div className="field">
              <label htmlFor="v-source">Source contains</label>
              <input id="v-source" className="txt" value={e.filter.source} maxLength={100} onChange={(ev) => setFilter({ source: ev.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="v-ing">Uses ingredient</label>
              <input id="v-ing" className="txt" value={e.filter.ingredient} maxLength={100} onChange={(ev) => setFilter({ ingredient: ev.target.value })} />
            </div>
          </div>
          {e.filter.maxMinutes !== null ? <p className="status">Recipes without a total time aren&apos;t shown when a time limit is set.</p> : null}

          <fieldset className="vfield">
            <legend>Show</legend>
            <div className="chips">
              <label className="check">
                <input type="checkbox" checked={e.options.showNotes} onChange={(ev) => setOpt({ showNotes: ev.target.checked })} /> Notes
              </label>
              <label className="check">
                <input type="checkbox" checked={e.options.showSource} onChange={(ev) => setOpt({ showSource: ev.target.checked })} /> Source
              </label>
              <label className="check">
                <input type="checkbox" checked={e.options.showShopping} onChange={(ev) => setOpt({ showShopping: ev.target.checked })} /> Shopping list
              </label>
              <label className="check">
                <input type="checkbox" checked={e.isDefault} onChange={(ev) => set({ isDefault: ev.target.checked })} /> Use as the home page
              </label>
            </div>
          </fieldset>

          <div className="actions" style={{ marginTop: 14 }}>
            <button className="primary" type="button" disabled={busy} onClick={save}>
              {busy ? "Saving…" : "Save view"}
            </button>
            <button className="secondary" type="button" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
          {msg && !msg.ok ? <p className="status err" role="alert">{msg.text}</p> : null}
        </section>
      ) : null}

      <section className="panel">
        <div className="panel-head">
          <h2>Tags</h2>
          <p>Labels for grouping recipes in views. Assign them on the Recipes page.</p>
        </div>
        <div className="chips" aria-label="Tags">
          {tags.map((t) => (
            <span key={t.id} className="chip">
              {t.label} <small>&nbsp;{t.count}</small>
              <button type="button" aria-label={`Delete tag ${t.label}`} onClick={() => removeTag(t)}>
                ×
              </button>
            </span>
          ))}
        </div>
        <form
          className="actions"
          style={{ marginTop: 12 }}
          onSubmit={(ev) => {
            ev.preventDefault();
            addTag();
          }}
        >
          <input className="txt" style={{ width: "auto", flex: "1 1 200px" }} aria-label="New tag" placeholder="New tag, e.g. Weeknight" value={newTag} maxLength={40} onChange={(ev) => setNewTag(ev.target.value)} />
          <button className="secondary" type="submit">
            Add tag
          </button>
        </form>
      </section>
    </>
  );
}
