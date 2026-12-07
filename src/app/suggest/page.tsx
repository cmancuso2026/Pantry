import type { Metadata } from "next";
import { prisma } from "@/server/db";
import { getRecipe } from "@/server/recipes";
import { SuggestForm } from "./SuggestForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Suggest a recipe · Pantry" };

export default async function SuggestPage({ searchParams }: { searchParams: Promise<{ recipe?: string; expired?: string }> }) {
  const sp = await searchParams;
  const target = sp.recipe ? await getRecipe(prisma, sp.recipe) : null;
  const edit = target?.status === "Published" ? { id: target.id, title: target.title } : null;
  return (
    <div className="wrap no-nav">
      <div className="top">
        <div className="brand">
          <h1>
            <a href="/" style={{ color: "inherit", textDecoration: "none" }}>
              Pantry
            </a>
          </h1>
          <p>{edit ? `Suggest an edit to ${edit.title}` : "Suggest a recipe"}</p>
        </div>
        <div className="topactions">
          <a className="pillbtn" href={edit ? `/r/${edit.id}` : "/"}>
            ← Back to recipes
          </a>
        </div>
      </div>
      {sp.expired ? <p className="notice warn">That link has expired or was already used. You can start a new suggestion below.</p> : null}
      <section className="panel">
        <div className="panel-head">
          <h2>{edit ? "Suggest an edit" : "Suggest a recipe"}</h2>
          <p>
            {edit
              ? "You'll get an editable copy of the recipe. Change what's wrong or missing, then send it to Cole."
              : "Send a photo of a recipe card or cookbook page, paste the recipe, or share a link. You'll check what we read before sending it to Cole."}
          </p>
        </div>
        <SuggestForm edit={edit} />
      </section>
    </div>
  );
}
