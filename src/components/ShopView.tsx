"use client";

import { useMemo, useState } from "react";
import type { AppData, Me } from "@/lib/types";
import { buildList, groupItems, HOUSEHOLD_ID, listText, shortTitle } from "@/lib/shopping";
import { searchRecipes } from "@/lib/search";
import { CheckIcon, Icon } from "./Icon";
import { useLocalState } from "./useLocalState";
import { useToast } from "./Toast";
import { DestPicker, type Dest } from "./DestPicker";
import { ReminderPanel } from "./ReminderPanel";
import type { HouseholdItem } from "@/lib/recipe/schema";
import type { ReminderSettings } from "@/lib/reminder";

interface Props {
  data: AppData;
  me: Me | null;
  q: string;
  shopRecipes: string[];
  setShopRecipes: (fn: string[] | ((p: string[]) => string[])) => void;
  toggleShopRecipe: (id: string) => void;
  catIconPaths: (k: string) => string | undefined;
}

type SlackStatus = { msg: string; kind?: "ok" | "err"; link?: string; preview?: string } | null;

export function ShopView({ data, me, q, shopRecipes, setShopRecipes, toggleShopRecipe, catIconPaths }: Props) {
  const { recipes, categories, storeCategories } = data;
  const toast = useToast();
  const [shopDone, setShopDone] = useLocalState<string[]>("shopDone", []);
  const [household, setHousehold] = useState<HouseholdItem[]>(data.household);
  const [reminder, setReminder] = useState<ReminderSettings>(data.reminder);
  const [slackOpen, setSlackOpen] = useState(false);
  const [slackDest, setSlackDest] = useState<Dest | null>(null);
  const [slackStatus, setSlackStatus] = useState<SlackStatus>(null);
  const [sending, setSending] = useState(false);
  const [copyFallback, setCopyFallback] = useState<string | null>(null);

  const dest: Dest = slackDest ?? me?.slackDest ?? { id: null, name: "Your Slack DM" };
  const cats = useMemo(() => buildList(shopRecipes, recipes, storeCategories, household), [shopRecipes, recipes, storeCategories, household]);

  const query = q.trim();
  const show = query ? new Set(searchRecipes(recipes, query).map((h) => h.r.id)) : null;
  const hhMatch =
    !query ||
    "household restock "
      .concat(household.map((x) => x.name).join(" "))
      .toLowerCase()
      .includes(query.toLowerCase());

  const toggleDone = (k: string) => setShopDone((d) => (d.includes(k) ? d.filter((x) => x !== k) : [...d, k]));
  const markCat = (keys: string[]) =>
    setShopDone((d) => (keys.every((k) => d.includes(k)) ? d.filter((k) => !keys.includes(k)) : [...new Set([...d, ...keys])]));

  const copy = () => {
    const text = listText(false, cats, shopRecipes, recipes, shopDone);
    if (!text) {
      toast("Pick a recipe first");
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
    const text = listText(true, cats, shopRecipes, recipes, shopDone);
    if (!text) {
      setSlackStatus({ msg: "Pick a recipe first.", kind: "err" });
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

  const anyChoice = hhMatch || categories.some((c) => recipes.some((r) => r.categoryId === c.id && (!show || show.has(r.id))));

  return (
    <div id="viewShop" className="shop">
      <section className="panel">
        <div className="panel-head">
          <h2>1. Pick recipes</h2>
          <p id="pickCount">{shopRecipes.length ? `${shopRecipes.length} selected` : "Nothing selected yet"}</p>
        </div>
        <div id="choose">
          {hhMatch ? (
            <div className="choose-cat">
              <h3>Household</h3>
              <div className="choose">
                <button type="button" data-id={HOUSEHOLD_ID} aria-pressed={shopRecipes.includes(HOUSEHOLD_ID)} onClick={() => toggleShopRecipe(HOUSEHOLD_ID)}>
                  <span className="box">
                    <CheckIcon />
                  </span>
                  <span className="t">
                    Household restock
                    <span className="s">{groupItems(household).map(([g]) => g).join(" · ") || "No items yet"}</span>
                  </span>
                </button>
              </div>
            </div>
          ) : null}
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
                    <button type="button" key={r.id} data-id={r.id} aria-pressed={shopRecipes.includes(r.id)} onClick={() => toggleShopRecipe(r.id)}>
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

      <section className="panel">
        <div className="panel-head">
          <h2>2. Your list</h2>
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
                setShopRecipes([]);
                setShopDone([]);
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
        <p className="empty" style={{ marginBottom: 12, fontSize: ".9rem" }}>
          Tap an item to cross it off once it&apos;s in the cart or you already have it. Copy and Slack skip crossed-off items.
        </p>
        <div id="shopList">
          {!cats.length ? (
            <p className="empty">Pick one or more recipes above and the ingredients show up here, combined and sorted by store section.</p>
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
                      {c.items.map((i) => (
                        <li key={i.key}>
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
                        </li>
                      ))}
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

      <ReminderPanel
        me={me}
        items={household}
        reminder={reminder}
        onSaved={(items, rem) => {
          setHousehold(items);
          setReminder(rem);
        }}
      />
    </div>
  );
}
