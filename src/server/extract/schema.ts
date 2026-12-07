/**
 * The structured output Claude must return (SPEC §6). Every content field carries
 * provenance (`p`) and confidence (`c`). Values not in the source are null and
 * listed in `missingFields` — never filled from general knowledge.
 *
 * Uses zod/v4 because the Anthropic SDK's output-format helper requires it.
 */
import { z } from "zod/v4";

export const Provenance = z.enum(["verbatim", "normalized", "inferred"]);
export type Provenance = z.infer<typeof Provenance>;

const conf = z.number().min(0).max(1).describe("Confidence 0–1 that this was read correctly");
const field = (desc: string) => z.object({ value: z.string(), p: Provenance, c: conf }).describe(desc);
const nfield = (desc: string) => z.object({ value: z.string().nullable(), p: Provenance, c: conf }).describe(desc);

export interface ExtractionVocab {
  categoryIds: [string, ...string[]];
  iconIds: [string, ...string[]];
  storeCategoryIds: [string, ...string[]];
}

export function extractionSchema(v: ExtractionVocab) {
  return z.object({
    isRecipe: z.boolean().describe("false if the input contains no recipe at all"),
    title: nfield("Recipe title as written; null if the source has none"),
    description: nfield("A description/headnote only if the source has one; otherwise null (do not write one)"),
    serves: nfield('Servings/yield as written, e.g. "4", "3–4", "8–10"; null if not stated'),
    time: nfield('Total time as written, e.g. "30 min", "About 1 hr"; null if not stated'),
    extra: nfield('Key equipment/temperature as written, e.g. "425°F oven", "Dutch oven · 300°F"; null if not stated'),
    sourceLabel: nfield("Author / cookbook / site named in the source; null if none"),
    sourceUrl: z.string().nullable().describe("Canonical URL of the recipe page if the input was a URL, else null"),
    categoryId: z.object({ value: z.enum(v.categoryIds), p: Provenance, c: conf }).describe("Best-fit existing category (always inferred)"),
    icon: z.object({ value: z.enum(v.iconIds), p: Provenance, c: conf }).describe("Best-fit existing icon (always inferred)"),
    groupingInferred: z.boolean().describe("true if the source had no ingredient sections and you proposed the groups"),
    groups: z.array(
      z.object({
        name: field('Section name, e.g. "Protein", "Sauce", "Aromatics"'),
        ingredients: z.array(
          z.object({
            displayText: field("The ingredient line exactly as the source writes it (normalized only for formatting)"),
            shopping: z
              .array(
                z.object({
                  storeCategory: z.enum(v.storeCategoryIds),
                  item: z.string().describe('Generic shopping item name, e.g. "Chicken thighs", "Kosher salt"'),
                  qty: z.number().nullable().describe("Amount from the line as a decimal (¼ → 0.25); null if unmeasured/to taste"),
                  unit: z.string().nullable().describe('Singular unit as written: "tsp", "tbsp", "cup", "lb", "oz", "clove", "can"…; null for a plain count'),
                }),
              )
              .describe("What to buy for this line (0 items for water etc., 2 for lines that need two products)"),
            shoppingConfidence: conf,
          }),
        ),
      }),
    ),
    steps: z.array(
      z.object({
        subtitle: nfield('Short step heading if the source has one (e.g. "Sear"); else null'),
        text: field("The step text as written"),
        timer: nfield('A duration or doneness cue stated in this step, e.g. "4 min per side", "Until 165°F inside"; null if none'),
      }),
    ),
    notes: z.array(field("A tip, variation, or note from the source")),
    missingFields: z
      .array(z.object({ path: z.string(), label: z.string() }))
      .describe('Values a cook would need that the source does not give. path uses dot notation, e.g. "serves", "extra", "steps.2.timer", "groups.0.ingredients.3.displayText"'),
    unreadable: z.array(z.object({ text: z.string(), where: z.string() })).describe("Spans you could not read (handwriting, blur, cut-off)"),
  });
}

export type ExtractionOutput = z.infer<ReturnType<typeof extractionSchema>>;
