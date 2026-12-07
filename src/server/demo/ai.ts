/**
 * Demo-only limits on live AI extraction (SPEC §10): 3 per visitor and a capped
 * daily spend. Past either limit nothing is sent to the AI; the draft comes back
 * empty with an explanation, so nothing is made up.
 */
import type { PrismaClient } from "@prisma/client";
import { ExtractionError, type Extractor } from "../extract/claude";

export const DEMO_AI_PER_VISITOR = 3;
export const LIMIT_MSG = `The demo reads up to ${DEMO_AI_PER_VISITOR} submissions with AI per visitor, and you've used them.`;
export const BUDGET_MSG = "The demo's AI budget for today is used up, so this wasn't read.";

export interface DemoAiDeps {
  base: PrismaClient;
  sandboxId: () => Promise<string | null>;
  dailyBudgetUsd: number;
  /** USD per million tokens. */
  pricing: { input: number; output: number };
}

export function demoLimitedExtractor(inner: Extractor, deps: DemoAiDeps): Extractor {
  return async (inputs, ctx) => {
    const id = await deps.sandboxId();
    if (!id) throw new ExtractionError("This demo session has expired. Reload the page.");
    const day = await deps.base.$queryRawUnsafe<{ usd: string }[]>(`SELECT usd::text FROM demo_ai_day WHERE day = current_date`);
    if (Number(day[0]?.usd ?? 0) >= deps.dailyBudgetUsd) throw new ExtractionError(BUDGET_MSG);
    const reserved = await deps.base.$queryRawUnsafe<unknown[]>(
      `UPDATE demo_sandbox SET ai_uses = ai_uses + 1 WHERE id = $1 AND ai_uses < $2 RETURNING ai_uses`,
      id,
      DEMO_AI_PER_VISITOR,
    );
    if (!reserved.length) throw new ExtractionError(LIMIT_MSG);
    let tokens = { inputTokens: 0, outputTokens: 0 };
    try {
      const res = await inner(inputs, ctx);
      tokens = { inputTokens: res.meta.inputTokens ?? 0, outputTokens: res.meta.outputTokens ?? 0 };
      return res;
    } catch (e) {
      if (e instanceof ExtractionError) tokens = { inputTokens: e.meta?.inputTokens ?? 0, outputTokens: e.meta?.outputTokens ?? 0 };
      throw e;
    } finally {
      const usd = (tokens.inputTokens * deps.pricing.input + tokens.outputTokens * deps.pricing.output) / 1_000_000;
      await deps.base
        .$executeRawUnsafe(
          `INSERT INTO demo_ai_day (day, usd, runs) VALUES (current_date, $1::numeric, 1)
           ON CONFLICT (day) DO UPDATE SET usd = demo_ai_day.usd + EXCLUDED.usd, runs = demo_ai_day.runs + 1`,
          usd.toFixed(6),
        )
        .catch((err) => console.error(JSON.stringify({ evt: "demo.ai_spend_failed", error: String(err) })));
    }
  };
}
