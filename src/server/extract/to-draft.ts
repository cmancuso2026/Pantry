/** ExtractionOutput → Draft (recipe + per-path flags). Copies values; changes nothing. */
import type { Draft, Flag } from "@/lib/recipe/draft";
import type { ExtractionOutput } from "./schema";

export function extractionToDraft(o: ExtractionOutput): Draft {
  const flags: Record<string, Flag> = {};
  const put = (path: string, f: { p: Flag["p"]; c: number }) => {
    flags[path] = { p: f.p, c: f.c };
  };
  const val = (path: string, f: { value: string | null; p: Flag["p"]; c: number }) => {
    put(path, f);
    return f.value;
  };

  const recipe: Draft["recipe"] = {
    title: val("title", o.title) ?? "",
    description: val("description", o.description) ?? "",
    serves: val("serves", o.serves),
    time: val("time", o.time),
    extra: val("extra", o.extra),
    sourceLabel: val("sourceLabel", o.sourceLabel) ?? "",
    sourceUrl: o.sourceUrl,
    categoryId: (put("categoryId", { p: "inferred", c: o.categoryId.c }), o.categoryId.value),
    icon: (put("icon", { p: "inferred", c: o.icon.c }), o.icon.value),
    groups: o.groups.map((g, gi) => ({
      name: (put(`groups.${gi}.name`, o.groupingInferred ? { p: "inferred", c: g.name.c } : g.name), g.name.value),
      ingredients: g.ingredients.map((ing, ii) => {
        put(`groups.${gi}.ingredients.${ii}.displayText`, ing.displayText);
        put(`groups.${gi}.ingredients.${ii}.shopping`, { p: "inferred", c: ing.shoppingConfidence });
        return { displayText: ing.displayText.value, shopping: ing.shopping.map((l) => ({ ...l })) };
      }),
    })),
    steps: o.steps.map((st, si) => ({
      subtitle: val(`steps.${si}.subtitle`, st.subtitle),
      text: val(`steps.${si}.text`, st.text) ?? "",
      timer: val(`steps.${si}.timer`, st.timer),
    })),
    notes: o.notes.map((n, ni) => val(`notes.${ni}`, n) ?? ""),
  };

  // Fields with a null value that the model flagged, or simply absent.
  const missingOther: Draft["missingOther"] = [];
  for (const m of o.missingFields) {
    if (flags[m.path] || /^(title|description|serves|time|extra|sourceLabel)$/.test(m.path)) {
      flags[m.path] = { ...(flags[m.path] ?? {}), missing: m.label };
    } else missingOther.push(m);
  }
  // A null top-level value is, by definition, not in the source.
  for (const k of ["title", "description", "serves", "time", "extra", "sourceLabel"] as const) {
    if (o[k].value === null && !flags[k]?.missing) flags[k] = { ...(flags[k] ?? {}), missing: "Not in source" };
  }
  return { recipe, flags, missingOther, groupingInferred: o.groupingInferred, unreadable: o.unreadable };
}
