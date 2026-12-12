"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { applyOp, EMPTY_LIST, ListStateSchema, type ListOp, type ListState, type PickableGroup } from "@/lib/list";
import type { Me } from "@/lib/types";

export interface QuickItem {
  name: string;
  key: string;
  section: string;
}

const LOCAL_KEY = "shopList";

/** Builds the local list from the legacy keys (picked recipe ids + crossed-off keys) once. */
function readLocal(): ListState {
  try {
    const v = localStorage.getItem(LOCAL_KEY);
    if (v) {
      const p = ListStateSchema.safeParse(JSON.parse(v));
      if (p.success) return p.data;
    }
    const ids = JSON.parse(localStorage.getItem("shopRecipes") ?? "[]") as unknown;
    const done = JSON.parse(localStorage.getItem("shopDone") ?? "[]") as unknown;
    const p = ListStateSchema.safeParse({
      recipes: Array.isArray(ids) ? ids.filter((x) => typeof x === "string" && x !== "household").map((id) => ({ id, factor: 1 })) : [],
      items: [],
      checked: Array.isArray(done) ? done.filter((x) => typeof x === "string") : [],
    });
    return p.success ? p.data : EMPTY_LIST;
  } catch {
    return EMPTY_LIST;
  }
}

/**
 * The shopping list. Signed-in users (and demo visitors, inside their sandbox) share
 * the household list on the server; everyone else keeps one in this browser.
 * Changes apply instantly and are then confirmed by the server's copy.
 */
export function useShoppingList(me: Me | null, meLoaded: boolean) {
  const shared = !!me && me.role !== "Viewer";
  const [list, setList] = useState<ListState>(EMPTY_LIST);
  const [catalog, setCatalog] = useState<QuickItem[]>([]);
  const [groups, setGroups] = useState<PickableGroup[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const pending = useRef(0);

  const refresh = useCallback(async () => {
    if (!shared || pending.current) return;
    try {
      const res = await fetch("/api/list", { cache: "no-store" });
      if (!res.ok) throw new Error();
      const r = await res.json();
      if (pending.current) return; // a change is in flight; its answer wins
      setList(r.list);
      setCatalog(r.catalog);
      setGroups(r.groups ?? []);
      setError(null);
    } catch {
      setError("Couldn't load the shared list. Check your connection.");
    }
  }, [shared]);

  useEffect(() => {
    if (!meLoaded) return;
    if (shared) refresh().finally(() => setReady(true));
    else {
      setList(readLocal());
      setCatalog([]);
      setReady(true);
    }
  }, [meLoaded, shared, refresh]);

  // Items added from Slack (or another phone) show up when you come back to the page.
  useEffect(() => {
    if (!shared) return;
    const onFocus = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [shared, refresh]);

  const change = useCallback(
    async (...ops: ListOp[]) => {
      setList((s) => ops.reduce(applyOp, s));
      if (!shared) {
        setList((s) => {
          try {
            localStorage.setItem(LOCAL_KEY, JSON.stringify(s));
          } catch {
            /* ignore */
          }
          return s;
        });
        return;
      }
      pending.current++;
      try {
        const res = await fetch("/api/list", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ops }) });
        const r = await res.json();
        if (!res.ok) throw new Error(r.error);
        pending.current--;
        if (!pending.current) {
          setList(r.list);
          setCatalog(r.catalog);
        }
        setError(null);
      } catch (e) {
        pending.current--;
        setError((e as Error).message || "That change didn't save. Try again.");
        await refresh();
      }
    },
    [shared, refresh],
  );

  const forget = useCallback(
    async (name: string) => {
      setCatalog((c) => c.filter((q) => q.key !== name.trim().toLowerCase()));
      if (!shared) return;
      const res = await fetch("/api/list/quick-items", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      if (res.ok) setCatalog((await res.json()).catalog);
    },
    [shared],
  );

  return { list, catalog, groups, change, forget, shared, ready, error };
}
