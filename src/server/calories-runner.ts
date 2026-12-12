/**
 * Keeps calorie estimates filled in the background: shortly after the server starts,
 * then every 30 minutes. Only recipes without a current estimate cost an API call.
 * Off in demo mode, without ANTHROPIC_API_KEY, and when the AI is faked (tests).
 */
import Anthropic from "@anthropic-ai/sdk";
import { PrismaClient } from "@prisma/client";
import { createClaudeEstimator, fillCalories } from "./calories";
import { listRecipes } from "./recipes";

export function startCalorieFill() {
  if (process.env.DEMO_MODE === "true" || !process.env.ANTHROPIC_API_KEY || process.env.PANTRY_FAKE_AI_FIXTURE) return;
  const db = new PrismaClient();
  const estimate = createClaudeEstimator(new Anthropic({ timeout: 2 * 60_000 }), process.env.ANTHROPIC_MODEL || "claude-opus-5-5");
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      const n = await fillCalories(db, await listRecipes(db), estimate);
      if (n) console.log(JSON.stringify({ evt: "calories.filled", count: n }));
    } catch (e) {
      console.error(JSON.stringify({ evt: "calories.fill_failed", error: (e as Error).message }));
    } finally {
      running = false;
    }
  };
  setTimeout(run, 15_000).unref();
  setInterval(run, 30 * 60_000).unref();
}
