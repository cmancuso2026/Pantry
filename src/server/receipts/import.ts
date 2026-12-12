/**
 * Receipt import: Gmail message → unwrapped (direct or forwarded) → store →
 * transcript (Publix rules, else AI) → saved Receipt + lines. Each Gmail message
 * is recorded in ReceiptEmail so it's read once; the same receipt arriving twice
 * (forwarded and direct) is saved once. Plain names and categories are filled in
 * afterwards by nameItems().
 * (No "server-only" import so tests can drive it.)
 */
import { Prisma, type PrismaClient, type ReceiptEmailStatus } from "@prisma/client";
import { zonedToUtc } from "../../lib/zoned";
import type { ItemNamer, Transcriber } from "./ai";
import { openToken } from "./crypto";
import { accessToken, GoogleAuthExpired, gmailApi, type GmailApi, type GoogleConfig } from "./gmail";
import { detectStore, GMAIL_QUERY, redactPayment, unwrapForward, type MailMessage } from "./mail";
import { parsePublix, PublixParseError } from "./publix";
import { itemKeyOf, reconcile, type Transcript } from "./types";

export interface ReceiptDeps {
  tz: string;
  transcribe: Transcriber | null;
  namer: ItemNamer | null;
}

/** A Gmail message that failed (e.g. the AI was down) is retried this many times. */
export const MAX_ATTEMPTS = 4;

const MONEY_PROBLEM = /add up|plus tax|no price/i;

export interface ImportResult {
  status: ReceiptEmailStatus;
  receiptId?: string;
  reason?: string;
}

async function transcribe(store: NonNullable<ReturnType<typeof detectStore>>, body: string, deps: ReceiptDeps): Promise<{ t: Transcript | null; reason?: string }> {
  if (store === "publix") {
    let rules: ReturnType<typeof parsePublix> | null = null;
    try {
      rules = parsePublix(body);
      if (rules.ok) return { t: rules.transcript };
    } catch (e) {
      if (!(e instanceof PublixParseError)) throw e;
    }
    if (deps.transcribe) {
      const ai = (await deps.transcribe(body, store)).transcript;
      if (ai && (!rules || !reconcile(ai).some((p) => MONEY_PROBLEM.test(p)))) {
        ai.flags.push("Read by AI: the Publix layout wasn't recognized or didn't add up");
        return { t: ai };
      }
    }
    if (rules) return { t: rules.transcript }; // kept, with its "doesn't add up" flags
    return { t: null, reason: deps.transcribe ? "The AI couldn't read this Publix email" : "Unrecognized Publix layout (set ANTHROPIC_API_KEY to read it with AI)" };
  }
  if (!deps.transcribe) return { t: null, reason: "Reading Wild Fork receipts needs ANTHROPIC_API_KEY" };
  const ai = (await deps.transcribe(body, store)).transcript;
  return ai ? { t: ai } : { t: null, reason: "Not a receipt" };
}

const uniq = (a: string[]) => [...new Set(a)];

export function fingerprintOf(t: Transcript): string | null {
  if (t.totalCents == null || !(t.purchasedAtLocal || t.purchasedAtText)) return null;
  return [t.store, ...t.uniqueBits, t.purchasedAtLocal ?? t.purchasedAtText, t.totalCents].join("|");
}

export const FORWARD_DATE_FLAG = "Date not printed; using the forwarded email's original date";

/**
 * Forwarded receipts saved without a date (before forwards kept their original date):
 * fetch the message again and date them from the forward header. Safe to run every check.
 */
export async function dateForwards(db: PrismaClient, api: Pick<GmailApi, "get">, tz: string): Promise<number> {
  const undated = await db.receipt.findMany({ where: { purchasedAt: null, via: "forwarded", messageId: { not: null } }, select: { id: true, messageId: true, flags: true }, take: 50 });
  let fixed = 0;
  for (const r of undated) {
    try {
      const local = unwrapForward(await api.get(r.messageId!)).sentLocal;
      if (!local) continue;
      await db.receipt.update({
        where: { id: r.id },
        data: { purchasedAt: zonedToUtc(local, tz), flags: [...r.flags.filter((f) => f !== "Date not printed"), FORWARD_DATE_FLAG] },
      });
      fixed++;
    } catch {
      /* try again on the next check */
    }
  }
  return fixed;
}

/** Saves a transcript. Returns the receipt id, or the existing one if it's a duplicate. */
export async function saveTranscript(
  db: PrismaClient,
  t: Transcript,
  meta: { messageId: string | null; via: string; rawText: string; emailDate: Date | null; forwardedDate?: string | null },
  tz: string,
): Promise<{ receiptId: string; duplicate: boolean }> {
  const flags = [...t.flags];
  if (t.engine === "claude") flags.push(...reconcile(t));
  let purchasedAt: Date | null = null;
  if (t.purchasedAtLocal) purchasedAt = zonedToUtc(t.purchasedAtLocal, tz);
  else if (meta.via === "direct" && meta.emailDate) {
    purchasedAt = meta.emailDate;
    flags.push("Date not printed; using the email's date");
  } else if (meta.via === "forwarded" && meta.forwardedDate) {
    // e.g. Wild Fork prints only the time; a forward keeps the original send date in its header.
    purchasedAt = zonedToUtc(meta.forwardedDate, tz);
    flags.push(FORWARD_DATE_FLAG);
  } else flags.push("Date not printed");

  const fingerprint = fingerprintOf(t);
  if (fingerprint) {
    const dup = await db.receipt.findUnique({ where: { fingerprint }, select: { id: true } });
    if (dup) return { receiptId: dup.id, duplicate: true };
  }
  try {
    const r = await db.$transaction(async (tx) => {
      const receipt = await tx.receipt.create({
        data: {
          store: t.store,
          storeName: t.storeName,
          location: t.location,
          purchasedAt,
          purchasedAtText: t.purchasedAtText,
          subtotalCents: t.subtotalCents,
          taxCents: t.taxCents,
          totalCents: t.totalCents,
          savingsCents: t.savingsCents,
          flags: uniq(flags),
          engine: t.engine,
          fingerprint,
          messageId: meta.messageId,
          via: meta.via,
          rawText: meta.rawText,
          lines: {
            create: t.lines.map((l, i) => ({
              position: i,
              kind: l.kind,
              text: l.text,
              printed: l.printed,
              qty: l.qty,
              weight: l.weight,
              unit: l.unit,
              unitPriceCents: l.unitPriceCents,
              deal: l.deal,
              priceCents: l.priceCents,
              savingsCents: l.savingsCents,
              taxFlag: l.taxFlag,
              itemKey: itemKeyOf(t.store, l.text),
              flags: l.flags,
            })),
          },
        },
      });
      for (const l of t.lines) {
        if (l.kind !== "item") continue;
        const key = itemKeyOf(t.store, l.text);
        await tx.itemInfo.upsert({ where: { key }, create: { key, store: t.store, text: l.text }, update: {} });
      }
      return receipt;
    });
    return { receiptId: r.id, duplicate: false };
  } catch (e) {
    // Two copies saved at the same moment: the other one won.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002" && fingerprint) {
      const dup = await db.receipt.findUnique({ where: { fingerprint }, select: { id: true } });
      if (dup) return { receiptId: dup.id, duplicate: true };
    }
    throw e;
  }
}

async function record(db: PrismaClient, m: MailMessage, r: ImportResult) {
  const data = { status: r.status, reason: r.reason ?? null, receiptId: r.receiptId ?? null };
  await db.receiptEmail.upsert({
    where: { id: m.id },
    create: { id: m.id, receivedAt: m.receivedAt, fromAddr: m.from.slice(0, 300), subject: m.subject.slice(0, 300), ...data },
    update: { ...data, attempts: { increment: 1 } },
  });
}

/** Reads one Gmail message into a receipt (or records why not). */
export async function importMessage(db: PrismaClient, m: MailMessage, deps: ReceiptDeps): Promise<ImportResult> {
  let result: ImportResult;
  try {
    const unwrapped = unwrapForward(m);
    // Card and payment lines never reach the database or the AI.
    const u = { ...unwrapped, body: redactPayment(unwrapped.body) };
    const store = detectStore(u);
    if (!store) result = { status: "NotReceipt" };
    else {
      const { t, reason } = await transcribe(store, u.body, deps);
      if (!t) result = { status: reason === "Not a receipt" ? "NotReceipt" : "Failed", reason };
      else {
        const saved = await saveTranscript(db, t, { messageId: m.id, via: u.via, rawText: u.body, emailDate: m.receivedAt, forwardedDate: u.sentLocal ?? null }, deps.tz);
        result = saved.duplicate ? { status: "Duplicate", receiptId: saved.receiptId } : { status: "Imported", receiptId: saved.receiptId };
      }
    }
  } catch (e) {
    result = { status: "Failed", reason: (e as Error).message.slice(0, 300) };
  }
  await record(db, m, result);
  return result;
}

export interface SyncSummary {
  looked: number;
  imported: number;
  duplicates: number;
  notReceipts: number;
  failed: number;
  named: number;
}

/** Reads every matching message not seen yet. `full` = all past mail (first check), else the last 30 days. */
export async function syncMailbox(db: PrismaClient, api: GmailApi, deps: ReceiptDeps, full: boolean): Promise<SyncSummary> {
  const ids = await api.search(full ? GMAIL_QUERY : `${GMAIL_QUERY} newer_than:30d`, full ? 2000 : 300);
  const seen = await db.receiptEmail.findMany({ where: { id: { in: ids } }, select: { id: true, status: true, attempts: true } });
  const done = new Set(seen.filter((s) => s.status !== "Failed" || s.attempts >= MAX_ATTEMPTS).map((s) => s.id));
  const s: SyncSummary = { looked: 0, imported: 0, duplicates: 0, notReceipts: 0, failed: 0, named: 0 };
  for (const id of [...ids].reverse()) {
    if (done.has(id)) continue;
    s.looked++;
    const r = await importMessage(db, await api.get(id), deps);
    if (r.status === "Imported") s.imported++;
    else if (r.status === "Duplicate") s.duplicates++;
    else if (r.status === "NotReceipt") s.notReceipts++;
    else s.failed++;
  }
  await dateForwards(db, api, deps.tz);
  if (deps.namer) s.named = await nameItems(db, deps.namer);
  return s;
}

/**
 * One full check for the connected account: refresh the Google token, read new
 * mail, name new items, and note the result on the connection.
 */
export async function checkGmail(db: PrismaClient, cfg: GoogleConfig, deps: ReceiptDeps, f: typeof fetch = fetch): Promise<SyncSummary | null> {
  const conn = await db.gmailConnection.findUnique({ where: { id: "owner" } });
  if (!conn) return null;
  try {
    const token = await accessToken(cfg, openToken(conn.refreshToken, cfg.clientSecret), f);
    const summary = await syncMailbox(db, gmailApi(token, f), deps, !conn.fullSyncDone);
    await db.gmailConnection.update({ where: { id: "owner" }, data: { lastSyncAt: new Date(), lastError: null, fullSyncDone: true } });
    return summary;
  } catch (e) {
    const msg = e instanceof GoogleAuthExpired ? e.message : `Couldn't check Gmail: ${(e as Error).message}`;
    await db.gmailConnection.update({ where: { id: "owner" }, data: { lastSyncAt: new Date(), lastError: msg.slice(0, 300) } });
    throw e;
  }
}

// ---------- plain names, categories and corrections ----------

/** Names items the AI hasn't named yet. Cole's corrections are never touched. */
export async function nameItems(db: PrismaClient, namer: ItemNamer, batch = 60, maxBatches = 10): Promise<number> {
  const examples = (await db.itemInfo.findMany({ where: { source: "owner" }, orderBy: { updatedAt: "desc" }, take: 25 })).map((e) => ({
    text: e.text,
    name: e.name ?? e.text,
    category: e.category ?? "Other",
    detail: e.detail ?? "",
  }));
  let done = 0;
  for (let b = 0; b < maxBatches; b++) {
    const todo = await db.itemInfo.findMany({ where: { source: "none" }, orderBy: { createdAt: "asc" }, take: batch });
    if (!todo.length) break;
    let named;
    try {
      named = await namer(
        todo.map((t) => ({ key: t.key, store: t.store, text: t.text })),
        examples,
      );
    } catch (e) {
      console.error(JSON.stringify({ evt: "receipts.naming_failed", error: (e as Error).message }));
      break;
    }
    for (const n of named.items) {
      // Only rows still unnamed: a correction made meanwhile wins.
      done += (await db.itemInfo.updateMany({ where: { key: n.key, source: "none" }, data: { name: n.name, category: n.category, detail: n.detail, source: "ai", model: named.model } })).count;
    }
    if (named.items.length === 0) break;
  }
  return done;
}

/** Cole's correction for one or more printed texts: remembered, and the AI never overwrites it. */
export async function correctItems(db: PrismaClient, keys: string[], v: { name: string; category: string; detail: string }) {
  return (await db.itemInfo.updateMany({ where: { key: { in: keys } }, data: { name: v.name, category: v.category, detail: v.detail, source: "owner" } })).count;
}
