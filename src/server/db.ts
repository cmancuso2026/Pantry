import "server-only";
import { PrismaClient } from "@prisma/client";
import { sandboxDb } from "./demo";
import { lazyClient } from "./demo/lazy-client";

const g = globalThis as unknown as { __pantryPrisma?: PrismaClient };

function make(): PrismaClient {
  // Demo: every call goes to the visitor's own sandbox schema, never the template (SPEC §10).
  if (process.env.DEMO_MODE === "true") return lazyClient(sandboxDb);
  return new PrismaClient();
}

export const prisma: PrismaClient = g.__pantryPrisma ?? make();
if (process.env.NODE_ENV !== "production") g.__pantryPrisma = prisma;
