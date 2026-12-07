import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { getAppData } from "@/server/data";
import { requireStaff } from "@/server/owner";
import { listTags, listViews } from "@/server/views";
import { ViewsClient } from "./ViewsClient";

export const dynamic = "force-dynamic";
export const metadata = { title: "Views · Pantry" };

export default async function ViewsPage() {
  if ((await requireStaff()).role !== "Owner") notFound();
  const [views, tags, data] = await Promise.all([listViews(prisma), listTags(prisma), getAppData()]);
  return (
    <ViewsClient
      initialViews={views}
      initialTags={tags.map((t) => ({ id: t.id, label: t.label, count: t._count.recipes }))}
      categories={data.categories.map((c) => ({ id: c.id, label: c.label }))}
      recipes={data.recipes}
      recipeTags={data.recipeTags}
    />
  );
}
