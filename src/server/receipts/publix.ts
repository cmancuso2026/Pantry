/**
 * Publix receipt emails, read by rules (no AI), line by line, exactly as printed.
 *
 * The layout (from Cole's receipts): store address and phone, "Store Manager",
 * then one item per line ending in its price, with an F/T tax flag after the
 * name. Some items put the price on a second line:
 *   "$5.15/lb x 0.39 lb 2.01"   weighed
 *   "$0.99 x 3 2.97"            several of one item
 *   "1 @ 2 for $7.00 3.50"      deal price
 * and "You saved: $0.60" follows a discounted item. Negative lines ("Club Publix
 * Perk -3.00") are store-wide adjustments. Then Subtotal, Sales Tax, Total,
 * payment, SAVINGS, and the date and time near the bottom.
 *
 * Card and payment details are never read. If the lines don't add up to the
 * printed subtotal, `ok` is false and the caller can ask the AI instead.
 */
import { cents, reconcile, type TranscribedLine, type Transcript } from "./types";

const MONEY = String.raw`-?\$?\d[\d,]*\.\d{2}`;
const FLAG = String.raw`(?:F|T|FT|TF|B|N)`;
const PRICED = new RegExp(String.raw`^(.*?\S)\s+(?:(${FLAG})\s+)?(${MONEY})$`);
const NAME_ONLY = new RegExp(String.raw`^(.*?\S)(?:\s+(${FLAG}))?$`);
const WEIGHED = new RegExp(String.raw`^\$?(\d[\d,]*\.\d{2})\s*\/\s*(lb|oz|kg|g)\s*x\s*(\d+(?:\.\d+)?)\s*(?:lb|oz|kg|g)\s+(${MONEY})$`, "i");
const MULTI = new RegExp(String.raw`^\$?(\d[\d,]*\.\d{2})\s*(?:ea\s*)?x\s*(\d+)\s+(${MONEY})$`, "i");
const DEAL = new RegExp(String.raw`^(\d+)\s*@\s*(.+?)\s+(${MONEY})$`);
const SAVED = /^You saved:?\s*\$?(\d[\d,]*\.\d{2})$/i;
const SUBTOTAL = new RegExp(String.raw`^Subtotal\s+(${MONEY})$`, "i");
const TAX = new RegExp(String.raw`^(?:Sales\s+)?Tax\b.*?\s(${MONEY})$`, "i");
const TOTAL = new RegExp(String.raw`^(?:Grand\s+)?Total\s+(${MONEY})$`, "i");
const SAVINGS = /savings:?\s*\$?(\d[\d,]*\.\d{2})/i;
const WHEN = /(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})\s*([AP]M)/i;
const PHONE = /^\(\d{3}\)\s*\d{3}-\d{4}$/;
const REGISTER = /^\d{3,5}\s+[A-Z0-9]{3}\s+\d{3}\s+\d{3}$/;

export class PublixParseError extends Error {}

export interface PublixResult {
  transcript: Transcript;
  /** Lines + adjustments equal the subtotal, and subtotal + tax the total. */
  ok: boolean;
}

const isDetail = (l: string) => WEIGHED.test(l) || MULTI.test(l) || DEAL.test(l);

function emptyLine(text: string, printed: string, taxFlag: string | null): TranscribedLine {
  return { kind: "item", text, printed: [printed], qty: null, weight: null, unit: null, unitPriceCents: null, deal: null, priceCents: null, savingsCents: null, taxFlag, flags: [] };
}

export function parsePublix(body: string): PublixResult {
  const raw = body.split(/\r?\n/);
  const lines = raw.map((l) => l.replace(/ /g, " ").trim());

  let start = lines.findIndex((l) => /^Store Manager:/i.test(l));
  const phoneAt = lines.findIndex((l) => PHONE.test(l));
  if (start < 0) start = phoneAt;
  if (start < 0) throw new PublixParseError("No store header (Store Manager / phone line) found");
  const subAt = lines.findIndex((l, i) => i > start && SUBTOTAL.test(l));
  if (subAt < 0) throw new PublixParseError("No Subtotal line found");

  // Location: the address lines just above the phone number.
  let location: string | null = null;
  if (phoneAt > 0) {
    const addr: string[] = [];
    for (let i = phoneAt - 1; i >= 0 && addr.length < 3; i--) {
      const l = lines[i]!;
      if (!l || l.startsWith("[") || /https?:|thank you/i.test(l)) break;
      addr.unshift(l);
    }
    location = addr.length ? addr.join(", ") : null;
  }

  const out: TranscribedLine[] = [];
  const unread: string[] = [];
  for (let i = start + 1; i < subAt; i++) {
    const l = lines[i]!;
    if (!l) continue;
    const prev = out[out.length - 1];
    const saved = SAVED.exec(l);
    if (saved) {
      if (prev) {
        prev.savingsCents = (prev.savingsCents ?? 0) + cents(saved[1])!;
        prev.printed.push(raw[i]!.trimEnd());
      } else unread.push(l);
      continue;
    }
    const priced = PRICED.exec(l);
    if (priced && !isDetail(l)) {
      const price = cents(priced[3])!;
      const line = emptyLine(priced[1]!, raw[i]!.trimEnd(), priced[2] ?? null);
      line.priceCents = price;
      if (price < 0) line.kind = "adjustment";
      out.push(line);
      continue;
    }
    // An item whose price is on the next line.
    const next = lines.slice(i + 1).find((x) => x) ?? "";
    const named = NAME_ONLY.exec(l);
    if (named && isDetail(next)) {
      const j = lines.indexOf(next, i + 1);
      const line = emptyLine(named[1]!, raw[i]!.trimEnd(), named[2] ?? null);
      line.printed.push(raw[j]!.trimEnd());
      let m: RegExpExecArray | null;
      if ((m = WEIGHED.exec(next))) {
        line.unitPriceCents = cents(m[1]);
        line.unit = m[2]!.toLowerCase();
        line.weight = m[3]!;
        line.priceCents = cents(m[4]);
      } else if ((m = MULTI.exec(next))) {
        line.unitPriceCents = cents(m[1]);
        line.qty = m[2]!;
        line.priceCents = cents(m[3]);
      } else if ((m = DEAL.exec(next))) {
        line.qty = m[1]!;
        line.deal = m[2]!;
        line.priceCents = cents(m[3]);
      }
      out.push(line);
      i = j;
      continue;
    }
    // Notes the register prints between items ("Age Bypassed"): kept with the item above.
    if (prev) prev.printed.push(raw[i]!.trimEnd());
    else unread.push(l);
  }

  const after = lines.slice(subAt);
  const subtotalCents = cents(SUBTOTAL.exec(lines[subAt]!)![1]);
  const taxLines = after.slice(1).filter((l) => TAX.test(l) && !TOTAL.test(l));
  const taxCents = taxLines.length ? taxLines.reduce((a, l) => a + cents(TAX.exec(l)![1])!, 0) : null;
  const totalLine = after.find((l) => TOTAL.test(l));
  const totalCents = totalLine ? cents(TOTAL.exec(totalLine)![1]) : null;
  const totalAt = totalLine ? after.indexOf(totalLine) : 0;
  const savingsLine = after.slice(totalAt).find((l) => SAVINGS.test(l));
  const savingsCents = savingsLine ? cents(SAVINGS.exec(savingsLine)![1]) : null;

  const when = after.map((l) => WHEN.exec(l)).find(Boolean) ?? null;
  let purchasedAtLocal: string | null = null;
  if (when) {
    let h = Number(when[4]) % 12;
    if (when[6]!.toUpperCase() === "PM") h += 12;
    purchasedAtLocal = `${when[3]}-${when[1]!.padStart(2, "0")}-${when[2]!.padStart(2, "0")}T${String(h).padStart(2, "0")}:${when[5]}`;
  }
  const storeNo = /shopping at store\s+(\d+)/i.exec(after.join("\n"))?.[1] ?? null;
  const register = after.find((l) => REGISTER.test(l)) ?? null;

  const transcript: Transcript = {
    store: "publix",
    storeName: "Publix",
    location,
    purchasedAtText: when ? when[0] : null,
    purchasedAtLocal,
    subtotalCents,
    taxCents,
    totalCents,
    savingsCents,
    lines: out,
    flags: [],
    uniqueBits: [storeNo ? `store ${storeNo}` : "", register ?? ""].filter(Boolean),
    engine: "rules",
  };
  const problems = reconcile(transcript);
  if (!when) problems.push("Purchase date not found on the receipt");
  if (unread.length) problems.push(`Lines not understood: ${unread.join(" | ")}`);
  transcript.flags = problems;
  return { transcript, ok: !problems.some((p) => /add up|plus tax|no price|not understood/i.test(p)) };
}
