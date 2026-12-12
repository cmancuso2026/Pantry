"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppData, Me } from "@/lib/types";
import { searchRecipes, highlightParts } from "@/lib/search";
import { shortTitle } from "@/lib/shopping";
import { RecipeCard } from "./RecipeCard";
import { ShopView } from "./ShopView";
import { Icon } from "./Icon";
import { useShoppingList } from "./useShoppingList";
import { ToastProvider } from "./Toast";
import { WakeButton } from "./WakeButton";
import type { ViewOptions } from "@/lib/views";

type Tab = "recipes" | "shop";

interface Props {
  data: AppData;
  initialId?: string;
  initialTab?: Tab;
  /** true on "/": restore the last viewed recipe / legacy #hash links like the old page did */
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

export function Flipbook({ data, initialId, initialTab = "recipes", restoreLast = false, view, nav }: Props) {
  const { recipes, categories, icons } = data;
  const startIdx = Math.max(0, recipes.findIndex((r) => r.id === initialId));
  const [idx, setIdx] = useState(startIdx);
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [q, setQ] = useState("");
  const [checked, setChecked] = useState<Record<string, string[]>>({});
  const [me, setMe] = useState<Me | null>(null);
  const [meLoaded, setMeLoaded] = useState(false);
  const shop = useShoppingList(me, meLoaded);
  const qRef = useRef<HTMLInputElement>(null);
  const cardWrap = useRef<HTMLDivElement>(null);

  const catLabel = useCallback((k: string) => categories.find((c) => c.id === k)?.label ?? "", [categories]);
  const catIconPaths = useCallback((k: string) => icons[categories.find((c) => c.id === k)?.icon ?? ""], [categories, icons]);

  useEffect(() => {
    fetch("/api/me")
      .then((r) => (r.ok ? r.json() : null))
      .then(setMe)
      .catch(() => setMe(null))
      .finally(() => setMeLoaded(true));
  }, []);

  // Legacy start(): honour #id / #shopping, else the last recipe viewed.
  useEffect(() => {
    if (!restoreLast) return;
    const hash = location.hash.slice(1);
    if (hash === "shopping") {
      setTabState("shop");
      return;
    }
    let id = hash;
    if (!id) {
      try {
        id = JSON.parse(localStorage.getItem("lastRecipe") || '""');
      } catch {
        id = "";
      }
    }
    const i = recipes.findIndex((r) => r.id === id);
    if (i >= 0) setIdx(i);
  }, [restoreLast, recipes]);

  const recipe = recipes[idx]!;

  // Keep the URL and "last recipe" in step, as the legacy page did with its hash.
  useEffect(() => {
    try {
      if (view) history.replaceState(history.state, "", tab === "shop" ? `${view.path}#shopping` : `${view.path}?r=${encodeURIComponent(recipe.id)}`);
      else if (tab === "shop") history.replaceState(history.state, "", "/shopping");
      else {
        history.replaceState(history.state, "", `/r/${recipe.id}`);
        localStorage.setItem("lastRecipe", JSON.stringify(recipe.id));
      }
    } catch {
      /* ignore */
    }
  }, [tab, recipe.id, view]);

  const setTab = (t: Tab) => {
    setTabState(t);
  };

  const go = useCallback(
    (i: number, scroll: boolean) => {
      setIdx((i + recipes.length) % recipes.length);
      setTabState("recipes");
      if (scroll) window.scrollTo({ top: 0, behavior: "smooth" });
    },
    [recipes.length],
  );

  // Arrow keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea, select")) return;
      if (tab !== "recipes") return;
      if (e.key === "ArrowLeft") go(idx - 1, true);
      if (e.key === "ArrowRight") go(idx + 1, true);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [tab, idx, go]);

  // Swipe
  const touch = useRef({ x: 0, y: 0 });
  const onTouchStart = (e: React.TouchEvent) => {
    touch.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const dx = e.changedTouches[0]!.clientX - touch.current.x;
    const dy = e.changedTouches[0]!.clientY - touch.current.y;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) go(idx + (dx < 0 ? 1 : -1), true);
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
  const toggleShopRecipe = (id: string) => shop.change({ op: "toggleRecipe", id });

  const hits = tab === "recipes" && q.trim() ? searchRecipes(recipes, q.trim()) : null;
  const pickResult = (i: number) => {
    setQ("");
    go(i, true);
  };

  const validShop = shop.list.recipes.map((r) => r.id).filter((id) => recipes.some((r) => r.id === id));
  const shopCount = validShop.length + shop.list.items.length;

  return (
    <ToastProvider>
      <div className={`wrap${tab !== "recipes" ? " no-nav" : ""}`} id="wrap">
        <div className="top">
          <div className="brand">
            <h1>Pantry</h1>
            {tab === "recipes" ? <p id="sub">{recipes.length} recipes · tap an ingredient or step to check it off</p> : null}
          </div>
          <div className="topactions">
            {me && me.role !== "Viewer" ? (
              <span className="ownerchip">
                <a className="pillbtn" href="/admin/add">
                  + Add recipe
                </a>
                <a className="linkbtn" href="/admin">
                  {me.role === "Owner" ? "Admin" : "My recipes"}
                </a>
                {!me.demo ? (
                  <button
                    type="button"
                    className="linkbtn"
                    onClick={async () => {
                      await fetch("/api/auth/signout", { method: "POST" });
                      location.reload();
                    }}
                  >
                    Sign out
                  </button>
                ) : null}
              </span>
            ) : me ? (
              <a className="pillbtn" href="/suggest" style={{ textDecoration: "none" }}>
                Suggest a recipe
              </a>
            ) : null}
            <WakeButton />
          </div>
        </div>

        {nav}
        <div className={`controls${tab === "shop" ? " shop-controls" : ""}`}>
          <div className="search" hidden={tab === "shop"}>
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
                if (e.key === "Enter" && tab === "recipes" && hits?.[0]) pickResult(hits[0].i);
              }}
              placeholder="Search recipes or ingredients (e.g. chicken thighs, ghee)"
              autoComplete="off"
              aria-label="Search recipes"
            />
            <button
              className="clear"
              id="qclear"
              type="button"
              aria-label="Clear search"
              hidden={!q.trim()}
              onClick={() => {
                setQ("");
                qRef.current?.focus();
              }}
            >
              ×
            </button>
          </div>
          <div className="tabs" role="tablist">
            <button type="button" role="tab" id="tabRecipes" aria-selected={tab === "recipes"} onClick={() => setTab("recipes")}>
              Recipes
            </button>
            <button type="button" role="tab" id="tabShop" aria-selected={tab === "shop"} onClick={() => setTab("shop")} hidden={view?.options.showShopping === false}>
              Shopping list{" "}
              <span className="badge" id="shopBadge" hidden={!shopCount}>
                {shopCount}
              </span>
            </button>
          </div>
        </div>

        {hits ? (
          <div className="results" id="results">
            {hits.length ? (
              hits.map((h) => (
                <button type="button" key={h.r.id} data-i={h.i} onClick={() => pickResult(h.i)}>
                  <strong>
                    <Marked text={h.r.title} q={q.trim()} />
                  </strong>
                  <small>
                    {h.ingHits.length ? (
                      <>
                        Uses:{" "}
                        {h.ingHits.slice(0, 3).map((x, i) => (
                          <span key={i}>
                            {i ? " · " : ""}
                            <Marked text={x} q={q.trim()} />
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
              <p>No recipes match &quot;{q.trim()}&quot;.</p>
            )}
          </div>
        ) : null}

        <div id="viewRecipes" hidden={tab !== "recipes"}>
          <nav className="browse" id="browse" aria-label="Recipes by category">
            {categories.map((c) => {
              const list = recipes.map((r, i) => [r, i] as const).filter(([r]) => r.categoryId === c.id);
              if (view && !list.length) return null;
              return (
                <div className="bcat" key={c.id}>
                  <h3>
                    <Icon paths={icons[c.icon]} width={1.8} />
                    {c.label}
                    <span>{list.length}</span>
                  </h3>
                  <ul>
                    {list.map(([r, i]) => (
                      <li key={r.id}>
                        <button
                          type="button"
                          data-i={i}
                          aria-current={i === idx}
                          onClick={() => {
                            go(i, false);
                            if (window.matchMedia("(max-width: 779px)").matches)
                              requestAnimationFrame(() => document.getElementById("card")?.scrollIntoView({ behavior: "smooth", block: "start" }));
                          }}
                        >
                          {shortTitle(r.title)}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </nav>
          <div ref={cardWrap} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
            <RecipeCard
              key={recipe.id}
              recipe={recipe}
              categoryLabel={catLabel(recipe.categoryId)}
              iconPaths={icons[recipe.icon]}
              done={done}
              inList={validShop.includes(recipe.id)}
              onToggle={toggle}
              onMarkAll={markAll}
              onToggleList={() => toggleShopRecipe(recipe.id)}
              originals={data.originals?.[recipe.id]}
              options={view?.options}
            />
            <div className="suggest-link">
              <a href={`/r/${recipe.id}/cook`}>Cook mode</a>
              <a href={`/r/${recipe.id}/print`}>Print</a>
              {me && me.role !== "Viewer" ? <a href={`/admin/recipes/${recipe.id}/edit`}>Edit this recipe</a> : <a href={`/suggest?recipe=${encodeURIComponent(recipe.id)}`}>Suggest an edit</a>}
            </div>
          </div>
        </div>

        {tab === "shop" ? (
          <ShopView data={data} me={me} shop={shop} catIconPaths={catIconPaths} />
        ) : null}
      </div>

      <div className="nav" id="nav" hidden={tab !== "recipes"}>
        <div className="nav-inner">
          <button className="arrow" id="prev" type="button" aria-label="Previous recipe" onClick={() => go(idx - 1, true)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M15 6l-6 6 6 6" />
            </svg>
            <span className="lbl">Previous</span>
          </button>
          <div className="dots" id="dots">
            {recipes.map((r, i) => (
              <button type="button" key={r.id} data-i={i} aria-label={r.title} aria-current={i === idx} onClick={() => go(i, true)} />
            ))}
          </div>
          <div className="count" id="count">
            {idx + 1} / {recipes.length}
          </div>
          <button className="arrow" id="next" type="button" aria-label="Next recipe" onClick={() => go(idx + 1, true)}>
            <span className="lbl">Next</span>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 6l6 6-6 6" />
            </svg>
          </button>
        </div>
      </div>
    </ToastProvider>
  );
}
