import "server-only";
import type { PrismaClient } from "@prisma/client";
import { createSandboxManager, currentSandboxId, type SandboxManager } from "./sandbox";

const g = globalThis as unknown as { __pantryDemo?: SandboxManager };

/** The process-wide sandbox manager (demo mode only). */
export function demoSandboxes(): SandboxManager {
  if (!g.__pantryDemo) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__pantryDemo = createSandboxManager({
      url,
      maxClients: Number(process.env.DEMO_MAX_SANDBOX_CLIENTS) || 25,
      connectionsPerClient: Number(process.env.DEMO_CONNECTIONS_PER_SANDBOX) || 2,
      maxSandboxes: Number(process.env.DEMO_MAX_SANDBOXES) || 500,
    });
  }
  return g.__pantryDemo;
}

/** The current visitor's sandbox client. Never falls back to the template. */
export async function sandboxDb(): Promise<PrismaClient> {
  const id = await currentSandboxId();
  if (!id) throw new Error("No demo sandbox for this request");
  const m = demoSandboxes();
  await m.ensure(id);
  return m.clientFor(id);
}
