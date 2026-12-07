import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PrintCards } from "@/components/views/PrintCards";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { id } = await params;
  const r = (await getAppData()).recipes.find((x) => x.id === id);
  return { title: r ? `Print: ${r.title} · Pantry` : "Pantry" };
}

export default async function PrintPage({ params }: P) {
  const { id } = await params;
  const data = await getAppData();
  const recipe = data.recipes.find((r) => r.id === id);
  if (!recipe) notFound();
  return (
    <div className="wrap no-nav" data-layout="print">
      <PrintCards recipes={[recipe]} categories={data.categories} single />
    </div>
  );
}
