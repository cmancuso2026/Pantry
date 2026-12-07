import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Flipbook } from "@/components/Flipbook";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { id } = await params;
  const r = (await getAppData()).recipes.find((x) => x.id === id);
  return r ? { title: `${r.title} · Pantry`, description: r.description } : { title: "Pantry" };
}

export default async function RecipePage({ params }: Params) {
  const { id } = await params;
  const data = await getAppData();
  if (!data.recipes.some((r) => r.id === id)) notFound();
  return <Flipbook data={data} initialId={id} />;
}
