/**
 * Picks the extractor: Claude by default; a fixture file when
 * PANTRY_FAKE_AI_FIXTURE is set (tests/e2e and, later, demo fallbacks).
 * The fixture is validated with the same schema as real output.
 */
import fs from "node:fs/promises";
import Anthropic from "@anthropic-ai/sdk";
import { createClaudeExtractor, vocabOf, type Extractor } from "./claude";
import { extractionSchema } from "./schema";

export function fixtureExtractor(file: string): Extractor {
  return async (_inputs, ctx) => {
    const started = Date.now();
    const output = extractionSchema(vocabOf(ctx)).parse(JSON.parse(await fs.readFile(file, "utf8")));
    return { output, meta: { model: "fixture", attempts: 1, latencyMs: Date.now() - started, inputTokens: 0, outputTokens: 0, engine: "fixture" } };
  };
}

let cached: Extractor | null = null;
export function getExtractor(): Extractor {
  if (cached) return cached;
  const fixture = process.env.PANTRY_FAKE_AI_FIXTURE;
  if (fixture) cached = fixtureExtractor(fixture);
  else cached = createClaudeExtractor(new Anthropic({ timeout: 5 * 60_000 }), process.env.ANTHROPIC_MODEL || "claude-opus-5-5");
  return cached;
}
