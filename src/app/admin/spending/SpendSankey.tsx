"use client";

import { useEffect, useMemo, useRef, useState } from "react";

/** Same shape as FlowRow in server/receipts/insights (kept local so this client file has no server imports). */
export interface FlowRow {
  store: string;
  category: string;
  detail: string;
  item: string;
  cents: number;
}

interface SNode {
  key: string;
  label: string;
  col: number;
  value: number;
  color: string;
  /** Clicking it zooms into this category. */
  zoomTo?: string;
}
interface SLink {
  from: string;
  to: string;
  value: number;
}
interface Model {
  nodes: SNode[];
  links: SLink[];
  total: number;
}

// Food categories get a fixed hue each (validated for colour-blind separation on
// the cream surface; every node is also labelled). Everything else is warm grey.
const HUES: Record<string, string> = {
  Produce: "#1F9478",
  Meat: "#B5603F",
  Seafood: "#3F7FB5",
  "Dairy & Eggs": "#C9961A",
  Deli: "#8E4A78",
  Bakery: "#D9738A",
  Frozen: "#6E8B23",
  Pantry: "#5B5FA8",
};
const OTHER_HUE = "#A8968A";
const NEUTRAL = "#6B5446";
const hueOf = (cat: string) => HUES[cat] ?? OTHER_HUE;

const money = (c: number) => "$" + Math.round(c / 100).toLocaleString("en-US");
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

function groupSum<T>(rows: T[], keyOf: (r: T) => string, val: (r: T) => number) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(keyOf(r), (m.get(keyOf(r)) ?? 0) + val(r));
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}

/** Stores → all spending → categories → details (small details folded into "More …"). */
function overview(rows: FlowRow[]): Model | null {
  const total = sum(rows.map((r) => r.cents));
  if (total <= 0) return null;
  const nodes: SNode[] = [];
  const links: SLink[] = [];
  for (const [store, v] of groupSum(rows, (r) => r.store, (r) => r.cents)) {
    nodes.push({ key: `s:${store}`, label: store, col: 0, value: v, color: NEUTRAL });
    links.push({ from: `s:${store}`, to: "total", value: v });
  }
  nodes.push({ key: "total", label: "Groceries", col: 1, value: total, color: NEUTRAL });
  const small = total * 0.03;
  for (const [cat, v] of groupSum(rows, (r) => r.category, (r) => r.cents)) {
    const ck = `c:${cat}`;
    nodes.push({ key: ck, label: cat, col: 2, value: v, color: hueOf(cat), zoomTo: cat });
    links.push({ from: "total", to: ck, value: v });
    const details = groupSum(rows.filter((r) => r.category === cat), (r) => r.detail, (r) => r.cents);
    const big = details.filter(([, d], i) => i === 0 || d >= small);
    const rest = details.slice(big.length);
    const shown = rest.length === 1 ? [...big, rest[0]!] : big;
    for (const [d, dv] of shown) {
      nodes.push({ key: `d:${cat}:${d}`, label: d, col: 3, value: dv, color: hueOf(cat), zoomTo: cat });
      links.push({ from: ck, to: `d:${cat}:${d}`, value: dv });
    }
    if (rest.length > 1) {
      const mv = sum(rest.map(([, x]) => x));
      nodes.push({ key: `m:${cat}`, label: `More ${cat.toLowerCase()} (${rest.length})`, col: 3, value: mv, color: hueOf(cat), zoomTo: cat });
      links.push({ from: ck, to: `m:${cat}`, value: mv });
    }
  }
  return { nodes, links, total };
}

/** One category up close: category → every detail → its top items (the rest as "Other …"). */
function zoomed(rows: FlowRow[], cat: string): Model | null {
  const mine = rows.filter((r) => r.category === cat);
  const total = sum(mine.map((r) => r.cents));
  if (total <= 0) return null;
  const color = hueOf(cat);
  const nodes: SNode[] = [{ key: "cat", label: cat, col: 0, value: total, color }];
  const links: SLink[] = [];
  for (const [d, dv] of groupSum(mine, (r) => r.detail, (r) => r.cents)) {
    const dk = `d:${d}`;
    nodes.push({ key: dk, label: d, col: 1, value: dv, color });
    links.push({ from: "cat", to: dk, value: dv });
    const items = groupSum(mine.filter((r) => r.detail === d), (r) => r.item, (r) => r.cents);
    const top = items.length > 6 ? items.slice(0, 5) : items;
    for (const [it, iv] of top) {
      nodes.push({ key: `i:${d}:${it}`, label: it, col: 2, value: iv, color });
      links.push({ from: dk, to: `i:${d}:${it}`, value: iv });
    }
    if (items.length > top.length) {
      const rest = items.slice(top.length);
      const rv = sum(rest.map(([, x]) => x));
      nodes.push({ key: `o:${d}`, label: `Other ${d.toLowerCase()} (${rest.length})`, col: 2, value: rv, color });
      links.push({ from: dk, to: `o:${d}`, value: rv });
    }
  }
  return { nodes, links, total };
}

/** Phones: keep only the last two columns (categories → details, or details → items). */
function lastTwo(m: Model | null): Model | null {
  if (!m) return m;
  const cols = Math.max(...m.nodes.map((n) => n.col)) + 1;
  const drop = cols - 2;
  if (drop <= 0) return m;
  const keep = new Set(m.nodes.filter((n) => n.col >= drop).map((n) => n.key));
  return { ...m, nodes: m.nodes.filter((n) => keep.has(n.key)).map((n) => ({ ...n, col: n.col - drop })), links: m.links.filter((l) => keep.has(l.from) && keep.has(l.to)) };
}

const NODE_W = 12;
const PAD = 14;

/** Positions nodes in their columns (in model order) and stacks the bands on each node. */
function layout(m: Model, width: number) {
  const LABEL_W = width < 600 ? 150 : 190; // room for the last column's labels
  const cols = Math.max(...m.nodes.map((n) => n.col)) + 1;
  const byCol = Array.from({ length: cols }, (_, c) => m.nodes.filter((n) => n.col === c));
  const most = Math.max(...byCol.map((c) => c.length));
  const height = Math.max(260, most * (PAD + 18));
  const k = Math.min(...byCol.map((c) => (height - PAD * (c.length - 1)) / sum(c.map((n) => n.value))));
  const step = (width - LABEL_W - NODE_W) / Math.max(1, cols - 1);
  const pos = new Map<string, { x: number; y: number; h: number }>();
  for (const col of byCol) {
    const used = sum(col.map((n) => Math.max(2, n.value * k))) + PAD * (col.length - 1);
    let y = (height - used) / 2; // centre short columns
    for (const n of col) {
      const h = Math.max(2, n.value * k);
      pos.set(n.key, { x: n.col * step, y, h });
      y += h + PAD;
    }
  }
  const outY = new Map<string, number>();
  const inY = new Map<string, number>();
  const bands = [...m.links]
    .map((l, i) => ({ l, i }))
    .sort((a, b) => pos.get(a.l.from)!.y - pos.get(b.l.from)!.y || pos.get(a.l.to)!.y - pos.get(b.l.to)!.y)
    .map(({ l, i }) => {
      const s = pos.get(l.from)!;
      const t = pos.get(l.to)!;
      const w = Math.max(1, l.value * k);
      const sy = s.y + (outY.get(l.from) ?? 0);
      const ty = t.y + (inY.get(l.to) ?? 0);
      outY.set(l.from, (outY.get(l.from) ?? 0) + w);
      inY.set(l.to, (inY.get(l.to) ?? 0) + w);
      const x0 = s.x + NODE_W;
      const x1 = t.x;
      const xm = (x0 + x1) / 2;
      const d = `M${x0},${sy}C${xm},${sy} ${xm},${ty} ${x1},${ty}L${x1},${ty + w}C${xm},${ty + w} ${xm},${sy + w} ${x0},${sy + w}Z`;
      return { i, l, d };
    });
  return { pos, bands, height };
}

/**
 * Where the grocery money went, as a Sankey: stores → groceries → categories → details.
 * Click a category (or any band into it) to see that category's details and items.
 */
export function SpendSankey({ rows, categoryHref }: { rows: FlowRow[]; categoryHref: string }) {
  const [focus, setFocus] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [width, setWidth] = useState(900);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(300, Math.round(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = width < 600;
  const model = useMemo(() => {
    const m = focus ? zoomed(rows, focus) : overview(rows);
    return narrow ? lastTwo(m) : m;
  }, [rows, focus, narrow]);
  const lay = useMemo(() => (model ? layout(model, width) : null), [model, width]);
  if (!model || !lay) return <p className="empty">Nothing in this range.</p>;

  const byKey = new Map(model.nodes.map((n) => [n.key, n]));
  const pct = (v: number) => `${Math.round((v / model.total) * 100)}%`;
  const of = focus ? `of ${focus.toLowerCase()}` : "of groceries";
  const hl = hover?.startsWith("L") ? model.links[Number(hover.slice(1))] : null;
  const hn = hover && !hl ? byKey.get(hover) : null;
  const info = hl
    ? `${byKey.get(hl.from)!.label} → ${byKey.get(hl.to)!.label}: ${money(hl.value)} (${pct(hl.value)} ${of})`
    : hn
      ? `${hn.label}: ${money(hn.value)} (${pct(hn.value)} ${of})${hn.zoomTo && !focus ? ". Click to see what's in it." : ""}`
      : focus
        ? `${focus}: ${money(model.total)}. Hover or tap a band for its amount.`
        : "Hover or tap a band for its amount. Click a category to see its items.";
  const touches = (l: SLink) => hover === l.from || hover === l.to;
  const zoomOf = (l: SLink) => byKey.get(l.to)?.zoomTo ?? byKey.get(l.from)?.zoomTo;

  return (
    <div className="sankey">
      <div className="sankey-bar">
        {focus ? (
          <p className="crumbs">
            <button type="button" className="linkbtn" onClick={() => setFocus(null)}>
              All groceries
            </button>{" "}
            › <b>{focus}</b>
            {focus !== "Not sorted yet" ? (
              <>
                {" "}
                · <a href={`${categoryHref}&category=${encodeURIComponent(focus)}`}>Month by month</a>
              </>
            ) : null}
          </p>
        ) : null}
        <p className="sankey-info" aria-live="polite">
          {info}
        </p>
      </div>
      <div className="sankey-scroll" ref={box}>
        <svg width={width} height={lay.height + 8} viewBox={`0 -4 ${width} ${lay.height + 8}`} role="img" aria-label={`Grocery spending, ${money(model.total)}, by ${focus ? "detail and item" : "store, category and detail"}`}>
          <g className="bands">
            {lay.bands.map(({ i, l, d }) => {
              const target = byKey.get(l.to)!;
              const color = l.to === "total" ? NEUTRAL : target.color;
              const z = !focus ? zoomOf(l) : undefined;
              return (
                <path
                  key={i}
                  d={d}
                  fill={color}
                  className={`band${hover === `L${i}` || touches(l) ? " on" : ""}${z ? " go" : ""}`}
                  onMouseEnter={() => setHover(`L${i}`)}
                  onMouseLeave={() => setHover(null)}
                  onClick={() => z && setFocus(z)}
                >
                  <title>{`${byKey.get(l.from)!.label} → ${target.label}: ${money(l.value)}`}</title>
                </path>
              );
            })}
          </g>
          {model.nodes.map((n) => {
            const p = lay.pos.get(n.key)!;
            const go = !focus && n.zoomTo;
            return (
              <g
                key={n.key}
                className={`snode${go ? " go" : ""}`}
                onMouseEnter={() => setHover(n.key)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(n.key)}
                onBlur={() => setHover(null)}
                onClick={() => go && setFocus(n.zoomTo!)}
                onKeyDown={(e) => {
                  if (go && (e.key === "Enter" || e.key === " ")) {
                    e.preventDefault();
                    setFocus(n.zoomTo!);
                  }
                }}
                {...(go ? { role: "button", tabIndex: 0, "aria-label": `${n.label}, ${money(n.value)}. Show what's in it` } : {})}
              >
                <rect x={p.x} y={p.y} width={NODE_W} height={p.h} rx={2} fill={n.color} />
                <text x={p.x + NODE_W + 6} y={p.y + p.h / 2} dominantBaseline="central">
                  <tspan className="nl">{n.label}</tspan>
                  <tspan className="nv" dx={6}>
                    {money(n.value)}
                  </tspan>
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
