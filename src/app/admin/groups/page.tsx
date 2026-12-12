import { prisma } from "@/server/db";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/owner";
import { listGroups } from "@/server/shop-groups";
import { sectionOptions } from "@/lib/shopping";
import { GroupsEditor } from "./GroupsEditor";

export const dynamic = "force-dynamic";

/** Shopping groups: named sets of items picked on the shopping list like a recipe. */
export default async function GroupsAdmin() {
  if ((await requireStaff()).role !== "Owner") notFound();
  const [groups, storeCategories] = await Promise.all([listGroups(prisma), prisma.storeCategory.findMany({ orderBy: { position: "asc" } })]);
  return <GroupsEditor initial={groups} sections={sectionOptions(storeCategories)} />;
}
