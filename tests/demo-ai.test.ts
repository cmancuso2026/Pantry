import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { BUDGET_MSG, DEMO_AI_PER_VISITOR, demoLimitedExtractor, LIMIT_MSG } from "../src/server/demo/ai";
import { createSandboxManager, newSandboxId, type SandboxManager } from "../src/server/demo/sandbox";
import type { Extractor } from "../src/server/extract/claude";
import { TEST_DB_URL } from "./helpers";

let m: SandboxManager;
let calls = 0;
const inner: Extractor = async () => {
  calls++;
  return { output: {} as never, meta: { model: "x", attempts: 1, latencyMs: 1, inputTokens: 100_000, outputTokens: 10_000, engine: "claude" } };
};
const ctx = {} as never;
const inputs = { images: [], text: "x", page: null };

beforeAll(async () => {
  m = createSandboxManager({ url: TEST_DB_URL });
  await m.ensure(newSandboxId()); // creates the registry tables
  await m.base.$executeRawUnsafe(`DELETE FROM demo_ai_day`);
});
afterAll(async () => {
  await m.base.$executeRawUnsafe(`DELETE FROM demo_ai_day`);
  await m.resetAll();
  await m.disconnectAll();
});

describe("demo AI limits", () => {
  it("allows 3 extractions per visitor, then stops without calling the AI", async () => {
    const id = newSandboxId();
    await m.ensure(id);
    const x = demoLimitedExtractor(inner, { base: m.base, sandboxId: async () => id, dailyBudgetUsd: 100, pricing: { input: 4, output: 20 } });
    calls = 0;
    for (let i = 0; i < DEMO_AI_PER_VISITOR; i++) await x(inputs, ctx);
    await expect(x(inputs, ctx)).rejects.toThrow(LIMIT_MSG);
    expect(calls).toBe(DEMO_AI_PER_VISITOR);
    // Resetting the demo doesn't hand out more.
    await m.reset(id);
    await m.ensure(id);
    await expect(x(inputs, ctx)).rejects.toThrow(LIMIT_MSG);
  });

  it("records spend and stops at the daily budget", async () => {
    await m.base.$executeRawUnsafe(`DELETE FROM demo_ai_day`);
    const id = newSandboxId();
    await m.ensure(id);
    // 100k in × $4 + 10k out × $20 per MTok = $0.60 per call.
    const x = demoLimitedExtractor(inner, { base: m.base, sandboxId: async () => id, dailyBudgetUsd: 1, pricing: { input: 4, output: 20 } });
    await x(inputs, ctx);
    const [row] = await m.base.$queryRawUnsafe<{ usd: string }[]>(`SELECT usd::text FROM demo_ai_day WHERE day = current_date`);
    expect(Number(row!.usd)).toBeCloseTo(0.6);
    await x(inputs, ctx);
    calls = 0;
    await expect(x(inputs, ctx)).rejects.toThrow(BUDGET_MSG);
    expect(calls).toBe(0);
  });
});
