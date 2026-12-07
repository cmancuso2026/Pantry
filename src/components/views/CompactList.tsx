"use client";

import { useMemo, useState } from "react";
import type { Category, RecipeSnapshot } from "@/lib/recipe/schema";
import { maxMinutes } from "@/lib/time";

type Col = "title" | "category" | "serves" | "time" | "ingredients";
const firstNum = (s: string | null) => {
  const m = s ? /\d+/.exec(s) : null;
  return m ? Number(m[0]) : null;
};

export function CompactList({ recipes, categories }: { recipes: RecipeSnapshot[]; categories: Category[] }) {
  const [sort, setSort] = useState<{ col: Col | null; dir: 1 | -1 }>({ col: null, dir: 1 });
  const label = (id: string) => categories.find((c) => c.id === id)?.label ?? "";
  const count = (r: RecipeSnapshot) => r.groups.reduce((n, g) => n + g.ingredients.length, 0);
  const rows = useMemo(() => {
    if (!sort.col) return recipes;
    const key = (r: RecipeSnapshot): string | number | null =>
      sort.col === "title" ? r.title : sort.col === "category" ? label(r.categoryId) : sort.col === "serves" ? firstNum(r.serves) : sort.col === "time" ? maxMinutes(r.time) : count(r);
    return [...recipes].sort((a, b) => {
      const x = key(a);
      const y = key(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1; // blanks last either way
      if (y === null) return -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y))) * sort.dir;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recipes, sort]);
  const th = (col: Col, text: string, className?: string) => (
    <th className={className} aria-sort={sort.col === col ? (sort.dir === 1 ? "ascending" : "descending") : "none"} scope="col">
      <button type="button" onClick={() => setSort((s) => ({ col, dir: s.col === col ? (s.dir === 1 ? -1 : 1) : 1 }))}>
        {text}
        <span aria-hidden="true">{sort.col === col ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</span>
      </button>
    </th>
  );
  return (
    <div className="panel" style={{ padding: 0, overflowX: "auto" }}>
      <table className="rtable">
        <thead>
          <tr>
            {th("title", "Recipe")}
            {th("category", "Category")}
            {th("serves", "Serves", "opt")}
            {th("time", "Time")}
            {th("ingredients", "Ingredients", "opt")}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <a href={`/r/${r.id}`}>{r.title}</a>
              </td>
              <td>{label(r.categoryId)}</td>
              <td className="opt">{r.serves ?? "—"}</td>
              <td>{r.time ?? "—"}</td>
              <td className="opt">{count(r)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
