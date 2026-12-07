/**
 * A PrismaClient look-alike that picks the real client per call (demo mode:
 * the visitor's sandbox). Model calls return lazy promises, like Prisma's own,
 * so they still work inside `$transaction([...])`.
 */
import type { PrismaClient } from "@prisma/client";

type Resolve = () => Promise<PrismaClient>;

class LazyCall implements PromiseLike<unknown> {
  private p: Promise<unknown> | null = null;
  constructor(
    private readonly resolve: Resolve,
    private readonly model: string,
    private readonly method: string,
    private readonly args: unknown[],
  ) {}
  build(db: PrismaClient): unknown {
    const m = (db as unknown as Record<string, Record<string, (...a: unknown[]) => unknown>>)[this.model];
    if (!m || typeof m[this.method] !== "function") throw new Error(`prisma.${this.model}.${this.method} is not a function`);
    return m[this.method]!(...this.args);
  }
  private run() {
    return (this.p ??= this.resolve().then((db) => this.build(db)));
  }
  then<A = unknown, B = never>(ok?: ((v: unknown) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null): Promise<A | B> {
    return this.run().then(ok, bad);
  }
  catch<B = never>(bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().catch(bad);
  }
  finally(f?: (() => void) | null) {
    return this.run().finally(f);
  }
  get [Symbol.toStringTag]() {
    return "PrismaPromise";
  }
}

export function lazyClient(resolve: Resolve): PrismaClient {
  const models = new Map<string, unknown>();
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (typeof prop !== "string" || prop === "then") return undefined;
      if (prop === "$transaction")
        return async (arg: unknown, opts?: unknown) => {
          const db = await resolve();
          if (Array.isArray(arg)) return db.$transaction(arg.map((c) => (c instanceof LazyCall ? c.build(db) : c)) as never, opts as never);
          return db.$transaction(arg as never, opts as never);
        };
      if (prop.startsWith("$"))
        return (...args: unknown[]) => resolve().then((db) => (db as unknown as Record<string, (...a: unknown[]) => unknown>)[prop]!(...args));
      let m = models.get(prop);
      if (!m) {
        m = new Proxy({}, { get: (_x, method) => (typeof method === "string" ? (...args: unknown[]) => new LazyCall(resolve, prop, method, args) : undefined) });
        models.set(prop, m);
      }
      return m;
    },
  };
  return new Proxy({}, handler) as PrismaClient;
}
