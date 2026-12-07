/** Household restock items, offered as "Household restock" on the shopping list (no "server-only" so tests can use it). */
import type { PrismaClient } from "@prisma/client";
import { HOUSEHOLD_GROUPS, type HouseholdItem } from "../lib/recipe/schema";

const asGroup = (g: string): HouseholdItem["group"] => ((HOUSEHOLD_GROUPS as readonly string[]).includes(g) ? (g as HouseholdItem["group"]) : "Other");

export async function getHousehold(db: PrismaClient): Promise<HouseholdItem[]> {
  const items = await db.householdItem.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return items.map((i) => ({ name: i.name, group: asGroup(i.group) }));
}

export async function saveHousehold(db: PrismaClient, items: HouseholdItem[]) {
  await db.$transaction(async (tx) => {
    await tx.householdItem.deleteMany({});
    await tx.householdItem.createMany({ data: items.map((x, i) => ({ name: x.name, group: x.group, position: i })) });
  });
}
