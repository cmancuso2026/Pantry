/**
 * Server-side page fetch for URL imports (SPEC §6): prefers schema.org/Recipe
 * JSON-LD, else readable text. SSRF-guarded: http(s) only, standard ports, and
 * every connection's resolved address must be public (checked inside the DNS
 * lookup used for the actual connection, so DNS rebinding can't bypass it).
 */
import dns from "node:dns";
import net from "node:net";
import { Agent, fetch as ufetch } from "undici";

export const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const TIMEOUT_MS = 12_000;

export class UrlImportError extends Error {}

export function isPublicAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a = 0, b = 0] = ip.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT (incl. Railway private network)
    if (a === 192 && b === 0) return false;
    if (a === 198 && (b === 18 || b === 19)) return false;
    return true;
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return false;
    if (v.startsWith("::ffff:")) return isPublicAddress(v.slice(7));
    if (/^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v)) return false;
    return true;
  }
  return false;
}

type LookupFn = (hostname: string, options: dns.LookupOptions, cb: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void) => void;

export const guardedLookup: LookupFn = (hostname, options, cb) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return cb(err, "", 4);
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => !isPublicAddress(a.address));
    if (!list.length || bad) return cb(Object.assign(new Error(`Blocked address for ${hostname}`), { code: "EBLOCKED" }), "", 4);
    if (options.all) return cb(null, list);
    cb(null, list[0]!.address, list[0]!.family);
  });
};

export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new UrlImportError("That doesn't look like a web address.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new UrlImportError("Only http and https links can be imported.");
  if (u.username || u.password) throw new UrlImportError("Links with credentials can't be imported.");
  if (u.port && !["80", "443"].includes(u.port)) throw new UrlImportError("Links on unusual ports can't be imported.");
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) && !isPublicAddress(u.hostname.replace(/^\[|\]$/g, ""))) throw new UrlImportError("That address can't be imported.");
  return u;
}

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

const isRecipeType = (t: unknown) => (Array.isArray(t) ? t.some((x) => x === "Recipe") : t === "Recipe");

/** Finds the first schema.org Recipe object in the page's JSON-LD blocks. */
export function findRecipeJsonLd(html: string): Record<string, unknown> | null {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const visit = (node: unknown): Record<string, unknown> | null => {
    if (!node || typeof node !== "object") return null;
    if (Array.isArray(node)) {
      for (const n of node) {
        const r = visit(n);
        if (r) return r;
      }
      return null;
    }
    const o = node as Record<string, unknown>;
    if (isRecipeType(o["@type"])) return o;
    return visit(o["@graph"]) ?? null;
  };
  for (const [, body] of blocks) {
    try {
      const r = visit(JSON.parse((body ?? "").trim()));
      if (r) {
        // Keep the recipe fields; drop bulky page/publisher data.
        const keep = ["name", "description", "author", "recipeYield", "prepTime", "cookTime", "totalTime", "recipeIngredient", "recipeInstructions", "recipeCategory", "recipeCuisine", "url", "tool", "supply", "keywords"];
        return Object.fromEntries(Object.entries(r).filter(([k]) => keep.includes(k)));
      }
    } catch {
      /* malformed block: ignore */
    }
  }
  return null;
}

export function readableText(html: string, max = 60_000): string {
  const body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|li|h[1-6])[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(body)
    .split("\n")
    .map((l) => l.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n")
    .slice(0, max);
}

const agent = new Agent({ connect: { lookup: guardedLookup as never }, headersTimeout: TIMEOUT_MS, bodyTimeout: TIMEOUT_MS });

export interface FetchedPageFull {
  finalUrl: string;
  title: string | null;
  jsonLd: Record<string, unknown> | null;
  text: string;
  html: string;
}

export async function fetchRecipePage(raw: string): Promise<FetchedPageFull> {
  let url = checkUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    let res;
    try {
      res = await ufetch(url, {
        dispatcher: agent,
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "User-Agent": "PantryRecipeImporter/1.0", Accept: "text/html,application/xhtml+xml" },
      });
    } catch (e) {
      const msg = String((e as Error & { cause?: { code?: string } }).cause?.code ?? (e as Error).message);
      throw new UrlImportError(msg.includes("EBLOCKED") ? "That address can't be imported." : "Couldn't reach that page.");
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = checkUrl(new URL(res.headers.get("location")!, url).toString());
      continue;
    }
    if (!res.ok) throw new UrlImportError(`The page answered with an error (${res.status}).`);
    const type = res.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml/.test(type)) throw new UrlImportError("That link isn't a web page.");
    const reader = res.body?.getReader();
    if (!reader) throw new UrlImportError("The page was empty.");
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw new UrlImportError("That page is too large to import.");
      }
      chunks.push(value);
    }
    const html = Buffer.concat(chunks).toString("utf8");
    const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
    return { finalUrl: url.toString(), title: title ? decode(title).trim() : null, jsonLd: findRecipeJsonLd(html), text: readableText(html), html };
  }
  throw new UrlImportError("Too many redirects.");
}
