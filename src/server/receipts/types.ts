/**
 * The shape every receipt transcription produces (Publix rules parser or the AI),
 * before it's saved. Money is whole cents; null = not printed. qty/weight stay
 * decimal strings exactly as printed ("0.39").
 */
export type StoreId = "publix" | "wildfork";

export const STORE_NAMES: Record<StoreId, string> = { publix: "Publix", wildfork: "Wild Fork" };

export interface TranscribedLine {
  kind: "item" | "adjustment";
  /** Item text exactly as printed. */
  text: string;
  /** The receipt lines this came from, verbatim. */
  printed: string[];
  qty: string | null;
  weight: string | null;
  unit: string | null;
  unitPriceCents: number | null;
  deal: string | null;
  priceCents: number | null;
  savingsCents: number | null;
  taxFlag: string | null;
  flags: string[];
}

export interface Transcript {
  store: StoreId;
  storeName: string;
  location: string | null;
  /** As printed, e.g. "10/24/2026 04:27PM". */
  purchasedAtText: string | null;
  /** Local wall-clock time read from the receipt: "YYYY-MM-DDTHH:mm" (store's time zone), or null. */
  purchasedAtLocal: string | null;
  subtotalCents: number | null;
  taxCents: number | null;
  totalCents: number | null;
  savingsCents: number | null;
  lines: TranscribedLine[];
  flags: string[];
  /** Printed identifiers that make the receipt unique (store number, register code). Not card data. */
  uniqueBits: string[];
  engine: "rules" | "claude" | "demo";
}

/** "12.99" / "-3.00" / "$1,204.50" → cents. Null when it isn't a money amount. */
export function cents(s: string | null | undefined): number | null {
  if (s == null) return null;
  const m = /^\s*(-)?\s*\$?\s*(-)?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\s*$/.exec(s);
  if (!m) return null;
  const whole = Number(m[3]!.replace(/,/g, ""));
  const frac = m[4] ? Number(m[4].padEnd(2, "0")) : 0;
  const v = whole * 100 + frac;
  return m[1] || m[2] ? -v : v;
}

export const fmtMoney = (c: number | null | undefined) => {
  if (c == null) return "—";
  const s = (Math.abs(c) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return c < 0 ? `−$${s}` : `$${s}`;
};

/** Links a printed item to its plain name / category (ItemInfo). */
export const itemKeyOf = (store: string, text: string) => `${store}:${text.toLowerCase().replace(/\s+/g, " ").trim()}`;

/** Items + store-wide adjustments compared with the printed subtotal, and subtotal + tax with the total. */
export function reconcile(t: Pick<Transcript, "lines" | "subtotalCents" | "taxCents" | "totalCents">): string[] {
  const problems: string[] = [];
  const sum = t.lines.reduce((a, l) => a + (l.priceCents ?? 0), 0);
  if (t.subtotalCents == null) problems.push("Subtotal not printed");
  else if (sum !== t.subtotalCents) problems.push(`Lines add up to ${fmtMoney(sum)}, but the subtotal is ${fmtMoney(t.subtotalCents)}`);
  if (t.totalCents == null) problems.push("Total not printed");
  else if (t.subtotalCents != null && t.subtotalCents + (t.taxCents ?? 0) !== t.totalCents)
    problems.push(`Subtotal plus tax is ${fmtMoney(t.subtotalCents + (t.taxCents ?? 0))}, but the total is ${fmtMoney(t.totalCents)}`);
  if (t.lines.some((l) => l.kind === "item" && l.priceCents == null)) problems.push("Some items have no price");
  return problems;
}
