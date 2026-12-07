"use client";

import { useMemo, useState } from "react";
import type { Category, RecipeSnapshot } from "@/lib/recipe/schema";
import { maxMinutes } from "@/lib/time";
import { Icon } from "../Icon";

const TIMES = [0, 30, 45, 60, 120];

export function Gallery({ recipes, categories, icons }: { recipes: RecipeSnapshot[]; categories: Category[]; icons: Record<string, string> }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string | null>(null);
  const [time, setTime] = useState(0);
  const cats = categories.filter((c) => recipes.some((r) => r.categoryId === c.id));
  const shown = useMemo(
    () =>
      recipes.filter((r) => {
        if (cat && r.categoryId !== cat) return false;
        if (time) {
          const m = maxMinutes(r.time);
          if (m === null || m > time) return false;
        }
        const s = q.trim().toLowerCase();
        return !s || r.title.toLowerCase().includes(s) || r.groups.some((g) => g.ingredients.some((i) => i.displayText.toLowerCase().includes(s)));
      }),
    [recipes, cat, time, q],
  );
  const label = (id: string) => categories.find((c) => c.id === id)?.label ?? "";
  return (
    <>
      <div className="gfilters">
        <div className="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="10" cy="10" r="7" />
            <path d="M21 21l-6-6" />
          </svg>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search titles or ingredients" aria-label="Search recipes" />
        </div>
        <div className="chips" role="group" aria-label="Category">
          <button type="button" className="fchip" aria-pressed={!cat} onClick={() => setCat(null)}>
            All
          </button>
          {cats.map((c) => (
            <button type="button" key={c.id} className="fchip" aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <select className="txt" style={{ width: "auto" }} aria-label="Time" value={time} onChange={(e) => setTime(Number(e.target.value))}>
          {TIMES.map((t) => (
            <option key={t} value={t}>
              {t ? `Up to ${t < 60 ? `${t} min` : `${t / 60} hr`}` : "Any time"}
            </option>
          ))}
        </select>
      </div>
      {shown.length ? (
        <ul className="gallery">
          {shown.map((r) => (
            <li key={r.id}>
              <a href={`/r/${r.id}`} className="gtile">
                <span className="gicon">
                  <Icon paths={icons[r.icon]} />
                </span>
                <strong>{r.title}</strong>
                <span className="gmeta">
                  {label(r.categoryId)}
                  {r.time ? ` · ${r.time}` : ""}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">No recipes match.</p>
      )}
    </>
  );
}
