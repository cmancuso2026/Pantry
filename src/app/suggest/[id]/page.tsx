import type { Metadata } from "next";
import { prisma } from "@/server/db";
import { getRecipe } from "@/server/recipes";
import { submissionView } from "@/server/submission-view";
import { suggesterKey } from "@/server/suggest-cookie";
import { loadForSuggester } from "@/server/suggestions";
import { getVocab } from "@/server/vocab";
import { snapshotToDraft } from "@/lib/recipe/draft";
import { SuggestClient } from "./SuggestClient";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your suggestion · Pantry", robots: { index: false } };

export default async function SuggestionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let sub;
  try {
    sub = await loadForSuggester(prisma, id, await suggesterKey(id));
  } catch {
    return (
      <div className="wrap no-nav">
        <div className="gate panel">
          <h1>Suggestion not found</h1>
          <p className="empty">This suggestion can only be opened on the device that started it, or from the link in your email.</p>
          <p>
            <a className="primary" href="/suggest" style={{ textDecoration: "none", display: "inline-block" }}>
              Suggest a recipe
            </a>
          </p>
        </div>
      </div>
    );
  }
  const target = sub.type === "EditRecipe" && sub.targetRecipeId ? await getRecipe(prisma, sub.targetRecipeId) : null;
  return (
    <div className="wrap no-nav">
      <div className="top">
        <div className="brand">
          <h1>
            <a href="/" style={{ color: "inherit", textDecoration: "none" }}>
              Pantry
            </a>
          </h1>
          <p>{target ? `Your edit to ${target.title}` : "Your suggestion"}</p>
        </div>
        <div className="topactions">
          <a className="pillbtn" href="/">
            ← Back to recipes
          </a>
        </div>
      </div>
      <SuggestClient initial={submissionView(sub)} vocab={await getVocab()} base={target ? snapshotToDraft(target) : null} />
    </div>
  );
}
