import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CookMode } from "@/components/CookMode";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  const r = (await getAppData()).recipes.find((x) => x.id === id);
  return { title: r ? `Cook: ${r.title} · Pantry` : "Pantry" };
}

export default async function CookPage({ params }: P) {
  const { id } = await params;
  const recipe = (await getAppData()).recipes.find((r) => r.id === id);
  if (!recipe || !recipe.steps.length) notFound();
  return <CookMode recipe={recipe} />;
}
