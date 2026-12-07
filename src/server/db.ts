import "server-only";
import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { __pantryPrisma?: PrismaClient };

export const prisma: PrismaClient = g.__pantryPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== "production") g.__pantryPrisma = prisma;
