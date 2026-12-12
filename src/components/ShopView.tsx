"use client";

import { useMemo, useState } from "react";
import type { AppData, Me } from "@/lib/types";
import { ADDED_LABEL, buildList, splitStaples, fmtNum, guessSection, listText, MULTIPLIERS, sectionOptions, servesNumber, servingsLabel, shortTitle } from "@/lib/shopping";
import { factorsOf, listExtras } from "@/lib/list";
import { searchRecipes } from "@/lib/search";
import { CheckIcon, Icon } from "./Icon";
import { useToast } from "./Toast";
import { DestPicker, type Dest } from "./DestPicker";
import { useLocalState } from "./useLocalState";
import type { useShoppingList } from "./useShoppingList";

interface Props {
  data: AppData;
  me: Me | null;
  shop: ReturnType<typeof useShoppingList>;
  catIconPaths: (k: string) => string | undefined;
}

type SlackStatus = { msg: string; kind?: "ok" | "err"; link?: string; preview?: string } | null;

/**
 * Shopping tab. Layout: the list is the main column (add bar, usuals, items by store
 * section, crossed-off items folded away at the bottom); the meals on the list and the
 * recipe picker sit beside it on wide screens and above it on phones.
 */
export function ShopView({ data, me, shop, catIconPaths }: Props) {
  const { recipes, categories, storeCategories } = data;
  const toast = useToast();
  const { list, catalog, groups, change, forget } = shop;
  const shopRecipes = list.recipes.map((r) => r.id).filter((id) => recipes.some((r) => r.id === id));
  const shopDone = list.checked;
  const factors = factorsOf(list);
  const sections = useMemo(() => sectionOptions(storeCategories), [storeCategories]);
  const [newItem, setNewItem] = useState("");
  const [editQuick, setEditQuick] = useState(false);
  const [editing, setEditing] = useState(false);
  const [pickOpen, setPickOpen] = useState<boolean | null>(null);
  const [pickQ, setPickQ] = useState("");
  const [doneOpen, setDoneOpen] = useState(false);
  const [showFrom, setShowFrom] = useLocalState("shopShowFrom", false);
  const [slackOpen, setSlackOpen] = useState(false);
  const [slackDest, setSlackDest] = useState<Dest | null>(null);
  const [slackStatus, setSlackStatus] = useState<SlackStatus>(null);
  const [sending, setSending] = useState(false);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);

  const dest: Dest = slackDest ?? me?.slackDest ?? { id: null, name: "Your Slack DM" };
  const { extras, keepFrom } = useMemo(() => listExtras(list, groups, ADDED_LABEL), [list, groups]);
  const pickedGroups = groups.filter((g) => list.groups.includes(g.id));
  const allCats = useMemo(
    () => buildList(shopRecipes, recipes, storeCategories, [], { factors, extras }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [shopRecipes.join(","), JSON.stringify(factors), extras, recipes, storeCategories],
  );
  // Pantry staples are left off the list (and the copied/Slack text) unless shown.
  const { cats: listCats, hidden } = useMemo(
    () => (list.showStaples ? { cats: allCats, hidden: [] } : splitStaples(allCats, list.staples, keepFrom)),
    [allCats, list.showStaples, list.staples, keepFrom],
  );
  const staples = new Set(list.staples);
  const cats = editing ? allCats : listCats;
  const hiddenNames = [...new Set(hidden.map((i) => i.name))];
  const added = new Set(list.items.map((i) => i.name.trim().toLowerCase()));
  const textOpts = { factors, addedCount: list.items.length, groupNames: pickedGroups.map((g) => g.name) };
  const done = new Set(shopDone);

  const allItems = cats.flatMap((c) => c.items);
  const doneItems = allItems.filter((i) => done.has(i.key));
  const total = allItems.length;
  const left = total - doneItems.length;
  const openCats = cats.map((c) => ({ ...c, items: c.items.filter((i) => !done.has(i.key)) })).filter((c) => c.items.length);

  // The picker starts open while nothing is picked; after that it's a tap away.
  const showPicker = pickOpen ?? !(shopRecipes.length || pickedGroups.length);
  const query = pickQ.trim();
  const show = query ? new Set(searchRecipes(recipes, query).map((h) => h.r.id)) : null;
  const anyChoice = categories.some((c) => recipes.some((r) => r.categoryId === c.id && (!show || show.has(r.id))));

  const toggleDone = (k: string) => change({ op: "toggleChecked", key: k });
  const markCat = (keys: string[]) => change({ op: "setChecked", keys, on: true });
  const addItems = (names: string[]) => {
    const items = names.map((n) => n.trim()).filter(Boolean).map((name) => ({ name, section: guessSection(name, catalog, recipes) }));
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

  const renderItem = (i: (typeof allItems)[number]) => {
    const isAdded = i.from.includes(ADDED_LABEL);
    const mine = isAdded ? list.items.find((x) => x.name.trim().toLowerCase() === i.name.toLowerCase()) : undefined;
    const from = i.from.filter((f) => f !== ADDED_LABEL);
    return (
      <li key={i.key} className={editing ? `editing${staples.has(i.name.toLowerCase()) ? " staple" : ""}` : undefined}>
        <button type="button" className="item" data-key={i.key} aria-pressed={done.has(i.key)} onClick={() => toggleDone(i.key)}>
          <span className="box">
            <CheckIcon />
          </span>
          <span className="iname">
            <span className="name">{i.name}</span>
            {showFrom && from.length ? <span className="from">{from.map(shortTitle).join(", ")}</span> : null}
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
  };

  return (
    <div id="viewShop" className="shop2">
      <aside className="meals" aria-label="Meals on this list">
        <div className="meals-head">
          <h2>Meals</h2>
          <button type="button" className="pillbtn" id="pickToggle" aria-expanded={showPicker} aria-controls="picker" onClick={() => setPickOpen(!showPicker)}>
            {showPicker ? "Done" : "+ Add recipes"}
          </button>
        </div>

        {shopRecipes.length ? (
          <ul className="servings" id="servings">
            {shopRecipes.map((id) => {
              const r = recipes.find((x) => x.id === id)!;
              const f = factors[id] ?? 1;
              const n = servesNumber(r.serves);
              const t = shortTitle(r.title);
              return (
                <li className="srow" key={id} data-recipe={id}>
                  <span className="sname">{t}</span>
                  {n ? (
                    <span className="stepper">
                      <button type="button" aria-label={`Fewer servings of ${t}`} disabled={n * f <= 1} onClick={() => change({ op: "setFactor", id, factor: Math.max(1, Math.round(n * f) - 1) / n })}>
                        −
                      </button>
                      <span className="sval" aria-live="polite">
                        {servingsLabel(r.serves, f)}
                      </span>
                      <button type="button" aria-label={`More servings of ${t}`} disabled={n * f >= n * 20} onClick={() => change({ op: "setFactor", id, factor: (Math.round(n * f) + 1) / n })}>
                        +
                      </button>
                    </span>
                  ) : (
                    <select className="txt mult" aria-label={`Amount of ${t}`} value={String(f)} onChange={(e) => change({ op: "setFactor", id, factor: Number(e.target.value) })}>
                      {[...new Set([...MULTIPLIERS, f])].sort((a, b) => a - b).map((m) => (
                        <option key={m} value={m}>
                          {fmtNum(m)}×{r.serves ? ` (serves ${r.serves})` : ""}
                        </option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="sremove" aria-label={`Take ${t} off the list`} onClick={() => change({ op: "toggleRecipe", id })}>
                    ×
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}
        {pickedGroups.length ? (
          <ul className="servings" id="pickedGroups">
            {pickedGroups.map((g) => (
              <li className="srow" key={g.id} data-group={g.id}>
                <span className="sname">{g.name}</span>
                <span className="quiet">
                  {g.items.length} item{g.items.length === 1 ? "" : "s"}
                </span>
                <button type="button" className="sremove" aria-label={`Take ${g.name} off the list`} onClick={() => change({ op: "toggleGroup", id: g.id })}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {!shopRecipes.length && !pickedGroups.length && !showPicker ? <p className="quiet">No recipes on the list.</p> : null}

        <div id="picker" className="picker" hidden={!showPicker}>
          <input className="txt" id="pickFilter" type="search" placeholder="Find a recipe" aria-label="Find a recipe" autoComplete="off" value={pickQ} onChange={(e) => setPickQ(e.target.value)} />
          <p className="sr-only" id="pickCount" aria-live="polite">
            {shopRecipes.length ? `${shopRecipes.length} selected` : "Nothing selected yet"}
          </p>
          <div id="choose">
            {groups.length && !query ? (
              <div className="choose-cat" key="groups">
                <h3>Your groups</h3>
                <div className="choose">
                  {groups.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      data-group={g.id}
                      aria-pressed={list.groups.includes(g.id)}
                      onClick={() => {
                        setPickOpen(true);
                        change({ op: "toggleGroup", id: g.id });
                      }}
                    >
                      <span className="box">
                        <CheckIcon />
                      </span>
                      <span className="t">{g.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {categories.map((c) => {
              const rs = recipes.filter((r) => r.categoryId === c.id && (!show || show.has(r.id)));
              if (!rs.length) return null;
              return (
                <div className="choose-cat" key={c.id}>
                  <h3>
                    <Icon paths={catIconPaths(c.id)} width={1.8} />
                    {c.label}
                  </h3>
                  <div className="choose">
                    {rs.map((r) => (
                      <button type="button" key={r.id} data-id={r.id} aria-pressed={shopRecipes.includes(r.id)}
                        onClick={() => {
                          setPickOpen(true); // stay open to pick more; "Done" closes it
                          change({ op: "toggleRecipe", id: r.id });
                        }}
                      >
                        <span className="box">
                          <CheckIcon />
                        </span>
                        <span className="t">{shortTitle(r.title)}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {!anyChoice ? <p className="quiet">No recipes match &quot;{query}&quot;.</p> : null}
          </div>
        </div>
      </aside>

      <section className="listpanel" aria-labelledby="listTitle">
        <header className="list-head">
          <div>
            <h2 id="listTitle">Shopping list</h2>
            <p className="tally" aria-live="polite">
              {total ? (left ? `${left} to get` : "All done") : "Empty"}
            </p>
          </div>
          <div className="list-actions">
            <button className="pillbtn" type="button" id="copyList" aria-label="Copy list" onClick={copy}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="8" y="8" width="12" height="12" rx="2" />
                <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
              </svg>
              <span className="lbl">Copy</span>
            </button>
            {me?.owner && me.slackConfigured ? (
              <button className="pillbtn" type="button" id="slackOpen" aria-label="Send to Slack" aria-expanded={slackOpen} onClick={() => setSlackOpen((o) => !o)}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 12l16-8-6 16-2-6-8-2z" />
                </svg>
                <span className="lbl">Slack</span>
              </button>
            ) : null}
          </div>
        </header>
        {total ? (
          <div className="progress" role="progressbar" aria-label="Crossed off" aria-valuemin={0} aria-valuemax={total} aria-valuenow={total - left}>
            <span style={{ width: `${((total - left) / total) * 100}%` }} />
          </div>
        ) : null}

        {slackOpen ? (
          <div className="slackbox" id="slackBox">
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

        <form
          className="addbar"
          id="addItemForm"
          onSubmit={(e) => {
            e.preventDefault();
            // "salt, pepper and chicken bouillon" adds three items; a single name is added as typed.
            addItems(newItem.includes(",") ? newItem.split(/,|\band\b/i) : [newItem]);
            setNewItem("");
          }}
        >
          <input className="txt" id="addItem" type="text" placeholder="Add an item" autoComplete="off" aria-label="Item to add" value={newItem} onChange={(e) => setNewItem(e.target.value)} />
          <button className="primary" type="submit">
            Add
          </button>
        </form>

        {catalog.length ? (
          <div className="usuals">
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
                    {added.has(c.key) ? "✓ " : "+ "}
                    {c.name}
                  </button>
                ),
              )}
              <button className="linkbtn" type="button" id="editQuick" aria-pressed={editQuick} onClick={() => setEditQuick((e) => !e)}>
                {editQuick ? "Done" : "Edit"}
              </button>
            </div>
          </div>
        ) : null}

        {shop.error ? (
          <p className="status err" role="alert">
            {shop.error}
          </p>
        ) : null}

        <div id="shopList">
          {!allCats.length ? (
            <p className="emptylist">Nothing here yet. Add a recipe or type an item above.</p>
          ) : (
            <>
              {editing ? <p className="quiet edithint">Tap Staple on anything you always have at home and it stays off the list.</p> : null}
              {openCats.length ? (
                <div className="sections">
                  {openCats.map((c) => (
                    <section className="sec" key={c.k} data-cat={c.k}>
                      <h3>
                        <span>{c.label}</span>
                        <button type="button" className="markall" data-cat={c.k} onClick={() => markCat(c.items.map((i) => i.key))}>
                          Mark all
                        </button>
                      </h3>
                      <ul>{c.items.map(renderItem)}</ul>
                    </section>
                  ))}
                </div>
              ) : doneItems.length ? (
                <p className="emptylist">Everything&apos;s crossed off.</p>
              ) : null}

              {doneItems.length ? (
                <div className="donebox">
                  <button type="button" className="donetoggle" id="doneToggle" aria-expanded={doneOpen} aria-controls="doneList" onClick={() => setDoneOpen((o) => !o)}>
                    <span>Crossed off</span>
                    <span className="n">{doneItems.length}</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 9l6 6 6-6" />
                    </svg>
                  </button>
                  <ul id="doneList" className="donelist" hidden={!doneOpen}>
                    {doneItems.map(renderItem)}
                  </ul>
                </div>
              ) : null}

              <div className="staples" id="staples">
                <span className="staplenote" id="stapleNote">
                  {list.showStaples
                    ? "Pantry staples (salt, pepper, oil…) are on the list."
                    : hiddenNames.length
                      ? `Left off, you likely have them: ${hiddenNames.join(", ")}`
                      : "Pantry staples (salt, pepper, oil…) are left off."}
                </span>
                <button type="button" className="linkbtn" id="showStaples" aria-pressed={list.showStaples} onClick={() => change({ op: "showStaples", on: !list.showStaples })}>
                  {list.showStaples ? "Leave them off" : "Include them"}
                </button>
              </div>
              <div className="list-foot">
                <button className="linkbtn" type="button" id="showFrom" aria-pressed={showFrom} onClick={() => setShowFrom((s) => !s)}>
                  {showFrom ? "Hide recipe names" : "Show which recipe"}
                </button>
                <button className="linkbtn" type="button" id="editItems" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
                  {editing ? "Done editing" : "Edit items"}
                </button>
                <button
                  className="linkbtn danger"
                  type="button"
                  id="clearList"
                  onClick={() => {
                    change({ op: "clear" });
                    setDoneOpen(false);
                    toast("List cleared");
                  }}
                >
                  Clear list
                </button>
              </div>
            </>
          )}
        </div>
        {copyFallback !== null ? (
          <textarea className="copyfail" readOnly aria-label="Shopping list text" value={copyFallback} autoFocus onFocus={(e) => e.currentTarget.select()} />
        ) : null}
      </section>
    </div>
  );
}
