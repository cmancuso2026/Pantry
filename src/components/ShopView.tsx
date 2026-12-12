"use client";

import { useMemo, useState } from "react";
import type { AppData, Me } from "@/lib/types";
import { ADDED_LABEL, buildList, splitStaples, fmtNum, guessSection, listText, MULTIPLIERS, sectionOptions, servesNumber, servingsLabel, shortTitle } from "@/lib/shopping";
import { factorsOf } from "@/lib/list";
import { searchRecipes } from "@/lib/search";
import { CheckIcon, Icon } from "./Icon";
import { useToast } from "./Toast";
import { DestPicker, type Dest } from "./DestPicker";
import type { useShoppingList } from "./useShoppingList";

interface Props {
  data: AppData;
  me: Me | null;
  q: string;
  shop: ReturnType<typeof useShoppingList>;
  catIconPaths: (k: string) => string | undefined;
}

type SlackStatus = { msg: string; kind?: "ok" | "err"; link?: string; preview?: string } | null;

export function ShopView({ data, me, q, shop, catIconPaths }: Props) {
  const { recipes, categories, storeCategories } = data;
  const toast = useToast();
  const { list, catalog, change, forget } = shop;
  const shopRecipes = list.recipes.map((r) => r.id).filter((id) => recipes.some((r) => r.id === id));
  const shopDone = list.checked;
  const factors = factorsOf(list);
  const sections = useMemo(() => sectionOptions(storeCategories), [storeCategories]);
  const [newItem, setNewItem] = useState("");
  const [newSection, setNewSection] = useState("");
  const [editQuick, setEditQuick] = useState(false);
  const [editing, setEditing] = useState(false);
  const [slackOpen, setSlackOpen] = useState(false);
  const [slackDest, setSlackDest] = useState<Dest | null>(null);
  const [slackStatus, setSlackStatus] = useState<SlackStatus>(null);
  const [sending, setSending] = useState(false);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);

  const dest: Dest = slackDest ?? me?.slackDest ?? { id: null, name: "Your Slack DM" };
  const allCats = useMemo(
    () => buildList(shopRecipes, recipes, storeCategories, [], { factors, extras: list.items }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shopRecipes.join(","), JSON.stringify(factors), list.items, recipes, storeCategories],
  );
  // Pantry staples are left off the list (and the copied/Slack text) unless shown.
  const { cats: listCats, hidden } = useMemo(
    () => (list.showStaples ? { cats: allCats, hidden: [] } : splitStaples(allCats, list.staples)),
    [allCats, list.showStaples, list.staples],
  );
  const staples = new Set(list.staples);
  const cats = editing ? allCats : listCats;
  const added = new Set(list.items.map((i) => i.name.trim().toLowerCase()));
  const textOpts = { factors, addedCount: list.items.length };

  const query = q.trim();
  const show = query ? new Set(searchRecipes(recipes, query).map((h) => h.r.id)) : null;

  const toggleDone = (k: string) => change({ op: "toggleChecked", key: k });
  const markCat = (keys: string[]) => change({ op: "setChecked", keys, on: !keys.every((k) => shopDone.includes(k)) });
  const addItems = (names: string[], section?: string) => {
    const items = names.map((n) => n.trim()).filter(Boolean).map((name) => ({ name, section: section || guessSection(name, catalog, recipes) }));
    if (items.length) change({ op: "addItems", items });
  };

  const copy = () => {
    const text = listText(false, listCats, shopRecipes, recipes, shopDone, textOpts);
    if (!text) {
      toast("Add something to the list first");
      return;
    }
    const fallback = () => {
      setCopyFallback(text);
      toast("Select the text below to copy");
    };
    try {
      navigator.clipboard.writeText(text).then(() => toast("Copied. Paste it into Notes."), fallback);
    } catch {
      fallback();
    }
  };

  const sendSlack = async () => {
    const text = listText(true, listCats, shopRecipes, recipes, shopDone, textOpts);
    if (!text) {
      setSlackStatus({ msg: "Add something to the list first.", kind: "err" });
      return;
    }
    if (sending) return;
    setSending(true);
    setSlackStatus({ msg: "Sending…" });
    try {
      const res = await fetch("/api/slack/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, destinationId: dest.id }),
      });
      const r = await res.json();
      if (r.ok && r.sent) setSlackStatus({ msg: `Sent to ${dest.name}.`, kind: "ok", link: r.permalink });
      else if (r.ok) setSlackStatus({ msg: r.reason, kind: "ok", preview: r.preview?.text });
      else setSlackStatus({ msg: r.error ?? "Slack didn't answer. Check whether it went through before trying again.", kind: "err" });
    } catch {
      setSlackStatus({ msg: "Slack didn't answer. Check whether it went through before trying again.", kind: "err" });
    }
    setSending(false);
  };

  const anyChoice = categories.some((c) => recipes.some((r) => r.categoryId === c.id && (!show || show.has(r.id))));

  return (
    <div id="viewShop" className="shop">
      <section className="panel">
        <div className="panel-head">
          <h2>1. Pick recipes</h2>
          <p id="pickCount">{shopRecipes.length ? `${shopRecipes.length} selected` : "Nothing selected yet"}</p>
        </div>
        <div id="choose">
          {categories.map((c) => {
            const list = recipes.filter((r) => r.categoryId === c.id && (!show || show.has(r.id)));
            if (!list.length) return null;
            return (
              <div className="choose-cat" key={c.id}>
                <h3>
                  <Icon paths={catIconPaths(c.id)} width={1.8} />
                  {c.label}
                </h3>
                <div className="choose">
                  {list.map((r) => (
                    <button type="button" key={r.id} data-id={r.id} aria-pressed={shopRecipes.includes(r.id)} onClick={() => change({ op: "toggleRecipe", id: r.id })}>
                      <span className="box">
                        <CheckIcon />
                      </span>
                      <span className="t">
                        {shortTitle(r.title)}
                        <span className="s">{r.serves ? "Serves " + r.serves : c.label}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
          {!anyChoice ? <p className="empty">No recipes match &quot;{query}&quot;.</p> : null}
        </div>
      </section>

      <section className="panel" id="addPanel">
        <div className="panel-head">
          <h2>2. Add your own items</h2>
          {catalog.length ? (
            <button className="pillbtn" type="button" id="editQuick" aria-pressed={editQuick} onClick={() => setEditQuick((e) => !e)}>
              {editQuick ? "Done" : "Edit"}
            </button>
          ) : null}
        </div>
        <form
          className="row"
          id="addItemForm"
          onSubmit={(e) => {
            e.preventDefault();
            // "salt, pepper and chicken bouillon" adds three items; a single name is added as typed.
            const parts = newItem.includes(",") ? newItem.split(/,|\band\b/i) : [newItem];
            addItems(parts, newSection || undefined);
            setNewItem("");
            setNewSection("");
          }}
        >
          <input className="txt" id="addItem" type="text" placeholder="Add an item (e.g. chicken bouillon)" autoComplete="off" aria-label="Item to add" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
          <select className="txt" id="addSection" aria-label="Store section" value={newSection} onChange={(e) => setNewSection(e.target.value)}>
            <option value="">Auto section</option>
            {sections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
          <button className="pillbtn" type="submit">
            Add
          </button>
        </form>
        {catalog.length ? (
          <>
            <p className="empty" style={{ margin: "12px 0 8px", fontSize: ".9rem" }}>
              {editQuick ? "Tap × to take an item off this quick-add list." : "Tap to put on the list; tap again to take it off."}
            </p>
            <div className="chips" id="quickItems">
              {catalog.map((c) =>
                editQuick ? (
                  <span className="chip" key={c.key}>
                    {c.name}
                    <button type="button" aria-label={`Forget ${c.name}`} onClick={() => forget(c.name)}>
                      ×
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="fchip"
                    key={c.key}
                    data-quick={c.key}
                    aria-pressed={added.has(c.key)}
                    onClick={() => (added.has(c.key) ? change({ op: "removeItems", names: [c.name] }) : change({ op: "addItems", items: [{ name: c.name, section: c.section }] }))}
                  >
                    {c.name}
                  </button>
                ),
              )}
            </div>
          </>
        ) : null}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>3. Your list</h2>
          <div className="list-actions">
            <button className="pillbtn" type="button" id="copyList" onClick={copy}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
              </svg>
              Copy list
            </button>
            {me?.owner && me.slackConfigured ? (
              <button className="pillbtn" type="button" id="slackOpen" onClick={() => setSlackOpen((o) => !o)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12l16-8-6 16-2-6-8-2z" />
                </svg>
                Send to Slack
              </button>
            ) : null}
            <button
              className="pillbtn"
              type="button"
              id="clearList"
              onClick={() => {
                change({ op: "clear" });
                toast("List cleared");
              }}
            >
              Clear all
            </button>
          </div>
        </div>
        {slackOpen ? (
          <div className="subpanel" id="slackBox" style={{ margin: "0 0 14px", borderTop: 0, paddingTop: 0 }}>
            <DestPicker
              dest={dest}
              onPick={(d) => {
                setSlackDest(d);
                fetch("/api/slack/destination", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(d) }).catch(() => {});
              }}
            />
            <div className="row">
              <button className="primary" type="button" id="slackSend" disabled={sending} onClick={sendSlack}>
                Send list to Slack
              </button>
            </div>
            <p className={`status${slackStatus?.kind ? " " + slackStatus.kind : ""}`} id="slackStatus" role="status">
              {slackStatus?.msg}
              {slackStatus?.link ? (
                <>
                  {" "}
                  <a href={slackStatus.link} target="_blank" rel="noopener noreferrer">
                    Open in Slack
                  </a>
                </>
              ) : null}
            </p>
            {slackStatus?.preview ? <pre className="preview">{slackStatus.preview}</pre> : null}
          </div>
        ) : null}
        {shop.error ? (
          <p className="status err" role="alert" style={{ marginBottom: 12 }}>
            {shop.error}
          </p>
        ) : null}
        {shopRecipes.length ? (
          <div className="servings" id="servings">
            {shopRecipes.map((id) => {
              const r = recipes.find((x) => x.id === id)!;
              const f = factors[id] ?? 1;
              const n = servesNumber(r.serves);
              return (
                <div className="srow" key={id} data-recipe={id}>
                  <span className="sname">{shortTitle(r.title)}</span>
                  {n ? (
                    <span className="stepper">
                      <button type="button" aria-label={`Fewer servings of ${shortTitle(r.title)}`} disabled={n * f <= 1} onClick={() => change({ op: "setFactor", id, factor: Math.max(1, Math.round(n * f) - 1) / n })}>
                        −
                      </button>
                      <span className="sval" aria-live="polite">
                        {servingsLabel(r.serves, f)}
                      </span>
                      <button type="button" aria-label={`More servings of ${shortTitle(r.title)}`} disabled={n * f >= n * 20} onClick={() => change({ op: "setFactor", id, factor: (Math.round(n * f) + 1) / n })}>
                        +
                      </button>
                    </span>
                  ) : (
                    <select className="txt" aria-label={`Amount of ${shortTitle(r.title)}`} value={String(f)} onChange={(e) => change({ op: "setFactor", id, factor: Number(e.target.value) })}>
                      {[...new Set([...MULTIPLIERS, f])].sort((a, b) => a - b).map((m) => (
                        <option key={m} value={m}>
                          {fmtNum(m)}× {r.serves ? `(serves ${r.serves} at 1×)` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="sremove" aria-label={`Take ${shortTitle(r.title)} off the list`} onClick={() => change({ op: "toggleRecipe", id })}>
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        ) : null}
        {allCats.length ? (
          <div className="staples" id="staples">
            <button type="button" className="stapletoggle" id="showStaples" aria-pressed={list.showStaples} onClick={() => change({ op: "showStaples", on: !list.showStaples })}>
              <span className="box">
                <CheckIcon />
              </span>
              Include pantry staples
            </button>
            <span className="staplenote" id="stapleNote">
              {list.showStaples
                ? "Salt, pepper, oil and other things you likely have are on the list."
                : hidden.length
                  ? `Left off (you likely have these): ${[...new Set(hidden.map((i) => i.name))].join(", ")}`
                  : "Salt, pepper, oil and other things you likely have are left off."}
            </span>
            <button className="pillbtn" type="button" id="editItems" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
              {editing ? "Done editing" : "Edit items"}
            </button>
          </div>
        ) : null}
        {editing ? (
          <p className="empty" style={{ marginBottom: 12, fontSize: ".9rem" }}>
            Tap <b>Staple</b> on anything you always have at home; it&apos;s left off the list from now on. Your own items can also change section or come off.
          </p>
        ) : null}
        <p className="empty" style={{ marginBottom: 12, fontSize: ".9rem" }}>
          Tap an item to cross it off once it&apos;s in the cart or you already have it. Copy and Slack skip crossed-off items.
        </p>
        <div id="shopList">
          {!cats.length ? (
            <p className="empty">Pick recipes or add your own items above; they show up here, combined and sorted by store section.</p>
          ) : (
            <div className="cats">
              {cats.map((c) => {
                const keys = c.items.map((i) => i.key);
                const allDone = keys.every((k) => shopDone.includes(k));
                const left = c.items.filter((i) => !shopDone.includes(i.key)).length;
                return (
                  <div className={`cat${allDone ? " alldone" : ""}`} key={c.k} data-cat={c.k}>
                    <h3>
                      {c.label} <span>{allDone ? "done" : left + " left"}</span>
                      <button type="button" className={`markall${allDone ? " done" : ""}`} data-cat={c.k} onClick={() => markCat(keys)}>
                        {allDone ? "Undo" : "Mark all"}
                      </button>
                    </h3>
                    <ul>
                      {c.items.map((i) => {
                        const mine = i.from.includes(ADDED_LABEL) ? list.items.find((x) => x.name.trim().toLowerCase() === i.name.toLowerCase()) : undefined;
                        return (
                          <li key={i.key} className={editing ? `editing${staples.has(i.name.toLowerCase()) ? " staple" : ""}` : undefined}>
                            <button type="button" className="item" data-key={i.key} aria-pressed={shopDone.includes(i.key)} onClick={() => toggleDone(i.key)}>
                              <span className="box">
                                <CheckIcon />
                              </span>
                              <span>
                                <span className="name">{i.name}</span>
                                <span className="from">{i.from.join(", ")}</span>
                              </span>
                              <span className="amt">{i.amount}</span>
                            </button>
                            {editing ? (
                              <span className="itemedit">
                                <button
                                  type="button"
                                  className="staplebtn"
                                  aria-pressed={staples.has(i.name.toLowerCase())}
                                  aria-label={`Pantry staple: ${i.name}`}
                                  onClick={() => change({ op: "setStaple", name: i.name, on: !staples.has(i.name.toLowerCase()) })}
                                >
                                  Staple
                                </button>
                                {mine ? (
                                  <>
                                <select className="txt" aria-label={`Section for ${mine.name}`} value={mine.section} onChange={(e) => change({ op: "setSection", name: mine.name, section: e.target.value })}>
                                  {sections.map((sc) => (
                                    <option key={sc.id} value={sc.id}>
                                      {sc.label}
                                    </option>
                                  ))}
                                </select>
                                <button type="button" className="sremove" aria-label={`Remove ${mine.name}`} onClick={() => change({ op: "removeItems", names: [mine.name] })}>
                                  ×
                                </button>
                                  </>
                                ) : null}
                              </span>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {copyFallback !== null ? (
          <textarea className="copyfail" readOnly aria-label="Shopping list text" value={copyFallback} autoFocus onFocus={(e) => e.currentTarget.select()} />
        ) : null}
      </section>

    </div>
  );
}
