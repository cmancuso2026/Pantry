/**
 * Gmail messages → plain receipt text. Receipts arrive two ways (Cole, 2026-12-12):
 * straight from the store, or sent to his work address and forwarded to Gmail.
 * A forward is unwrapped to the original sender, subject and body, so both look
 * the same from here on. Nothing in a message is rewritten except HTML → text.
 */
import type { StoreId } from "./types";

export interface MailMessage {
  id: string;
  /** When Gmail received it (for a forward, when it was forwarded). */
  receivedAt: Date;
  from: string;
  subject: string;
  /** text/plain part, or the HTML part turned into text. */
  text: string;
}

export interface Unwrapped {
  via: "direct" | "forwarded";
  from: string;
  subject: string;
  body: string;
  /** A forward's original send time from its "Date:" / "Sent:" line, as local "YYYY-MM-DDTHH:mm" (null if not readable). */
  sentLocal?: string | null;
}

// ---------- Gmail API message resource ----------

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string };
  parts?: GmailPart[];
}
export interface GmailRawMessage {
  id: string;
  internalDate?: string;
  payload?: GmailPart;
}

const b64url = (s: string) => Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");

function findPart(p: GmailPart | undefined, mime: string): string | null {
  if (!p) return null;
  if (p.mimeType?.toLowerCase().startsWith(mime) && !p.filename && p.body?.data) return b64url(p.body.data);
  for (const c of p.parts ?? []) {
    const hit = findPart(c, mime);
    if (hit != null) return hit;
  }
  return null;
}

export function parseGmailMessage(raw: GmailRawMessage): MailMessage {
  const headers = raw.payload?.headers ?? [];
  const h = (n: string) => headers.find((x) => x.name.toLowerCase() === n)?.value ?? "";
  const plain = findPart(raw.payload, "text/plain");
  const html = plain ? null : findPart(raw.payload, "text/html");
  const dateHeader = Date.parse(h("date"));
  const receivedAt = raw.internalDate ? new Date(Number(raw.internalDate)) : new Date(Number.isNaN(dateHeader) ? Date.now() : dateHeader);
  return { id: raw.id, receivedAt, from: h("from"), subject: h("subject"), text: plain ?? (html ? htmlToText(html) : "") };
}

// ---------- HTML → text ----------

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

/** Keeps the line structure of receipt emails (rows, <br>, <pre>); drops markup, styles and scripts. */
export function htmlToText(html: string): string {
  const pres: string[] = [];
  let s = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(head|style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, inner: string) => {
      pres.push(inner.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""));
      return `\u0000${pres.length - 1}\u0000`;
    })
    .replace(/\s+/g, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table|thead|tbody|section|center)>/gi, "\n")
    .replace(/<(p|div|tr|table|h[1-6])\b[^>]*>/gi, "\n")
    .replace(/<\/(td|th)>/gi, " ")
    .replace(/<[^>]+>/g, "");
  s = s.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => `\n${pres[Number(i)]}\n`);
  return decode(s)
    .split("\n")
    .map((l) => l.replace(/[ \t ]+$/g, "").replace(/^[ \t ]+(?=\S)/, (sp) => (sp.length > 1 ? sp : "")))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// ---------- forwards ----------

const FWD_SUBJECT = /^\s*(fwd?|fw)\s*:/i;
const FWD_MARK = /^(_{8,}|-{3,}\s*Forwarded message\s*-{3,}|Begin forwarded message:?|-{3,}\s*Original Message\s*-{3,})\s*$/i;
const HEADER = /^\s*\**(From|Sent|Date|To|Cc|Subject)\s*:\**\s*(.*)$/i;

/**
 * A forwarded message (Outlook "Fw:", Gmail "Fwd:", Apple Mail) → the original
 * sender, subject and body. Anything else is returned as it came.
 */
export function unwrapForward(m: Pick<MailMessage, "from" | "subject" | "text">): Unwrapped {
  const direct: Unwrapped = { via: "direct", from: m.from, subject: m.subject, body: m.text };
  // Quoted forwards ("> From: ...") are unquoted first.
  const lines = m.text.split(/\r?\n/).map((l) => l.replace(/^(> ?)+/, ""));
  const looksForwarded = FWD_SUBJECT.test(m.subject) || lines.slice(0, 80).some((l) => FWD_MARK.test(l.trim()));
  if (!looksForwarded) return direct;
  for (let i = 0; i < Math.min(lines.length, 120); i++) {
    const first = HEADER.exec(lines[i]!);
    if (!first || first[1]!.toLowerCase() !== "from") continue;
    const fields: Record<string, string> = { from: first[2]!.trim() };
    let j = i + 1;
    for (; j < lines.length && j < i + 12; j++) {
      const l = lines[j]!;
      if (!l.trim()) break;
      const hm = HEADER.exec(l);
      if (hm) fields[hm[1]!.toLowerCase()] = hm[2]!.trim();
      else if (!/^\s/.test(l) && !/[<@]/.test(l)) break; // not a header or a wrapped address line
    }
    if (fields.subject == null) continue;
    return { via: "forwarded", from: fields.from!, subject: fields.subject, body: lines.slice(j).join("\n").replace(/^\n+/, ""), sentLocal: parseForwardDate(fields.date ?? fields.sent ?? "") };
  }
  return direct;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const p2 = (n: number) => String(n).padStart(2, "0");

/**
 * The send time on a forward's header, as written in the forwarder's own time zone:
 * Gmail "Sun, Nov 15, 2026 at 1:15 PM", Outlook "Sunday, November 15, 2026 1:15 PM",
 * Apple "November 15, 2026 at 1:15:00 PM EST", or "11/15/2026 1:15 PM".
 * Returns "YYYY-MM-DDTHH:mm" (12:00 when no time is written), or null.
 */
export function parseForwardDate(s: string): string | null {
  const t = s.replace(/\s+/g, " ").trim();
  let y: number, mo: number, d: number;
  const named = /([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})/.exec(t) ?? /(\d{1,2}) ([A-Za-z]{3,9})\.? (\d{4})/.exec(t);
  const numeric = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t);
  if (named) {
    const [a, b] = /^\d/.test(named[1]!) ? [named[2]!, named[1]!] : [named[1]!, named[2]!];
    mo = MONTHS.indexOf(a.slice(0, 3).toLowerCase()) + 1;
    d = Number(b);
    y = Number(named[3]);
  } else if (numeric) {
    mo = Number(numeric[1]);
    d = Number(numeric[2]);
    y = Number(numeric[3]);
  } else return null;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let hh = 12,
    mm = 0;
  const tm = /(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]\.?M\.?)?/i.exec(t.slice((named ?? numeric)!.index + (named ?? numeric)![0].length));
  if (tm) {
    hh = Number(tm[1]) % 24;
    mm = Number(tm[2]);
    const ap = tm[3]?.toUpperCase().replace(/\./g, "");
    if (ap === "PM" && hh < 12) hh += 12;
    if (ap === "AM" && hh === 12) hh = 0;
  }
  return `${y}-${p2(mo)}-${p2(d)}T${p2(hh)}:${p2(mm)}`;
}

// ---------- payment details ----------

const PAYMENT_LINE = [
  /(\*+|[xX#]{4,})\s?\d{4}\b/, // masked card number: "*6739", "XXXX1234"
  /\bending (in|with)\s+\d{4}\b/i,
  /^\s*(Auth\/Trace|Reference|Approval( Code)?|Auth(orization)? Code|AID|TC|ARQC|Entry Method|Card ?Type|Acct)\s*[:#]/i,
  /^\s*A0{4,}\d+\s*$/, // EMV application id
  /^\s*(AMERICAN EXPRESS|AMEX|VISA|MASTERCARD|MASTER CARD|DISCOVER|DEBIT|CREDIT)\s*$/i,
  /\bCard Purchase\b/i,
];
export const PAYMENT_REMOVED = "[payment details removed by Pantry]";

/**
 * Removes card and payment lines (masked card numbers, auth/trace and reference
 * numbers, card brand) before a receipt is stored or sent to the AI. Item,
 * total and tender-amount lines ("Credit 142.58") are kept.
 */
export function redactPayment(body: string): string {
  let removed = false;
  const out: string[] = [];
  for (const line of body.split(/\r?\n/)) {
    if (PAYMENT_LINE.some((re) => re.test(line))) {
      if (!removed) out.push(PAYMENT_REMOVED);
      removed = true;
      continue;
    }
    out.push(line);
  }
  return out.join("\n");
}

// ---------- which store? ----------

const RECEIPTISH = /\b(receipt|order|purchase|invoice|confirm(ed|ation)?|delivered|delivery)\b/i;

/**
 * The store a receipt is from, or null for anything else (newsletters, offers,
 * job alerts). Looks at the original sender and subject after unwrapping a forward.
 */
export function detectStore(u: Unwrapped): StoreId | null {
  const who = `${u.from} ${u.subject}`;
  if (/publix/i.test(who) && /\bsubtotal\b/i.test(u.body) && /\btotal\b/i.test(u.body)) return "publix";
  if (/wild\s?fork/i.test(who) && RECEIPTISH.test(u.subject) && /\$\s?\d|\d\.\d{2}/.test(u.body)) return "wildfork";
  return null;
}

/** The Gmail search that finds candidate receipt emails (direct and forwarded). */
export const GMAIL_QUERY = '{from:publix.com subject:"publix receipt" "exact.publix.com" from:wildforkfoods.com wildfork "wild fork"} -in:chats -in:sent';
