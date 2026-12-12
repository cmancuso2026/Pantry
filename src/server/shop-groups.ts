/**
 * Shopping groups: named sets of items ("Seasonings") that Cole picks on the
 * shopping list like a recipe. Owner-managed in Admin → Shopping groups.
 * (No "server-only" import so tests can drive it.)
 */
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

const ItemSchema = z.object({ name: z.string().trim().min(1).max(120), section: z.string().min(1).max(60) });
export const GroupItemsSchema = z.array(ItemSchema).max(200);

export interface ShopGroup {
  id: string;
  name: string;
  items: { name: string; section: string }[];
}

export async function listGroups(db: PrismaClient): Promise<ShopGroup[]> {
  const rows = await db.shopGroup.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => {
    const items = GroupItemsSchema.safeParse(r.items);
    return { id: r.id, name: r.name, items: items.success ? items.data : [] };
  });
}

/** Drops repeated names (case-insensitive), keeping the first. */
function dedupe(items: { name: string; section: string }[]) {
  const seen = new Set<string>();
  return items.filter((i) => {
    const k = i.name.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export async function createGroup(db: PrismaClient, name: string): Promise<ShopGroup> {
  const last = await db.shopGroup.aggregate({ _max: { position: true } });
  const r = await db.shopGroup.create({ data: { name: name.trim(), position: (last._max.position ?? -1) + 1 } });
  return { id: r.id, name: r.name, items: [] };
}

export async function updateGroup(db: PrismaClient, id: string, change: { name?: string; items?: { name: string; section: string }[] }): Promise<ShopGroup | null> {
  const found = await db.shopGroup.findUnique({ where: { id } });
  if (!found) return null;
  const items = change.items ? dedupe(GroupItemsSchema.parse(change.items)) : undefined;
  const r = await db.shopGroup.update({ where: { id }, data: { ...(change.name ? { name: change.name.trim() } : {}), ...(items ? { items } : {}) } });
  return { id: r.id, name: r.name, items: GroupItemsSchema.parse(r.items) };
}

export async function deleteGroup(db: PrismaClient, id: string): Promise<void> {
  await db.shopGroup.deleteMany({ where: { id } });
}
