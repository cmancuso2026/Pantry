"use client";

import { Fragment, useMemo, useState } from "react";
import { ItemEdit } from "./clients";

export interface ItemTableRow {
  id: string;
  name: string;
  category: string;
  rawCategory: string | null;
  detail: string | null;
  source: string;
  keys: string[];
  texts: string[];
  stores: string;
  orders: number;
  lastMs: number;
  lastLabel: string;
  ago: string;
  typical: string | null;
  every: string | null;
  spentCents: number;
}

type SortKey = "last" | "often" | "spent" | "name";
const money = (c: number) => "$" + (c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SORTS: Record<SortKey, (a: ItemTableRow, b: ItemTableRow) => number> = {
  last: (a, b) => b.lastMs - a.lastMs,
  often: (a, b) => b.orders - a.orders || b.lastMs - a.lastMs,
  spent: (a, b) => b.spentCents - a.spentCents,
  name: (a, b) => a.name.localeCompare(b.name),
};

/**
 * Everything that's been ordered, grouped by category. Each category is one row
 * (items, last ordered, spent); open it to see its items.
 */
export function ItemsTable({ rows, categories, unsorted }: { rows: ItemTableRow[]; categories: readonly string[]; unsorted: string }) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("spent");
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<string | null>(null);

  const needle = q.trim().toLowerCase();
  const groups = useMemo(() => {
    const hit = needle ? rows.filter((i) => [i.name, i.category, i.detail ?? "", ...i.texts].some((s) => s.toLowerCase().includes(needle))) : rows;
    const by = new Map<string, ItemTableRow[]>();
    for (const r of hit) by.set(r.category, [...(by.get(r.category) ?? []), r]);
    const g = [...by.entries()].map(([cat, items]) => ({
      cat,
      items: [...items].sort(SORTS[sort]),
      lastMs: Math.max(...items.map((i) => i.lastMs)),
      lastLabel: items.reduce((a, i) => (i.lastMs > a.lastMs ? i : a)).lastLabel,
      spent: items.reduce((a, i) => a + i.spentCents, 0),
    }));
    const order: Record<SortKey, (a: (typeof g)[number], b: (typeof g)[number]) => number> = {
      last: (a, b) => b.lastMs - a.lastMs,
      often: (a, b) => b.items.length - a.items.length,
      spent: (a, b) => b.spent - a.spent,
      name: (a, b) => a.cat.localeCompare(b.cat),
    };
    // "Not sorted yet" always goes last.
    return g.sort((a, b) => Number(a.cat === unsorted) - Number(b.cat === unsorted) || order[sort](a, b));
  }, [rows, needle, sort, unsorted]);

  const isOpen = (cat: string) => !!needle || open.has(cat);
  const toggle = (cat: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(cat)) n.delete(cat);
      else n.add(cat);
      return n;
    });
  const allOpen = groups.length > 0 && groups.every((g) => open.has(g.cat));

  const th = (key: SortKey, label: string, cls?: string) => (
    <th scope="col" className={cls} aria-sort={sort === key ? (key === "name" ? "ascending" : "descending") : undefined}>
      <button type="button" className={`sortbtn${sort === key ? " on" : ""}`} onClick={() => setSort(key)}>
        {label}
        {sort === key ? <span aria-hidden="true">{key === "name" ? " ↑" : " ↓"}</span> : null}
      </button>
    </th>
  );

  return (
    <>
      <div className="row itemtools">
        <input className="txt" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search items" aria-label="Search items" />
        {!needle ? (
          <button type="button" className="linkbtn" onClick={() => setOpen(allOpen ? new Set() : new Set(groups.map((g) => g.cat)))}>
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        ) : null}
      </div>
      {groups.length ? (
        <div className="ledger-wrap">
          <table className="itemtable">
            <thead>
              <tr>
                {th("name", "Item")}
                {th("last", "Last ordered")}
                {th("often", "Orders", "num hide-sm")}
                <th scope="col" className="num hide-sm">
                  Usually
                </th>
                {th("spent", "Spent", "num")}
                <th scope="col">
                  <span className="sr-only">Fix</span>
                </th>
              </tr>
            </thead>
            {groups.map((g) => {
              const expanded = isOpen(g.cat);
              const id = `cat-${g.cat.replace(/\W+/g, "-")}`;
              return (
                <tbody key={g.cat} className={expanded ? "open" : undefined} data-cat={g.cat}>
                  <tr className="catrow">
                    <th scope="rowgroup" colSpan={1}>
                      <button type="button" className="catbtn" aria-expanded={expanded} aria-controls={id} onClick={() => toggle(g.cat)} disabled={!!needle}>
                        <svg viewBox="0 0 24 24" aria-hidden="true">
                          <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="cn">{g.cat}</span>
                        <span className="cc">
                          {g.items.length} item{g.items.length === 1 ? "" : "s"}
                        </span>
                      </button>
                    </th>
                    <td>{g.lastLabel}</td>
                    <td className="num hide-sm" />
                    <td className="num hide-sm" />
                    <td className="num">
                      <b>{money(g.spent)}</b>
                    </td>
                    <td />
                  </tr>
                  {expanded
                    ? g.items.map((i, n) => (
                        <Fragment key={i.id}>
                          <tr className="itemrow" id={n === 0 ? id : undefined} data-item={i.id}>
                            <th scope="row">
                              <span className="in" title={`Printed as ${i.texts.map((t) => `“${t}”`).join(", ")}`}>
                                {i.name}
                              </span>
                              {i.source === "ai" ? (
                                <span className="tag muted" title="Pantry's guess. Fix it if it's wrong.">
                                  guess
                                </span>
                              ) : i.source === "none" ? (
                                <span className="tag muted">not named yet</span>
                              ) : null}
                              <small>{[i.detail, i.stores].filter(Boolean).join(" · ")}</small>
                            </th>
                            <td>
                              {i.lastLabel}
                              <small>{i.ago}</small>
                            </td>
                            <td className="num hide-sm">
                              {i.orders}
                              {i.every ? <small>{i.every}</small> : null}
                            </td>
                            <td className="num hide-sm">{i.typical ?? "–"}</td>
                            <td className="num">{money(i.spentCents)}</td>
                            <td className="fixcell">
                              <button type="button" className="linkbtn" aria-label={`Fix ${i.name}`} aria-expanded={editing === i.id} onClick={() => setEditing(editing === i.id ? null : i.id)}>
                                Fix
                              </button>
                            </td>
                          </tr>
                          {editing === i.id ? (
                            <tr className="editrow" data-edit={i.id}>
                              <td colSpan={6}>
                                <ItemEdit keys={i.keys} name={i.name} category={i.rawCategory} detail={i.detail} categories={categories} startOpen onDone={() => setEditing(null)} />
                              </td>
                            </tr>
                          ) : null}
                        </Fragment>
                      ))
                    : null}
                </tbody>
              );
            })}
          </table>
        </div>
      ) : (
        <p className="empty">{needle ? "No items match." : "No items yet."}</p>
      )}
    </>
  );
}
