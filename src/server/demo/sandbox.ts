/**
 * Per-visitor demo sandboxes (SPEC §10), only used when DEMO_MODE=true.
 *
 * The demo database's `public` schema is the template: the 16 seed recipes plus
 * the demo submissions (prisma/seed-demo.ts). Visitors never write to it. Each
 * visitor gets their own Postgres schema `demo_<id>`, built by replaying the
 * Prisma migrations and copying the template's rows, and a Prisma client bound
 * to that schema. Sandboxes expire 24h after creation; "Reset my demo" and the
 * nightly cron drop them so the next request starts again from the template.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient } from "@prisma/client";

export const DEMO_COOKIE = "pantry_demo";
export const SANDBOX_TTL_MS = 24 * 60 * 60_000;
const TEMPLATE = "public";
/** Not copied: sign-in state, and the demo's own bookkeeping. */
const SKIP_TABLES = new Set(["_prisma_migrations", "Session", "LoginToken", "demo_sandbox", "demo_ai_day"]);

export const newSandboxId = () => crypto.randomBytes(10).toString("hex");
export const isSandboxId = (s: unknown): s is string => typeof s === "string" && /^[a-f0-9]{20}$/.test(s);
export const schemaOf = (id: string) => {
  if (!isSandboxId(id)) throw new Error("Invalid sandbox id");
  return `demo_${id}`;
};

// ---------- which sandbox is this request? ----------

const als = new AsyncLocalStorage<string>();
/** Runs fn with an explicit sandbox (tests, background work). */
export const runInSandbox = <T>(id: string, fn: () => T): T => als.run(id, fn);

export async function currentSandboxId(): Promise<string | null> {
  const fromAls = als.getStore();
  if (fromAls) return fromAls;
  try {
    const { cookies } = await import("next/headers");
    const v = (await cookies()).get(DEMO_COOKIE)?.value;
    return isSandboxId(v) ? v : null;
  } catch {
    return null; // outside a request
  }
}

// ---------- clients ----------

export interface SandboxManager {
  /** Client on the template schema, for bookkeeping only. */
  base: PrismaClient;
  clientFor(id: string): PrismaClient;
  ensure(id: string): Promise<void>;
  reset(id: string): Promise<void>;
  resetAll(): Promise<number>;
  sweepExpired(): Promise<number>;
  disconnectAll(): Promise<void>;
}

export function createSandboxManager(opts: {
  url: string;
  maxClients?: number;
  connectionsPerClient?: number;
  migrationsDir?: string;
  /** Most sandboxes kept at once; beyond this the least recently used are dropped. */
  maxSandboxes?: number;
}): SandboxManager {
  const base = new PrismaClient({ datasources: { db: { url: opts.url } } });
  const maxClients = opts.maxClients ?? 25;
  const migrationsDir = opts.migrationsDir ?? path.join(process.cwd(), "prisma/migrations");
  const clients = new Map<string, PrismaClient>();
  /** id → when we last confirmed the sandbox exists (ms). */
  const confirmed = new Map<string, number>();
  const creating = new Map<string, Promise<void>>();
  let registryReady: Promise<void> | null = null;
  let lastSweep = 0;

  const urlFor = (id: string) => {
    const u = new URL(opts.url);
    u.searchParams.set("schema", schemaOf(id));
    u.searchParams.set("connection_limit", String(opts.connectionsPerClient ?? 2));
    return u.toString();
  };

  function clientFor(id: string): PrismaClient {
    const hit = clients.get(id);
    if (hit) {
      clients.delete(id);
      clients.set(id, hit); // most recently used last
      return hit;
    }
    const c = new PrismaClient({ datasources: { db: { url: urlFor(id) } } });
    clients.set(id, c);
    while (clients.size > maxClients) {
      const [oldId, old] = clients.entries().next().value as [string, PrismaClient];
      clients.delete(oldId);
      // Let in-flight queries finish before closing.
      setTimeout(() => void old.$disconnect(), 30_000).unref?.();
    }
    return c;
  }

  const forget = (id: string) => {
    confirmed.delete(id);
    const c = clients.get(id);
    clients.delete(id);
    if (c) void c.$disconnect();
  };

  function ensureRegistry() {
    registryReady ??= (async () => {
      await base.$executeRawUnsafe(
        `CREATE TABLE IF NOT EXISTS "${TEMPLATE}".demo_sandbox (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(), ready boolean NOT NULL DEFAULT false, ai_uses int NOT NULL DEFAULT 0)`,
      );
      await base.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS "${TEMPLATE}".demo_ai_day (day date PRIMARY KEY, usd numeric NOT NULL DEFAULT 0, runs int NOT NULL DEFAULT 0)`);
    })().catch((e) => {
      registryReady = null;
      throw e;
    });
    return registryReady;
  }

  let plan: Promise<{ statements: string[]; tables: { name: string; cols: { name: string; enumType: string | null }[] }[] }> | null = null;
  function copyPlan() {
    plan ??= (async () => {
      const dirs = fs
        .readdirSync(migrationsDir, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name)
        .sort();
      const statements = dirs.flatMap((d) =>
        fs
          .readFileSync(path.join(migrationsDir, d, "migration.sql"), "utf8")
          .split("\n")
          .filter((l) => !l.trim().startsWith("--"))
          .join("\n")
          .split(/;\s*(?:\n|$)/)
          .map((s) => s.trim())
          .filter(Boolean),
      );
      const cols = await base.$queryRawUnsafe<{ table_name: string; column_name: string; data_type: string; udt_name: string }[]>(
        `SELECT table_name, column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 ORDER BY table_name, ordinal_position`,
        TEMPLATE,
      );
      const fks = await base.$queryRawUnsafe<{ child: string; parent: string }[]>(
        `SELECT cl.relname AS child, pl.relname AS parent FROM pg_constraint c
           JOIN pg_class cl ON cl.oid = c.conrelid JOIN pg_class pl ON pl.oid = c.confrelid
         WHERE c.contype = 'f' AND c.connamespace = (SELECT oid FROM pg_namespace WHERE nspname = $1)`,
        TEMPLATE,
      );
      const byTable = new Map<string, { name: string; enumType: string | null }[]>();
      for (const c of cols) {
        if (SKIP_TABLES.has(c.table_name)) continue;
        if (c.data_type === "ARRAY" && !["_text", "_varchar", "_int4", "_int8", "_float8", "_bool"].includes(c.udt_name)) {
          throw new Error(`Demo copy can't handle array column ${c.table_name}.${c.column_name} (${c.udt_name})`);
        }
        const list = byTable.get(c.table_name) ?? [];
        list.push({ name: c.column_name, enumType: c.data_type === "USER-DEFINED" ? c.udt_name : null });
        byTable.set(c.table_name, list);
      }
      // Parents before children.
      const order: string[] = [];
      const visiting = new Set<string>();
      const visit = (t: string) => {
        if (order.includes(t) || visiting.has(t) || !byTable.has(t)) return;
        visiting.add(t);
        for (const fk of fks) if (fk.child === t && fk.parent !== t) visit(fk.parent);
        visiting.delete(t);
        order.push(t);
      };
      [...byTable.keys()].sort().forEach(visit);
      return { statements, tables: order.map((name) => ({ name, cols: byTable.get(name)! })) };
    })().catch((e) => {
      plan = null;
      throw e;
    });
    return plan;
  }

  async function create(id: string) {
    const schema = schemaOf(id);
    const { statements, tables } = await copyPlan();
    await base.$transaction(
      async (tx) => {
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, schema);
        const done = await tx.$queryRawUnsafe<{ ready: boolean }[]>(`SELECT ready FROM "${TEMPLATE}".demo_sandbox WHERE id = $1`, id);
        if (done[0]?.ready) return; // another request built it
        await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
        await tx.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
        await tx.$executeRawUnsafe(`SET LOCAL search_path TO "${schema}"`);
        for (const s of statements) await tx.$executeRawUnsafe(s);
        for (const t of tables) {
          const names = t.cols.map((c) => `"${c.name}"`).join(", ");
          const exprs = t.cols.map((c) => (c.enumType ? `"${c.name}"::text::"${schema}"."${c.enumType}"` : `"${c.name}"`)).join(", ");
          await tx.$executeRawUnsafe(`INSERT INTO "${schema}"."${t.name}" (${names}) SELECT ${exprs} FROM "${TEMPLATE}"."${t.name}"`);
        }
        await tx.$executeRawUnsafe(
          `INSERT INTO "${TEMPLATE}".demo_sandbox (id, ready) VALUES ($1, true)
           ON CONFLICT (id) DO UPDATE SET ready = true, created_at = now(), last_seen_at = now()`,
          id,
        );
      },
      { timeout: 120_000, maxWait: 30_000 },
    );
  }

  async function ensure(id: string) {
    schemaOf(id);
    const seen = confirmed.get(id);
    if (seen && Date.now() - seen < 60_000) return;
    await ensureRegistry();
    const row = await base.$queryRawUnsafe<{ ready: boolean; created_at: Date }[]>(`SELECT ready, created_at FROM "${TEMPLATE}".demo_sandbox WHERE id = $1`, id);
    const expired = row[0] && Date.now() - row[0].created_at.getTime() > SANDBOX_TTL_MS;
    if (expired) await reset(id);
    if (!row[0]?.ready || expired) {
      let p = creating.get(id);
      if (!p) {
        p = create(id).finally(() => creating.delete(id));
        creating.set(id, p);
      }
      await p;
      await trim(id);
      if (Date.now() - lastSweep > 60 * 60_000) {
        lastSweep = Date.now();
        void sweepExpired().catch((e) => console.error(JSON.stringify({ evt: "demo.sweep_failed", error: String(e) })));
      }
    } else {
      await base.$executeRawUnsafe(`UPDATE "${TEMPLATE}".demo_sandbox SET last_seen_at = now() WHERE id = $1`, id);
    }
    confirmed.set(id, Date.now());
  }

  /** Drops the visitor's copy; the next request rebuilds it from the template. AI use counts are kept. */
  async function reset(id: string) {
    const schema = schemaOf(id);
    await ensureRegistry();
    forget(id);
    await base.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext($1))`, schema);
      await tx.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
      await tx.$executeRawUnsafe(`UPDATE "${TEMPLATE}".demo_sandbox SET ready = false WHERE id = $1`, id);
    });
  }

  async function dropWhere(where: string) {
    await ensureRegistry();
    const rows = await base.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "${TEMPLATE}".demo_sandbox WHERE ${where}`);
    for (const r of rows) {
      if (!isSandboxId(r.id)) continue;
      forget(r.id);
      await base.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${schemaOf(r.id)}" CASCADE`);
      await base.$executeRawUnsafe(`DELETE FROM "${TEMPLATE}".demo_sandbox WHERE id = $1`, r.id);
    }
    return rows.length;
  }

  /** Caps the number of sandboxes (crawlers, people who never come back): drops the least recently seen. */
  async function trim(keep: string) {
    const max = opts.maxSandboxes ?? 500;
    const rows = await base.$queryRawUnsafe<{ n: number }[]>(`SELECT count(*)::int AS n FROM "${TEMPLATE}".demo_sandbox WHERE ready`);
    const n = rows[0]?.n ?? 0;
    if (n <= max) return;
    await dropWhere(`ready AND id <> '${keep}' AND id IN (SELECT id FROM "${TEMPLATE}".demo_sandbox WHERE ready ORDER BY last_seen_at ASC LIMIT ${n - max})`);
  }

  const sweepExpired = () => dropWhere(`created_at < now() - interval '24 hours'`);
  /** Nightly: every visitor starts again from the template. Also drops stray demo_ schemas. */
  async function resetAll() {
    const n = await dropWhere("true");
    const strays = await base.$queryRawUnsafe<{ nspname: string }[]>(`SELECT nspname FROM pg_namespace WHERE nspname ~ '^demo_[a-f0-9]{20}$'`);
    for (const s of strays) await base.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${s.nspname}" CASCADE`);
    return n + strays.length;
  }

  async function disconnectAll() {
    await Promise.all([...clients.values()].map((c) => c.$disconnect()));
    clients.clear();
    confirmed.clear();
    await base.$disconnect();
  }

  return { base, clientFor, ensure, reset, resetAll, sweepExpired, disconnectAll };
}
