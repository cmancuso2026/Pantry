/**
 * Claude (vision) extraction: photos / text / fetched page → ExtractionOutput.
 * Structured outputs constrain the JSON; Zod validates it. On a validation failure
 * it retries once with the errors; after that the caller falls back to manual entry.
 */
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { extractionWireSchema, fromWire, type ExtractionOutput, type ExtractionVocab } from "./schema";
import { systemPrompt } from "./prompt";
import type { Category, StoreCategory } from "@/lib/recipe/schema";

export interface ImageInput {
  data: Buffer;
  contentType: "image/jpeg" | "image/png";
}
export interface FetchedPage {
  finalUrl: string;
  title: string | null;
  jsonLd: unknown | null;
  text: string;
}
export interface ExtractInputs {
  images: ImageInput[];
  text?: string | null;
  page?: FetchedPage | null;
}
export interface ExtractContext {
  categories: Category[];
  iconIds: string[];
  storeCategories: StoreCategory[];
}
export interface ExtractMeta {
  model: string;
  attempts: number;
  latencyMs: number;
  inputTokens: number;
  outputTokens: number;
  engine: "claude" | "fixture";
}
export interface ExtractResult {
  output: ExtractionOutput;
  meta: ExtractMeta;
}
export type Extractor = (inputs: ExtractInputs, ctx: ExtractContext) => Promise<ExtractResult>;

export class ExtractionError extends Error {
  constructor(
    message: string,
    public readonly meta?: Partial<ExtractMeta>,
  ) {
    super(message);
  }
}

export function vocabOf(ctx: ExtractContext): ExtractionVocab {
  const nonEmpty = (a: string[], what: string): [string, ...string[]] => {
    if (!a.length) throw new ExtractionError(`No ${what} configured`);
    return a as [string, ...string[]];
  };
  return {
    categoryIds: nonEmpty(ctx.categories.map((c) => c.id), "categories"),
    iconIds: nonEmpty(ctx.iconIds, "icons"),
    storeCategoryIds: nonEmpty(ctx.storeCategories.map((c) => c.id), "store categories"),
  };
}

function userContent(inputs: ExtractInputs): Anthropic.Beta.BetaContentBlockParam[] {
  const blocks: Anthropic.Beta.BetaContentBlockParam[] = [];
  inputs.images.forEach((img, i) => {
    blocks.push({ type: "text", text: `Photo ${i + 1} of ${inputs.images.length}:` });
    blocks.push({ type: "image", source: { type: "base64", media_type: img.contentType, data: img.data.toString("base64") } });
  });
  if (inputs.text?.trim()) blocks.push({ type: "text", text: `Pasted text from the submitter:\n<pasted_text>\n${inputs.text}\n</pasted_text>` });
  if (inputs.page) {
    const p = inputs.page;
    blocks.push({
      type: "text",
      text:
        `Web page fetched from ${p.finalUrl}${p.title ? ` (title: ${p.title})` : ""}.\n` +
        (p.jsonLd ? `The page's schema.org Recipe data (prefer this; it is the author's own structured data):\n<recipe_json_ld>\n${JSON.stringify(p.jsonLd, null, 1)}\n</recipe_json_ld>\n` : "") +
        `Readable text of the page:\n<page_text>\n${p.text}\n</page_text>`,
    });
  }
  blocks.push({
    type: "text",
    text: "Transcribe the recipe above into the required JSON. Follow the faithfulness rules: copy, don't improve; null + missingFields for anything not given.",
  });
  return blocks;
}

/** Checks beyond the JSON schema. Returns human-readable problems (empty = OK). */
export function semanticProblems(o: ExtractionOutput): string[] {
  const problems: string[] = [];
  if (!o.isRecipe) return problems;
  if (!o.groups.length || !o.groups.some((g) => g.ingredients.length)) problems.push("groups: a recipe needs at least one ingredient");
  if (!o.steps.length) problems.push("steps: no steps were returned; transcribe the method, or add a missingFields entry with path \"steps\" if the source has none");
  o.groups.forEach((g, gi) =>
    g.ingredients.forEach((ing, ii) => {
      if (!ing.displayText.value.trim()) problems.push(`groups.${gi}.ingredients.${ii}.displayText is empty`);
      ing.shopping.forEach((l, li) => {
        if (l.qty !== null && !(l.qty > 0)) problems.push(`groups.${gi}.ingredients.${ii}.shopping.${li}.qty must be > 0 or null`);
      });
    }),
  );
  return problems;
}

export function createClaudeExtractor(client: Anthropic, model: string): Extractor {
  return async (inputs, ctx) => {
    const schema = extractionWireSchema(vocabOf(ctx));
    const content = userContent(inputs);
    const started = Date.now();
    let inputTokens = 0;
    let outputTokens = 0;
    let lastProblems: string[] = [];
    for (let attempt = 1; attempt <= 2; attempt++) {
      const retryNote: Anthropic.Beta.BetaContentBlockParam[] =
        attempt > 1
          ? [{ type: "text", text: `Your previous output failed validation:\n- ${lastProblems.join("\n- ")}\nReturn a corrected result. The faithfulness rules still apply.` }]
          : [];
      try {
        const res = await client.beta.messages.parse({
          model,
          max_tokens: 16000,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          output_config: { effort: "medium", format: betaZodOutputFormat(schema) },
          system: systemPrompt(ctx),
          messages: [{ role: "user", content: [...content, ...retryNote] }],
        });
        inputTokens += res.usage.input_tokens;
        outputTokens += res.usage.output_tokens;
        if (res.stop_reason === "refusal") {
          throw new ExtractionError("The AI declined to read this input. Enter the recipe manually.", { model, attempts: attempt, inputTokens, outputTokens });
        }
        if (res.stop_reason === "max_tokens") {
          lastProblems = ["the output was cut off (too long); keep every field but be concise in nothing except your reasoning"];
          continue;
        }
        const parsed = res.parsed_output ? fromWire(res.parsed_output) : null;
        if (!parsed) {
          lastProblems = ["no structured output was returned"];
          continue;
        }
        const problems = semanticProblems(parsed);
        if (problems.length) {
          lastProblems = problems;
          continue;
        }
        return {
          output: parsed,
          meta: { model: res.model, attempts: attempt, latencyMs: Date.now() - started, inputTokens, outputTokens, engine: "claude" },
        };
      } catch (e) {
        if (e instanceof ExtractionError) throw e;
        if (e instanceof Anthropic.APIError) throw e; // transport/API errors: the SDK already retried
        if (e instanceof Anthropic.AnthropicError) {
          lastProblems = [e.message]; // structured-output parse/validation failure
          continue;
        }
        throw e;
      }
    }
    throw new ExtractionError(`The AI's answer didn't validate: ${lastProblems.join("; ")}`, {
      model,
      attempts: 2,
      latencyMs: Date.now() - started,
      inputTokens,
      outputTokens,
    });
  };
}
