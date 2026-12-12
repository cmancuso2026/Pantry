/**
 * The shared household shopping list and the quick-add catalog. Every change goes
 * through changeList(), which locks the list row, applies the pure ops from
 * src/lib/list.ts and saves. Items added to the list are remembered in the catalog.
 * (No "server-only" import so tests can drive it.)
 */
import type { Prisma, PrismaClient } from "@prisma/client";
import { applyOp, EMPTY_LIST, ListStateSchema, type ListOp, type ListState } from "../lib/list";

export const LIST_ID = "household";

export interface QuickItem {
  name: string;
  key: string;
  section: string;
}

export const itemKey = (name: string) => name.trim().toLowerCase();

export async function getCatalog(db: PrismaClient | Prisma.TransactionClient): Promise<QuickItem[]> {
  const rows = await db.shopItem.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  return rows.map((r) => ({ name: r.name, key: r.key, section: r.section }));
}

export async function getList(db: PrismaClient | Prisma.TransactionClient): Promise<ListState> {
  const row = await db.shoppingList.findUnique({ where: { id: LIST_ID } });
  if (!row) return EMPTY_LIST;
  const parsed = ListStateSchema.safeParse({
    recipes: row.recipes,
    items: row.items,
    checked: row.checked,
    groups: row.groups,
    staples: row.staples ?? undefined,
    showStaples: row.showStaples,
  });
  return parsed.success ? parsed.data : EMPTY_LIST;
}

/** Applies ops in order to the shared list, atomically. Returns the saved list. */
export async function changeList(db: PrismaClient, ops: ListOp[]): Promise<ListState> {
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('pantry_shopping_list'))`;
    let state = await getList(tx);
    for (const op of ops) state = applyOp(state, op);
    state = ListStateSchema.parse(state);
    const data = { recipes: state.recipes, items: state.items, checked: state.checked, groups: state.groups, staples: state.staples, showStaples: state.showStaples };
    await tx.shoppingList.upsert({ where: { id: LIST_ID }, create: { id: LIST_ID, ...data }, update: data });
    for (const op of ops) {
      if (op.op === "addItems") await remember(tx, op.items);
      if (op.op === "setSection") await tx.shopItem.updateMany({ where: { key: itemKey(op.name) }, data: { section: op.section } });
    }
    return state;
  });
}

/** Adds new names to the quick-add catalog; existing entries are left as they are. */
async function remember(tx: Prisma.TransactionClient, items: { name: string; section: string }[]) {
  const last = await tx.shopItem.aggregate({ _max: { position: true } });
  let pos = (last._max.position ?? -1) + 1;
  for (const i of items) {
    const key = itemKey(i.name);
    if (!key) continue;
    await tx.shopItem.upsert({ where: { key }, create: { name: i.name.trim(), key, section: i.section, position: pos++ }, update: {} });
  }
}

export async function forgetQuickItem(db: PrismaClient, key: string): Promise<void> {
  await db.shopItem.deleteMany({ where: { key: itemKey(key) } });
}
