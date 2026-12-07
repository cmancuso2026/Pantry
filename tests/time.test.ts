import { describe, expect, it } from "vitest";
import { fmtClock, maxMinutes, parseDuration } from "../src/lib/time";

describe("durations from recipe text", () => {
  it.each([
    ["30 min", 1800, 1800],
    ["1 hr", 3600, 3600],
    ["About 4½ hr", 16200, 16200],
    ["About 1 hr 20 min", 4800, 4800],
    ["2–3 min", 120, 180],
    ["4 min per side", 240, 240],
    ["2½ hr", 9000, 9000],
    ["1–4 hr optional", 3600, 14400],
    ["3 min max", 180, 180],
    ["40–50 min", 2400, 3000],
  ])("%s", (text, min, max) => expect(parseDuration(text)).toEqual({ min, max }));
  it("returns null when there's no duration", () => {
    expect(parseDuration("Until 115°F inside")).toBeNull();
    expect(parseDuration(null)).toBeNull();
  });
  it("max minutes and clock format", () => {
    expect(maxMinutes("About 1 hr 20 min")).toBe(80);
    expect(maxMinutes("Until done")).toBeNull();
    expect(fmtClock(65)).toBe("1:05");
    expect(fmtClock(3725)).toBe("1:02:05");
  });
});

describe("cook mode: ingredients mentioned in a step", async () => {
  const { mentionedIn } = await import("../src/lib/cook");
  const { buildSeedFile } = await import("../scripts/migrate-legacy");
  const { LEGACY } = await import("./helpers");
  const burgers = buildSeedFile(LEGACY).recipes.find((r) => r.id === "burgers")!;
  it("finds ingredients by their shopping item names", () => {
    const step = burgers.steps.find((s) => /beef/i.test(s.text))!;
    const hits = mentionedIn(step, burgers);
    const beef = burgers.groups.flatMap((g, gi) => g.ingredients.map((i, ii) => [`${gi}-${ii}`, i] as const)).find(([, i]) => i.shopping.some((l) => /beef/i.test(l.item)))!;
    expect(hits.has(beef[0])).toBe(true);
  });
  it("returns nothing for an unrelated step", () => {
    expect(mentionedIn({ text: "Let it rest.", subtitle: null }, burgers).size).toBe(0);
  });
});
