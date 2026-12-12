"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppData, Me } from "@/lib/types";
import { searchRecipes, highlightParts } from "@/lib/search";
import { shortTitle } from "@/lib/shopping";
import { shortTime } from "@/lib/time";
import { RecipeCard } from "./RecipeCard";
import { ShopView } from "./ShopView";
import { Icon } from "./Icon";
import { useShoppingList } from "./useShoppingList";
import { ToastProvider } from "./Toast";
import type { ViewOptions } from "@/lib/views";

/** Which screen is showing: the recipe index, one recipe, or the shopping list. */
type Screen = "index" | "recipe" | "shop";

interface Props {
  data: AppData;
  /** Recipe to open (on /r/[id], or ?r= inside a saved view). Without it the app opens on the index. */
  initialId?: string;
  /** "shop" on /shopping. */
  initialTab?: "recipes" | "shop";
  /** true on "/": honour legacy #id / #shopping links like the old page did */
  restoreLast?: boolean;
  /** Inside a saved view: its address and display options. */
  view?: { path: string; options: ViewOptions };
  /** View tabs, shown under the header when there are saved views. */
  nav?: React.ReactNode;
}

function Marked({ text, q }: { text: string; q: string }) {
  return (
    <>
      {highlightParts(text, q).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

const RecipesIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3V4z" />
    <path d="M5 17a3 3 0 0 1 3-3h11" />
    <path d="M9 8h6" />
  </svg>
);
const ListIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2" />
  </svg>
);

/**
 * The main app: a recipe index, a page per recipe, and the shopping list, switched in place
 * with real URLs (/, /r/[id], /shopping) so the back button and shared links work.
 */
export function Flipbook({ data, initialId, initialTab = "recipes", restoreLast = false, view, nav }: Props) {
  const { recipes, categories, icons } = data;
  const startIdx = recipes.findIndex((r) => r.id === initialId);
  const [idx, setIdx] = useState(Math.max(0, startIdx));
  const [screen, setScreen] = useState<Screen>(initialTab === "shop" ? "shop" : startIdx >= 0 ? "recipe" : "index");
  const [q, setQ] = useState("");
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const [cardFactors, setCardFactors] = useState<Record<string, number>>({});
  const [me, setMe] = useState<Me | null>(null);
  const [meLoaded, setMeLoaded] = useState(false);
  const shop = useShoppingList(me, meLoaded);
  const qRef = useRef<HTMLInputElement>(null);
  const cameFromIndex = useRef(false);
  const menuRef = useRef<HTMLDetailsElement>(null);

  // The header menu closes on a tap outside it or Escape.
  useEffect(() => {
    const close = (e: Event) => {
      const m = menuRef.current;
      if (!m?.open) return;
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !m.contains(e.target as Node)) m.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  const catIconPaths = useCallback((k: string) => icons[categories.find((c) => c.id === k)?.icon ?? ""], [categories, icons]);

  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setMeLoaded(true));
  }, []);

  const urlFor = useCallback(
    (s: Screen, id: string) => {
      if (view) return s === "shop" ? `${view.path}#shopping` : s === "recipe" ? `${view.path}?r=${encodeURIComponent(id)}` : view.path;
      return s === "shop" ? "/shopping" : s === "recipe" ? `/r/${id}` : "/";
    },
    [view],
  );

  /** Reads the screen from the address bar (first load with a legacy #hash, and Back/Forward). */
  const readLocation = useCallback(() => {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash === "shopping" || location.pathname === "/shopping") return { s: "shop" as Screen };
    const id = view ? new URLSearchParams(location.search).get("r") : location.pathname.startsWith("/r/") ? decodeURIComponent(location.pathname.slice(3)) : hash;
    const i = id ? recipes.findIndex((r) => r.id === id) : -1;
    return i >= 0 ? { s: "recipe" as Screen, i } : { s: "index" as Screen };
  }, [recipes, view]);

  // Legacy links: "/#gumbo" opens Gumbo, "/#shopping" opens the list.
  useEffect(() => {
    if (!restoreLast || !location.hash) return;
    const at = readLocation();
    if (at.s === "index") return;
    if (at.i !== undefined) setIdx(at.i);
    setScreen(at.s);
    // After Next's router has set up its own history entry, which would otherwise put "/#id" back.
    const url = urlFor(at.s, recipes[at.i ?? 0]!.id);
    const t = setTimeout(() => history.replaceState(null, "", url), 0);
    return () => clearTimeout(t);
  }, [restoreLast, readLocation, urlFor, recipes]);

  useEffect(() => {
    const onPop = () => {
      const at = readLocation();
      if (at.i !== undefined) setIdx(at.i);
      setScreen(at.s);
      // A legacy "#id" typed onto the current page: show the recipe's own address.
      if (!view && location.hash && at.s !== "index") history.replaceState(null, "", urlFor(at.s, recipes[at.i ?? 0]!.id));
      cameFromIndex.current = false;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [readLocation, view, urlFor, recipes]);

  const recipe = recipes[idx]!;

  const goTo = useCallback(
    (s: Screen, i = idx) => {
      cameFromIndex.current = screen === "index" && s === "recipe";
      setIdx(i);
      setScreen(s);
      try {
        const url = urlFor(s, recipes[i]!.id);
        if (url !== location.pathname + location.search + location.hash) history.pushState(null, "", url);
      } catch {
        /* ignore */
      }
      window.scrollTo({ top: 0 });
    },
    [idx, screen, urlFor, recipes],
  );

  const backToIndex = () => {
    if (cameFromIndex.current) history.back();
    else goTo("index");
  };

  const done = useMemo(() => new Set(checked[recipe.id] ?? []), [checked, recipe.id]);
  const toggle = (k: string) =>
    setChecked((c) => {
      const s = new Set(c[recipe.id] ?? []);
      if (s.has(k)) s.delete(k);
      else s.add(k);
      return { ...c, [recipe.id]: [...s] };
    });
  const markAll = (keys: string[]) =>
    setChecked((c) => {
      const s = new Set(c[recipe.id] ?? []);
      const allOn = keys.every((k) => s.has(k));
      keys.forEach((k) => (allOn ? s.delete(k) : s.add(k)));
      return { ...c, [recipe.id]: [...s] };
    });

  const query = q.trim();
  const hits = screen === "index" && query ? searchRecipes(recipes, query) : null;
  const open = (i: number) => {
    setQ("");
    goTo("recipe", i);
  };

  const validShop = shop.list.recipes.map((r) => r.id).filter((id) => recipes.some((r) => r.id === id));
  const shopCount = validShop.length + shop.list.items.length + shop.list.groups.length;
  // Servings on the card: the shopping list's servings while the recipe is on it, otherwise this visit's choice.
  const cardFactor = recipe ? (shop.list.recipes.find((x) => x.id === recipe.id)?.factor ?? cardFactors[recipe.id] ?? 1) : 1;
  const showShopTab = view?.options.showShopping !== false;
  const editor = me && me.role !== "Viewer";

  return (
    <ToastProvider>
      <div className="wrap app" id="wrap" data-screen={screen}>
        <header className="apphead">
          <h1 className="brand-name">
            <a
              href={urlFor("index", recipe.id)}
              onClick={(e) => {
                e.preventDefault();
                goTo("index");
              }}
            >
              Pantry
            </a>
          </h1>
          <nav className="apptabs" role="tablist" aria-label="Sections">
            <button type="button" role="tab" id="tabRecipes" aria-selected={screen !== "shop"} onClick={() => goTo(screen === "recipe" ? "recipe" : "index")}>
              <RecipesIcon />
              <span>Recipes</span>
            </button>
            {showShopTab ? (
              <button type="button" role="tab" id="tabShop" aria-selected={screen === "shop"} onClick={() => goTo("shop")}>
                <ListIcon />
                <span>Shopping list</span>
                <span className="badge" id="shopBadge" hidden={!shopCount}>
                  {shopCount}
                </span>
              </button>
            ) : null}
          </nav>
          {editor ? (
            <details className="menu" ref={menuRef}>
              <summary aria-label="Menu">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 7h16M4 12h16M4 17h16" />
                </svg>
                <span className="menu-lbl">Menu</span>
              </summary>
              <div className="menu-panel">
                <a href="/admin/add">Add a recipe</a>
                <a href="/admin">{me.role === "Owner" ? "Admin" : "My recipes"}</a>
                {!me.demo ? (
                  <button
                    type="button"
                    onClick={async () => {
                      await fetch("/api/auth/signout", { method: "POST" });
                      location.reload();
                    }}
                  >
                    Sign out
                  </button>
                ) : null}
              </div>
            </details>
          ) : null}
        </header>

        {nav}

        {screen === "index" ? (
          <div id="viewIndex" className="index">
            <div className="search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="10" cy="10" r="7" />
                <path d="M21 21l-6-6" />
              </svg>
              <input
                id="q"
                ref={qRef}
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") setQ("");
                  if (e.key === "Enter" && hits?.[0]) open(hits[0].i);
                }}
                placeholder="Search recipes or ingredients"
                autoComplete="off"
                aria-label="Search recipes or ingredients"
              />
              <button
                className="clear"
                id="qclear"
                type="button"
                aria-label="Clear search"
                hidden={!query}
                onClick={() => {
                  setQ("");
                  qRef.current?.focus();
                }}
              >
                ×
              </button>
            </div>

            {hits ? (
              <div className="results" id="results">
                {hits.length ? (
                  hits.map((h) => (
                    <button type="button" key={h.r.id} data-i={h.i} onClick={() => open(h.i)}>
                      <strong>
                        <Marked text={h.r.title} q={query} />
                      </strong>
                      <small>
                        {h.ingHits.length ? (
                          <>
                            Uses{" "}
                            {h.ingHits.slice(0, 3).map((x, i) => (
                              <span key={i}>
                                {i ? ", " : ""}
                                <Marked text={x} q={query} />
                              </span>
                            ))}
                          </>
                        ) : (
                          h.r.description
                        )}
                      </small>
                    </button>
                  ))
                ) : (
                  <p>No recipes match &quot;{query}&quot;.</p>
                )}
              </div>
            ) : (
              <nav className="browse2" id="browse" aria-label="Recipes by category">
                {categories.map((c) => {
                  const list = recipes.map((r, i) => [r, i] as const).filter(([r]) => r.categoryId === c.id);
                  if (!list.length) return null;
                  return (
                    <section className="rcat" key={c.id}>
                      <h2>
                        <Icon paths={icons[c.icon]} width={1.8} />
                        {c.label}
                      </h2>
                      <ul>
                        {list.map(([r, i]) => {
                          // Every row has the same shape: title, then time and calories in fixed columns.
                          const cal = data.calories?.[r.id];
                          const time = shortTime(r.time);
                          return (
                            <li key={r.id}>
                              <a
                                href={urlFor("recipe", r.id)}
                                className="rrow"
                                data-i={i}
                                onClick={(e) => {
                                  e.preventDefault();
                                  open(i);
                                }}
                              >
                                <span className="rt">
                                  {shortTitle(r.title)}
                                  {validShop.includes(r.id) ? <span className="onlist">On list</span> : null}
                                </span>
                                <span className={`rtime${time ? "" : " none"}`}>{time ?? "–"}</span>
                                <span className={`rcal${cal ? "" : " none"}`}>{cal ? `${cal.toLocaleString("en-US")} cal` : "–"}</span>
                              </a>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </nav>
            )}
            {!hits && data.calories && Object.keys(data.calories).length ? <p className="index-note">Calories are estimates per serving.</p> : null}
          </div>
        ) : null}

        {screen === "recipe" ? (
          <div id="viewRecipes" className="recipe-screen">
            <a
              className="back"
              id="back"
              href={urlFor("index", recipe.id)}
              onClick={(e) => {
                e.preventDefault();
                backToIndex();
              }}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 6l-6 6 6 6" />
              </svg>
              All recipes
            </a>
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              iconPaths={icons[recipe.icon]}
              done={done}
              inList={validShop.includes(recipe.id)}
              onToggle={toggle}
              onMarkAll={markAll}
              onToggleList={() =>
                // Adding keeps the servings chosen on the card.
                !validShop.includes(recipe.id) && cardFactor !== 1
                  ? shop.change({ op: "setFactor", id: recipe.id, factor: cardFactor })
                  : shop.change({ op: "toggleRecipe", id: recipe.id })
              }
              factor={cardFactor}
              onFactor={(f) => (validShop.includes(recipe.id) ? shop.change({ op: "setFactor", id: recipe.id, factor: f }) : setCardFactors((m) => ({ ...m, [recipe.id]: f })))}
              originals={data.originals?.[recipe.id]}
              options={view?.options}
              calories={data.calories?.[recipe.id]}
              trail={
                <>
                  <a href={`/r/${recipe.id}/cook`}>Cook mode</a>
                  <a href={`/r/${recipe.id}/print`}>Print</a>
                  {editor ? <a href={`/admin/recipes/${recipe.id}/edit`}>Edit</a> : null}
                </>
              }
            />
          </div>
        ) : null}

        {screen === "shop" ? <ShopView data={data} me={me} shop={shop} catIconPaths={catIconPaths} /> : null}
      </div>
    </ToastProvider>
  );
}
