/**
 * Calorie estimates. No recipe states its calories, so Claude estimates calories per
 * serving from the ingredient lines and the stated servings. Estimates are stored in
 * CalorieEstimate, apart from the recipe, and always shown as an estimate. They are
 * never written into a recipe. A recipe whose servings or ingredients change gets a
 * new estimate on the next fill.
 * (No "server-only" import so tests can drive it.)
 */
import { createHash } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";
import type { RecipeSnapshot } from "../lib/recipe/schema";
import { jsonFromReply } from "./extract/claude";

export type CalorieInput = Pick<RecipeSnapshot, "id" | "title" | "serves" | "groups">;
export type Estimator = (r: CalorieInput) => Promise<{ caloriesPerServing: number; model: string }>;

const ReplySchema = z.object({ caloriesPerServing: z.number().int().min(1).max(5000) });

/** What an estimate depends on: change it and the estimate is redone. */
export function basisOf(r: CalorieInput): string {
  const lines = r.groups.flatMap((g) => g.ingredients.map((i) => i.displayText));
  return createHash("sha256").update(JSON.stringify({ serves: r.serves, lines })).digest("hex").slice(0, 32);
}

const SYSTEM =
  "You estimate calories for home recipes. Given a recipe's servings and ingredient lines, estimate the calories in one serving, " +
  "using typical values for each ingredient as written. If the servings are a range, use its midpoint; if they're missing, assume a " +
  "typical number of servings for the dish. Optional items and things served on the side count only if listed as part of the recipe. " +
  'Reply with only a JSON object: {"caloriesPerServing": <whole number>}.';

export function createClaudeEstimator(client: Anthropic, model: string): Estimator {
  return async (r) => {
    const text =
      `Recipe: ${r.title}\nServes: ${r.serves ?? "not stated"}\nIngredients:\n` +
      r.groups.flatMap((g) => [...(g.name ? [`[${g.name}]`] : []), ...g.ingredients.map((i) => `- ${i.displayText}`)]).join("\n");
    const res = await client.beta.messages.create({
      model,
      max_tokens: 2000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: SYSTEM,
      messages: [{ role: "user", content: text }],
    });
    const reply = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { caloriesPerServing: ReplySchema.parse(jsonFromReply(reply)).caloriesPerServing, model: res.model };
  };
}

/** Estimates every published recipe that has no estimate, or whose basis changed. Returns how many were (re)estimated. */
export async function fillCalories(db: PrismaClient, recipes: CalorieInput[], estimate: Estimator): Promise<number> {
  const have = new Map((await db.calorieEstimate.findMany()).map((e) => [e.recipeId, e.basis]));
  let done = 0;
  for (const r of recipes) {
    const basis = basisOf(r);
    if (have.get(r.id) === basis) continue;
    try {
      const e = await estimate(r);
      await db.calorieEstimate.upsert({
        where: { recipeId: r.id },
        create: { recipeId: r.id, caloriesPerServing: e.caloriesPerServing, basis, model: e.model },
        update: { caloriesPerServing: e.caloriesPerServing, basis, model: e.model, createdAt: new Date() },
      });
      done++;
    } catch (err) {
      // An estimate is a nice-to-have: log and move on; the next fill retries.
      console.error(JSON.stringify({ evt: "calories.estimate_failed", recipeId: r.id, error: (err as Error).message }));
    }
  }
  return done;
}

/** Calories per serving by recipe id, only for estimates that still match the recipe. */
export async function caloriesFor(db: PrismaClient, recipes: CalorieInput[]): Promise<Record<string, number>> {
  const rows = new Map((await db.calorieEstimate.findMany()).map((e) => [e.recipeId, e]));
  const out: Record<string, number> = {};
  for (const r of recipes) {
    const e = rows.get(r.id);
    if (e && e.basis === basisOf(r)) out[r.id] = e.caloriesPerServing;
  }
  return out;
}
