import fs from "node:fs";
import path from "node:path";
import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it, vi } from "vitest";
import { createClaudeExtractor, jsonFromReply, semanticProblems, type ExtractContext } from "../src/server/extract/claude";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { extractionSchema, extractionWireSchema, fromWire, type ExtractionOutput, type ExtractionWire } from "../src/server/extract/schema";
import { extractionToDraft } from "../src/server/extract/to-draft";
import { systemPrompt } from "../src/server/extract/prompt";
import { needsReview } from "../src/lib/recipe/draft";
import { buildSeedFile } from "../scripts/migrate-legacy";
import { LEGACY, ROOT } from "./helpers";

const seed = buildSeedFile(LEGACY);
const ctx: ExtractContext = { categories: seed.categories, iconIds: Object.keys(seed.icons), storeCategories: seed.storeCategories };
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures/extraction-test-card.json"), "utf8"));
const vocab = { categoryIds: ["chicken", "pasta", "seafood", "redmeat"] as [string, ...string[]], iconIds: Object.keys(seed.icons) as [string, ...string[]], storeCategoryIds: seed.storeCategories.map((c) => c.id) as [string, ...string[]] };
const parsedFixture = () => extractionSchema(vocab).parse(fixture);

/** The same answer as the API now sends it: "" and qty 0 instead of null. */
function toWire(o: ExtractionOutput): ExtractionWire {
  const nf = <T extends { value: string | null }>(f: T) => ({ ...f, value: f.value ?? "" });
  return {
    ...o,
    title: nf(o.title),
    description: nf(o.description),
    serves: nf(o.serves),
    time: nf(o.time),
    extra: nf(o.extra),
    sourceLabel: nf(o.sourceLabel),
    sourceUrl: o.sourceUrl ?? "",
    groups: o.groups.map((g) => ({ ...g, ingredients: g.ingredients.map((i) => ({ ...i, shopping: i.shopping.map((l) => ({ ...l, qty: l.qty ?? 0, unit: l.unit ?? "" })) })) })),
    steps: o.steps.map((st) => ({ ...st, subtitle: nf(st.subtitle), timer: nf(st.timer) })),
  };
}
const wireFixture = () => extractionWireSchema(vocab).parse(toWire(parsedFixture()));

function fakeClient(...responses: Array<() => unknown>) {
  const parse = vi.fn(); // the messages.create mock (name kept for the assertions below)
  responses.forEach((r) => parse.mockImplementationOnce(async () => r()));
  return { client: { beta: { messages: { create: parse } } } as unknown as Anthropic, parse };
}
const reply = (text: string, stop_reason = "end_turn") => ({ stop_reason, content: [{ type: "text", text }], usage: { input_tokens: 1200, output_tokens: 800 }, model: "claude-opus-5-5" });
const ok = () => reply(JSON.stringify(wireFixture()));

describe("Claude extractor", () => {
  it("sends images + text with the faithfulness prompt, structured output, and the configured model", async () => {
    const { client, parse } = fakeClient(ok);
    const extract = createClaudeExtractor(client, "my-model");
    const res = await extract({ images: [{ data: Buffer.from("img"), contentType: "image/jpeg" }], text: "1 cup rice" }, ctx);
    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe("my-model");
    expect(req.output_config).toEqual({ effort: "medium" }); // no constrained format: its grammar was rejected as too large
    expect(req.system).toContain("Reply with only one JSON object");
    expect(req.system).toContain('"missingFields"');
    expect(req.system).toContain("Transcribe; do not improve");
    expect(req.system).toContain("Never fill gaps from general cooking knowledge");
    expect(req.system).toContain("- chicken: Chicken");
    const content = req.messages[0].content;
    expect(content.some((b: { type: string }) => b.type === "image")).toBe(true);
    expect(content.some((b: { text?: string }) => b.text?.includes("<pasted_text>\n1 cup rice"))).toBe(true);
    expect(res.meta).toMatchObject({ attempts: 1, inputTokens: 1200, outputTokens: 800, engine: "claude" });
  });

  it("retries once with the validation errors, then succeeds", async () => {
    const { client, parse } = fakeClient(() => reply("Here is the recipe: {not json"), ok);
    const res = await createClaudeExtractor(client, "m")({ images: [], text: "x" }, ctx);
    expect(parse).toHaveBeenCalledTimes(2);
    const retryText = parse.mock.calls[1]![0].messages[0].content.at(-1).text;
    expect(retryText).toContain("failed validation");
    expect(retryText).toContain("not a single valid JSON object");
    expect(res.meta.attempts).toBe(2);
  });

  it("gives up after the retry (caller falls back to manual entry)", async () => {
    const bad = () => reply(JSON.stringify({ ...wireFixture(), steps: [] }));
    const { client } = fakeClient(bad, bad);
    await expect(createClaudeExtractor(client, "m")({ images: [], text: "x" }, ctx)).rejects.toThrow(/didn't validate: steps/);
  });

  it("surfaces refusals without retrying", async () => {
    const { client, parse } = fakeClient(() => reply("", "refusal"));
    await expect(createClaudeExtractor(client, "m")({ images: [], text: "x" }, ctx)).rejects.toThrow(/declined/);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("the format sent to the API has no nullable/union fields and nothing optional", () => {
    const json = JSON.stringify((betaZodOutputFormat(extractionWireSchema(vocab)) as unknown as { schema: unknown }).schema);
    expect(json).not.toMatch(/anyOf|oneOf|"type":\[|"null"/);
    // Every object lists all of its properties as required.
    const objects: { properties?: object; required?: string[] }[] = [];
    JSON.parse(json, (_k, v) => (v && typeof v === "object" && "properties" in v ? (objects.push(v), v) : v));
    for (const o of objects) expect(o.required?.sort()).toEqual(Object.keys(o.properties!).sort());
  });

  it("retries with the schema problems when the JSON has the wrong shape", async () => {
    const { client, parse } = fakeClient(() => reply(JSON.stringify({ ...wireFixture(), title: null })), ok);
    const res = await createClaudeExtractor(client, "m")({ images: [], text: "x" }, ctx);
    expect(parse.mock.calls[1]![0].messages[0].content.at(-1).text).toContain("title");
    expect(res.output).toEqual(parsedFixture());
  });

  it("reads the JSON even inside a code fence or with words around it", () => {
    expect(jsonFromReply('```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(jsonFromReply('Sure: {"a":{"b":2}} done')).toEqual({ a: { b: 2 } });
    expect(() => jsonFromReply("no json here")).toThrow();
  });

  it("turns the API's empty values back into null (missing), changing nothing else", async () => {
    const res = await createClaudeExtractor(fakeClient(ok).client, "m")({ images: [], text: "x" }, ctx);
    expect(res.output).toEqual(parsedFixture());
    expect(fromWire(toWire(parsedFixture()))).toEqual(parsedFixture());
    const w = wireFixture();
    w.serves.value = "   ";
    w.groups[0]!.ingredients[0]!.shopping[0]!.unit = "";
    w.groups[0]!.ingredients[0]!.shopping[0]!.qty = 0;
    const o = fromWire(w);
    expect(o.serves.value).toBeNull();
    expect(o.groups[0]!.ingredients[0]!.shopping[0]).toMatchObject({ qty: null, unit: null });
    expect(o.title.value).toBe(w.title.value);
  });

  it("semantic checks catch empty recipes and bad quantities", () => {
    const o = parsedFixture();
    expect(semanticProblems(o)).toEqual([]);
    o.groups[0]!.ingredients[0]!.shopping[0]!.qty = 0;
    expect(semanticProblems(o)[0]).toMatch(/qty must be > 0/);
  });
});

describe("extraction → draft", () => {
  it("copies values unchanged and flags inferred, low-confidence and missing fields", () => {
    const d = extractionToDraft(parsedFixture());
    expect(d.recipe.title).toBe("TEST Card Rice");
    expect(d.recipe.groups.map((g) => g.ingredients.map((i) => i.displayText))).toEqual([["1 cup test rice", "2 cups water"], ["1/2 tsp test salt"]]);
    expect(d.recipe.extra).toBeNull();
    expect(d.flags["extra"]?.missing).toBe("Oven temperature isn't on the card");
    expect(d.flags["steps.1.timer"]?.missing).toBe("Baking time isn't on the card");
    expect(d.flags["time"]?.missing).toBe("Not in source");
    expect(d.flags["sourceLabel"]?.missing).toBe("Not in source");
    expect(needsReview(d.flags["groups.0.name"])).toBe(true); // inferred grouping
    expect(needsReview(d.flags["groups.1.ingredients.0.displayText"])).toBe(true); // c=0.4
    expect(needsReview(d.flags["groups.0.ingredients.0.displayText"])).toBe(false);
    expect(needsReview(d.flags["categoryId"])).toBe(true);
    expect(d.groupingInferred).toBe(true);
    expect(d.unreadable).toHaveLength(1);
  });
});

describe("system prompt", () => {
  it("lists every store section", () => {
    const p = systemPrompt(ctx);
    for (const c of seed.storeCategories) expect(p).toContain(`- ${c.id}: ${c.label}`);
  });
});

describe("flag re-keying", async () => {
  const { remapFlags, removeAt, insertAt, swap, openFlag } = await import("../src/lib/recipe/draft");
  const flags = { title: { p: "inferred" as const }, "steps.0.text": { c: 0.1 }, "steps.1.timer": { missing: "x" }, "steps.2.text": { c: 0.2 }, "groups.0.ingredients.1.shopping": { p: "inferred" as const } };
  it("removes, inserts and swaps rows without detaching flags", () => {
    expect(Object.keys(remapFlags(flags, "steps", removeAt(1)))).toEqual(["title", "steps.0.text", "steps.1.text", "groups.0.ingredients.1.shopping"]);
    expect(Object.keys(remapFlags(flags, "steps", insertAt(0)))).toEqual(["title", "steps.1.text", "steps.2.timer", "steps.3.text", "groups.0.ingredients.1.shopping"]);
    expect(remapFlags(flags, "steps", swap(0, 2))["steps.0.text"]).toEqual({ c: 0.2 });
    expect(Object.keys(remapFlags(flags, "groups.0.ingredients", removeAt(0)))).toContain("groups.0.ingredients.0.shopping");
  });
  it("reviewed flags stop being highlighted", () => {
    expect(openFlag({ p: "inferred" })).toBe(true);
    expect(openFlag({ p: "inferred", reviewed: true })).toBe(false);
    expect(openFlag({ p: "verbatim", c: 0.95 })).toBe(false);
  });
});

describe("history change summary", async () => {
  const { summarizeChanges } = await import("../src/lib/recipe/changes");
  it("lists field, ingredient and step changes in plain words", () => {
    const a = seed.recipes.find((r) => r.id === "burgers")!;
    const b = structuredClone(a);
    b.serves = "6";
    b.groups[0]!.ingredients.push({ displayText: "TEST pickles", shopping: [] });
    b.steps[0]!.text = "TEST changed";
    b.notes = [];
    const c = summarizeChanges(a, b);
    expect(c).toContain(`Serves: “${a.serves}” → “6”`);
    expect(c).toContain("Added ingredient “TEST pickles”");
    expect(c).toContain("Changed step 1");
    expect(c).toContain("Changed notes");
    expect(summarizeChanges(a, structuredClone(a))).toEqual([]);
  });
});
