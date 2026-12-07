import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ViewRenderer } from "@/components/views/ViewRenderer";
import { getAppData } from "@/server/data";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string }> };

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { slug } = await params;
  const v = (await getAppData()).views.find((x) => x.slug === slug);
  return { title: v ? `${v.name} · Pantry` : "Pantry" };
}

export default async function ViewPage({ params, searchParams }: P) {
  const [{ slug }, { r }] = await Promise.all([params, searchParams]);
  const data = await getAppData();
  const view = data.views.find((v) => v.slug === slug);
  if (!view) notFound();
  if (view.isDefault && !r) redirect("/");
  return <ViewRenderer data={data} view={view} path={`/v/${view.slug}`} initialId={r} />;
}
