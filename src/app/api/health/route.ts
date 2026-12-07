import { prisma } from "@/server/db";
import { demoSandboxes } from "@/server/demo";
import { env } from "@/server/env";
import { json } from "@/server/http";

export const dynamic = "force-dynamic";

export async function GET() {
  // Demo: check the database without building a visitor sandbox.
  if (env.demo) await demoSandboxes().base.$queryRaw`SELECT 1`;
  else await prisma.$queryRaw`SELECT 1`;
  return json({ ok: true });
}
