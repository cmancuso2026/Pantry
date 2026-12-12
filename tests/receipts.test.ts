/**
 * Phase 5: receipts from Gmail (direct and forwarded), Publix line-by-line
 * transcription, duplicates, AI fallbacks, remembered corrections, insights and
 * suggestions. All receipts here are made up (tests/fixtures/receipts).
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cents, reconcile, itemKeyOf, type Transcript } from "../src/server/receipts/types";
import { detectStore, htmlToText, parseForwardDate, parseGmailMessage, PAYMENT_REMOVED, redactPayment, unwrapForward, type MailMessage } from "../src/server/receipts/mail";
import { parsePublix, PublixParseError } from "../src/server/receipts/publix";
import { importMessage, syncMailbox, nameItems, correctItems, checkGmail, MAX_ATTEMPTS, type ReceiptDeps } from "../src/server/receipts/import";
import { fromWire, type ItemNamer, type Transcriber } from "../src/server/receipts/ai";
import { sealToken, openToken } from "../src/server/receipts/crypto";
import { accessToken, exchangeCode, gmailApi, GoogleAuthExpired, GMAIL_SCOPE, type GmailApi, type GoogleConfig } from "../src/server/receipts/gmail";
import { covers, dueItems, itemStats, loadPurchases, mealIdeas, spendByCategory, spendByStore, type Info, type Purchase } from "../src/server/receipts/insights";
import { zonedToUtc, monthOf, lastMonths } from "../src/lib/zoned";
import { testDb, wipe, ROOT } from "./helpers";

const FIX = path.join(ROOT, "tests/fixtures/receipts");
const BODY = fs.readFileSync(path.join(FIX, "publix-body.txt"), "utf8");
const FORWARDED = fs.readFileSync(path.join(FIX, "publix-forwarded.txt"), "utf8");
const TZ = "America/New_York";

const mail = (over: Partial<MailMessage>): MailMessage => ({ id: "m1", receivedAt: new Date("2026-12-12T03:44:03Z"), from: "", subject: "", text: "", ...over });
const forwardedMsg = (id = "fwd1") => mail({ id, from: "Test Person <test.person@work.example>", subject: "Fw: [EXTERNAL] Your Publix receipt.", text: FORWARDED });
const directMsg = (id = "dir1") => mail({ id, receivedAt: new Date("2026-03-08T23:06:00Z"), from: "Publix Super Markets <no-reply@exact.publix.com>", subject: "Your Publix receipt.", text: BODY });

describe("money and time", () => {
  it("reads printed amounts as whole cents", () => {
    expect(cents("12.99")).toBe(1299);
    expect(cents("-3.00")).toBe(-300);
    expect(cents("$1,204.5")).toBe(120450);
    expect(cents("0.00")).toBe(0);
    expect(cents("abc")).toBeNull();
    expect(cents(null)).toBeNull();
  });
  it("turns the receipt's local time into UTC, across daylight saving", () => {
    expect(zonedToUtc("2026-03-08T18:05", TZ).toISOString()).toBe("2026-03-08T22:05:00.000Z"); // EDT began that morning
    expect(zonedToUtc("2026-01-15T12:00", TZ).toISOString()).toBe("2026-01-15T17:00:00.000Z");
    expect(monthOf(new Date("2026-11-01T02:00:00Z"), TZ)).toBe("2026-10");
    expect(lastMonths(new Date("2026-02-10T12:00:00Z"), 3, TZ)).toEqual(["2025-12", "2026-01", "2026-02"]);
  });
});

describe("email: direct and forwarded", () => {
  it("unwraps an Outlook forward to the original sender, subject and body", () => {
    const u = unwrapForward(forwardedMsg());
    expect(u.via).toBe("forwarded");
    expect(u.from).toBe("Publix Super Markets <no-reply@exact.publix.com>");
    expect(u.subject).toBe("[EXTERNAL] Your Publix receipt.");
    expect(u.body.startsWith("Thank you for shopping with us.")).toBe(true);
  });
  it("unwraps a Gmail forward and a quoted forward", () => {
    const gm = `Hi\n\n---------- Forwarded message ---------\nFrom: Publix Super Markets <no-reply@exact.publix.com>\nDate: Sun, Mar 8, 2026 at 6:10 PM\nSubject: Your Publix receipt.\nTo: <test.person@work.example>\n\n${BODY}`;
    const u = unwrapForward(mail({ subject: "Fwd: Your Publix receipt.", text: gm }));
    expect(u).toMatchObject({ via: "forwarded", subject: "Your Publix receipt." });
    expect(u.body).toBe(BODY);
    const quoted = `> From: Wild Fork <orders@wildfork.example>\n> Subject: Your order is confirmed\n>\n> Order total $10.00`;
    expect(unwrapForward(mail({ subject: "FW: order", text: quoted }))).toMatchObject({ via: "forwarded", from: "Wild Fork <orders@wildfork.example>", body: "Order total $10.00" });
  });
  it("keeps a forward's original send date (Wild Fork prints only the time)", () => {
    const text = `---------- Forwarded message ---------\nFrom: Wild Fork <talk@orders.wildfork.example>\nDate: Sun, Nov 15, 2026 at 1:15 PM\nSubject: Your Purchase Receipt - Ticket #1\nTo: <someone@example.invalid>\n\nOrder Items\n*Line Total:* $25.23\n*Final Total:* $25.23`;
    const u = unwrapForward(mail({ subject: "Fwd: Your Purchase Receipt - Ticket #1", text }));
    expect(u).toMatchObject({ via: "forwarded", subject: "Your Purchase Receipt - Ticket #1", sentLocal: "2026-11-15T13:15" });
    expect(detectStore(u)).toBe("wildfork");
    expect(parseForwardDate("Sunday, November 15, 2026 1:15 PM")).toBe("2026-11-15T13:15");
    expect(parseForwardDate("November 15, 2026 at 12:05:00 AM EST")).toBe("2026-11-15T00:05");
    expect(parseForwardDate("11/15/2026 9:05 AM")).toBe("2026-11-15T09:05");
    expect(parseForwardDate("15 Nov 2026")).toBe("2026-11-15T12:00");
    expect(parseForwardDate("no date here")).toBeNull();
  });
  it("leaves a direct email as it came", () => {
    expect(unwrapForward(directMsg())).toMatchObject({ via: "direct", subject: "Your Publix receipt.", body: BODY });
  });
  it("knows Publix and Wild Fork receipts from everything else", () => {
    expect(detectStore(unwrapForward(forwardedMsg()))).toBe("publix");
    expect(detectStore(unwrapForward(directMsg()))).toBe("publix");
    const wf = (subject: string, body: string) => detectStore({ via: "direct", from: "Wild Fork Foods <hello@wildfork.example>", subject, body });
    expect(wf("Your Wild Fork order is confirmed", "Order total $84.20")).toBe("wildfork");
    expect(wf("20% off steaks this weekend", "Shop now $9.99")).toBeNull();
    expect(detectStore({ via: "direct", from: "alerts@jobs.example", subject: "Jobs near Wild Fork", body: "$124,000/yr" })).toBeNull();
    expect(detectStore({ via: "direct", from: "Publix <news@publix.com>", subject: "This week's BOGO deals", body: "Save big" })).toBeNull();
  });
  it("reads Gmail's message format, and HTML-only emails keep their lines", () => {
    const html = `<html><head><style>p{}</style></head><body><table>${BODY.split("\n")
      .map((l) => `<tr><td>${l.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")}</td></tr>`)
      .join("")}</table></body></html>`;
    const raw = {
      id: "g1",
      internalDate: String(Date.parse("2026-03-08T23:06:00Z")),
      payload: {
        mimeType: "multipart/alternative",
        headers: [
          { name: "From", value: "Publix Super Markets <no-reply@exact.publix.com>" },
          { name: "Subject", value: "Your Publix receipt." },
        ],
        parts: [{ mimeType: "text/html", body: { data: Buffer.from(html).toString("base64url") } }],
      },
    };
    const m = parseGmailMessage(raw);
    expect(m).toMatchObject({ id: "g1", subject: "Your Publix receipt." });
    expect(m.receivedAt.toISOString()).toBe("2026-03-08T23:06:00.000Z");
    const fromHtml = parsePublix(m.text);
    const fromText = parsePublix(BODY);
    expect(fromHtml.ok).toBe(true);
    expect(fromHtml.transcript.lines.map((l) => [l.text, l.priceCents])).toEqual(fromText.transcript.lines.map((l) => [l.text, l.priceCents]));
    expect(htmlToText("<p>a&nbsp;&amp;&#36;1</p><p>b</p>")).toBe("a &$1\n\nb");
  });
});

describe("payment details", () => {
  it("are removed before storing or the AI; items, totals and tender amounts stay", () => {
    const body = [
      "Tc Wht Bread F 2.99",
      "Pkg x 1000 Ct F 4.99",
      "  Total 7.98",
      "  Credit 7.98",
      "American Express: *6739 $7.98",
      "Credit Card Purchase",
      "Auth/Trace: 821381/042588 Ctls",
      "Reference: 006786129812",
      "A000000025010901",
      "AMERICAN EXPRESS",
      "Paid with Visa ending in 4242",
      "* Survey Code 1024123651047771 *",
    ].join("\n");
    expect(redactPayment(body).split("\n")).toEqual(["Tc Wht Bread F 2.99", "Pkg x 1000 Ct F 4.99", "  Total 7.98", "  Credit 7.98", PAYMENT_REMOVED, "* Survey Code 1024123651047771 *"]);
    expect(parsePublix(redactPayment(BODY)).transcript).toEqual(parsePublix(BODY).transcript);
  });
});

describe("Publix receipts, line by line", () => {
  const r = parsePublix(BODY);
  const t = r.transcript;
  it("copies every line exactly, with the totals as printed", () => {
    expect(r.ok).toBe(true);
    expect(t.flags).toEqual([]);
    expect(t.lines.map((l) => l.text)).toEqual([
      "Sample Paper Towel 6Rl",
      "Test Brand Chkn Brst Bnls",
      "Demo Whole Milk Gal",
      "Demo Whole Milk Gal",
      "Bananas",
      "Limes",
      "Sample Pasta Penne",
      "Fake Yel Onions 3Lb",
      "Fake Yel Onions 3Lb",
      "Ex Shredded Mozz 8Oz",
      "Sample Lager 6Pk",
      "Club Publix Perk",
    ]);
    expect(t).toMatchObject({ subtotalCents: 5317, taxCents: 157, totalCents: 5474, savingsCents: 708, purchasedAtText: "03/08/2026 06:05PM", purchasedAtLocal: "2026-03-08T18:05", location: "Example Plaza, 100 Sample Rd, Testville, FL 33000" });
    expect(t.uniqueBits).toEqual(["store 9999", "9999 ZZZ 000 111"]);
  });
  it("reads weighed items, multiples, deals, savings, free items and tax flags", () => {
    const by = (text: string, n = 0) => t.lines.filter((l) => l.text === text)[n]!;
    expect(by("Bananas")).toMatchObject({ weight: "2.10", unit: "lb", unitPriceCents: 69, priceCents: 145, qty: null, taxFlag: "F" });
    expect(by("Limes")).toMatchObject({ qty: "4", unitPriceCents: 50, priceCents: 200 });
    expect(by("Sample Pasta Penne")).toMatchObject({ qty: "1", deal: "2 for $4.00", priceCents: 200, savingsCents: 59 });
    expect(by("Fake Yel Onions 3Lb", 1)).toMatchObject({ priceCents: 0, savingsCents: 399 });
    expect(by("Sample Paper Towel 6Rl").taxFlag).toBeNull();
    expect(by("Sample Lager 6Pk")).toMatchObject({ taxFlag: "T", printed: ["Sample Lager 6Pk T 10.99", "Age Bypassed"] });
    expect(by("Club Publix Perk")).toMatchObject({ kind: "adjustment", priceCents: -200 });
    expect(by("Bananas").printed).toEqual(["Bananas F", " $0.69/lb x 2.10 lb 1.45"]);
  });
  it("never reads card details", () => {
    expect(JSON.stringify(t)).not.toMatch(/0000|Visa/);
  });
  it("flags a receipt whose lines don't add up instead of fixing it", () => {
    const bad = parsePublix(BODY.replace("Demo Whole Milk Gal F 4.29", "Demo Whole Milk Gal F 4.92"));
    expect(bad.ok).toBe(false);
    expect(bad.transcript.flags[0]).toMatch(/Lines add up to \$53\.80, but the subtotal is \$53\.17/);
    expect(bad.transcript.lines.find((l) => l.text === "Demo Whole Milk Gal")!.priceCents).toBe(492);
    expect(() => parsePublix("hello")).toThrow(PublixParseError);
  });
  it("flags a missing date", () => {
    const nodate = parsePublix(BODY.replace("03/08/2026 06:05PM", ""));
    expect(nodate.transcript.purchasedAtLocal).toBeNull();
    expect(nodate.transcript.flags).toContain("Purchase date not found on the receipt");
  });
});

// ---------- with the database ----------

const wildForkTranscript = (orderNo = "WF-1001"): Transcript =>
  fromWire(
    {
      isReceipt: true,
      storeName: "Wild Fork",
      location: null,
      purchasedAtText: "Mar 20, 2026",
      purchasedAtLocal: "2026-03-20T12:00",
      subtotal: "50.00",
      tax: null,
      total: "50.00",
      savings: null,
      orderNumber: orderNo,
      lines: [
        { kind: "item", text: "Sample Ribeye Steak 2-Pack", printed: ["Sample Ribeye Steak 2-Pack x1 $30.00"], qty: "1", weight: null, unit: null, unitPrice: null, deal: null, price: "30.00", savings: null },
        { kind: "item", text: "Sample Chicken Thighs 2 lb", printed: ["Sample Chicken Thighs 2 lb x1 $20.00"], qty: "1", weight: null, unit: null, unitPrice: null, deal: null, price: "20.00", savings: null },
      ],
      missing: ["tax"],
    },
    "wildfork",
  )!;

describe("importing receipt emails", () => {
  const db = testDb();
  const noAi: ReceiptDeps = { tz: TZ, transcribe: null, namer: null };
  beforeEach(() => wipe(db));
  afterAll(() => db.$disconnect());

  it("saves a forwarded receipt once, dated by the receipt (not the forward), and the direct copy as a duplicate", async () => {
    const a = await importMessage(db, forwardedMsg(), noAi);
    expect(a.status).toBe("Imported");
    const r = (await db.receipt.findUnique({ where: { id: a.receiptId! }, include: { lines: { orderBy: { position: "asc" } } } }))!;
    expect(r).toMatchObject({ store: "publix", via: "forwarded", engine: "rules", totalCents: 5474, flags: [] });
    expect(r.purchasedAt!.toISOString()).toBe("2026-03-08T22:05:00.000Z");
    expect(r.lines).toHaveLength(12);
    expect(r.lines[4]!.weight!.toString()).toBe("2.1");
    expect(r.rawText.startsWith("Thank you for shopping")).toBe(true);
    // Card and payment lines are never stored.
    expect(r.rawText).toContain(PAYMENT_REMOVED);
    expect(r.rawText).not.toMatch(/\*0000|Visa|Card Purchase/);

    const b = await importMessage(db, directMsg(), noAi);
    expect(b).toEqual({ status: "Duplicate", receiptId: a.receiptId });
    expect(await db.receipt.count()).toBe(1);
    expect((await db.receiptEmail.findMany()).map((e) => e.status).sort()).toEqual(["Duplicate", "Imported"]);
    // Items are waiting for a plain name.
    expect(await db.itemInfo.count({ where: { source: "none" } })).toBe(9);
  });

  it("asks the AI only when the Publix lines don't add up, and keeps the flagged rules copy otherwise", async () => {
    const broken = BODY.replace("Demo Whole Milk Gal F 4.29", "Demo Whole Milk Gal F 4.92");
    const transcribe = vi.fn<Transcriber>(async () => ({ transcript: null, model: "fake" }));
    const res = await importMessage(db, mail({ id: "x1", from: "no-reply@exact.publix.com", subject: "Your Publix receipt.", text: broken }), { ...noAi, transcribe });
    expect(transcribe).toHaveBeenCalledTimes(1);
    expect(res.status).toBe("Imported");
    const r = (await db.receipt.findFirst())!;
    expect(r.engine).toBe("rules");
    expect(r.flags.join(" ")).toMatch(/subtotal/);

    await importMessage(db, directMsg("ok1"), { ...noAi, transcribe });
    expect(transcribe).toHaveBeenCalledTimes(1); // a clean receipt never goes to the AI
  });

  it("reads Wild Fork with the AI, flags what isn't printed, and needs a key to do it", async () => {
    const wfMsg = mail({ id: "wf1", receivedAt: new Date("2026-03-21T10:00:00Z"), from: "Wild Fork <orders@wildfork.example>", subject: "Your Wild Fork order is confirmed", text: "Order WF-1001\nOrder total $50.00" });
    expect(await importMessage(db, wfMsg, noAi)).toMatchObject({ status: "Failed", reason: expect.stringMatching(/ANTHROPIC_API_KEY/) });
    const transcribe: Transcriber = async () => ({ transcript: wildForkTranscript(), model: "fake" });
    const res = await importMessage(db, wfMsg, { ...noAi, transcribe });
    expect(res.status).toBe("Imported");
    const r = (await db.receipt.findUnique({ where: { id: res.receiptId! } }))!;
    expect(r).toMatchObject({ store: "wildfork", engine: "claude", totalCents: 5000, taxCents: null });
    expect(r.flags).toContain("Not printed: tax");
    expect((await db.receiptEmail.findUnique({ where: { id: "wf1" } }))!.attempts).toBe(2);

    const offer = mail({ id: "wf2", from: "Wild Fork <hello@wildfork.example>", subject: "Your order of savings: 20% off", text: "$5 off" });
    expect((await importMessage(db, offer, { ...noAi, transcribe: async () => ({ transcript: null, model: "fake" }) })).status).toBe("NotReceipt");
  });

  it("reads each Gmail message once, retries failures a few times, and skips non-receipts", async () => {
    const msgs: Record<string, MailMessage> = {
      fwd1: forwardedMsg(),
      job: mail({ id: "job", from: "alerts@jobs.example", subject: "Wild Fork is hiring", text: "Apply" }),
      wf1: mail({ id: "wf1", from: "Wild Fork <orders@wildfork.example>", subject: "Order confirmed", text: "Total $50.00" }),
    };
    const get = vi.fn(async (id: string) => msgs[id]!);
    const api: GmailApi = { profileEmail: async () => "me@example.invalid", search: async () => Object.keys(msgs), get };
    const s1 = await syncMailbox(db, api, noAi, true);
    expect(s1).toMatchObject({ looked: 3, imported: 1, notReceipts: 1, failed: 1 });
    const s2 = await syncMailbox(db, api, noAi, false);
    expect(s2).toMatchObject({ looked: 1, failed: 1 }); // only the failed Wild Fork email is tried again
    for (let i = 0; i < MAX_ATTEMPTS; i++) await syncMailbox(db, api, noAi, false);
    expect((await syncMailbox(db, api, noAi, false)).looked).toBe(0);
    expect(await db.receipt.count()).toBe(1);
  });

  it("names items with the AI, and Cole's corrections are remembered and never overwritten", async () => {
    await importMessage(db, forwardedMsg(), noAi);
    const namer = vi.fn<ItemNamer>(async (items) => ({
      model: "fake",
      items: items.map((i) => ({ key: i.key, name: `Plain ${i.text}`, category: /Chkn/.test(i.text) ? "Meat" : "Other", detail: /Chkn/.test(i.text) ? "Chicken" : "Unknown" })),
    }));
    expect(await nameItems(db, namer)).toBe(9);
    const chicken = itemKeyOf("publix", "Test Brand Chkn Brst Bnls");
    expect(await db.itemInfo.findUnique({ where: { key: chicken } })).toMatchObject({ name: "Plain Test Brand Chkn Brst Bnls", category: "Meat", detail: "Chicken", source: "ai" });

    const towel = itemKeyOf("publix", "Sample Paper Towel 6Rl");
    await correctItems(db, [towel], { name: "Paper towels", category: "Household", detail: "Paper goods" });
    // A later receipt with the same printed text uses the correction; the AI isn't asked again.
    await importMessage(db, mail({ id: "later", from: "no-reply@exact.publix.com", subject: "Your Publix receipt.", text: BODY.replace("03/08/2026", "04/09/2026") }), noAi);
    namer.mockClear();
    await nameItems(db, namer);
    expect(namer).not.toHaveBeenCalled();
    expect(await db.itemInfo.findUnique({ where: { key: towel } })).toMatchObject({ name: "Paper towels", source: "owner" });

    // Corrections are passed to the AI as examples for new items.
    await db.itemInfo.create({ data: { key: "publix:new thing", store: "publix", text: "New Thing" } });
    await nameItems(db, namer);
    expect(namer.mock.calls[0]![1]).toEqual([{ text: "Sample Paper Towel 6Rl", name: "Paper towels", category: "Household", detail: "Paper goods" }]);
  });

  it("the naming job keeps going later if the AI fails", async () => {
    await importMessage(db, forwardedMsg(), noAi);
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await nameItems(db, async () => Promise.reject(new Error("down")))).toBe(0);
    spy.mockRestore();
    expect(await db.itemInfo.count({ where: { source: "none" } })).toBe(9);
  });
});

describe("Google sign-in and Gmail", () => {
  const db = testDb();
  const cfg: GoogleConfig = { clientId: "cid", clientSecret: "test-secret", redirectUri: "http://localhost:3000/api/gmail/callback" };
  beforeEach(() => wipe(db));
  afterAll(() => db.$disconnect());

  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  it("stores the refresh token encrypted", () => {
    const sealed = sealToken("1//refresh", "test-secret");
    expect(sealed).not.toContain("refresh");
    expect(openToken(sealed, "test-secret")).toBe("1//refresh");
    expect(() => openToken(sealed, "other-secret")).toThrow();
  });

  it("requires a refresh token and the read-only Gmail scope", async () => {
    const ok = vi.fn(async () => res(200, { refresh_token: "r", access_token: "a", scope: `openid ${GMAIL_SCOPE}` }));
    expect(await exchangeCode(cfg, "code", ok as unknown as typeof fetch)).toEqual({ refreshToken: "r", accessToken: "a", scope: `openid ${GMAIL_SCOPE}` });
    const noScope = async () => res(200, { refresh_token: "r", access_token: "a", scope: "openid" });
    await expect(exchangeCode(cfg, "code", noScope as unknown as typeof fetch)).rejects.toThrow(/Gmail read access/);
    const expired = async () => res(400, { error: "invalid_grant" });
    await expect(accessToken(cfg, "r", expired as unknown as typeof fetch)).rejects.toBeInstanceOf(GoogleAuthExpired);
  });

  it("searches page by page and reads messages with the access token", async () => {
    const calls: string[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push(url);
      expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer tok");
      if (url.includes("/messages?")) return url.includes("pageToken=p2") ? res(200, { messages: [{ id: "c" }] }) : res(200, { messages: [{ id: "a" }, { id: "b" }], nextPageToken: "p2" });
      return res(200, { id: "a", internalDate: "0", payload: { headers: [{ name: "Subject", value: "S" }], mimeType: "text/plain", body: { data: Buffer.from("hi").toString("base64url") } } });
    }) as unknown as typeof fetch;
    const api = gmailApi("tok", f);
    expect(await api.search("q", 10)).toEqual(["a", "b", "c"]);
    expect(await api.get("a")).toMatchObject({ id: "a", subject: "S", text: "hi" });
    expect(calls.every((c) => c.startsWith("https://gmail.googleapis.com/gmail/v1/users/me/"))).toBe(true);
  });

  it("a full check imports receipts, and an expired sign-in is shown to Cole", async () => {
    await db.gmailConnection.create({ data: { email: "me@example.invalid", refreshToken: sealToken("r", cfg.clientSecret), scope: GMAIL_SCOPE } });
    const raw = { id: "fwd1", internalDate: String(Date.now()), payload: { mimeType: "text/plain", headers: [{ name: "From", value: "Test <t@work.example>" }, { name: "Subject", value: "Fw: [EXTERNAL] Your Publix receipt." }], body: { data: Buffer.from(FORWARDED).toString("base64url") } } };
    let q = "";
    const f = (async (url: string) => {
      if (url.startsWith("https://oauth2.googleapis.com/token")) return res(200, { access_token: "tok" });
      if (url.includes("/messages?")) {
        q = new URL(url).searchParams.get("q")!;
        return res(200, { messages: [{ id: "fwd1" }] });
      }
      return res(200, raw);
    }) as unknown as typeof fetch;
    const s = await checkGmail(db, cfg, { tz: TZ, transcribe: null, namer: null }, f);
    expect(s).toMatchObject({ imported: 1 });
    expect(q).not.toMatch(/newer_than/); // first check reads all past mail
    const conn = (await db.gmailConnection.findUnique({ where: { id: "owner" } }))!;
    expect(conn).toMatchObject({ fullSyncDone: true, lastError: null });
    await checkGmail(db, cfg, { tz: TZ, transcribe: null, namer: null }, f);
    expect(q).toMatch(/newer_than:30d/);

    const expired = (async () => res(400, { error: "invalid_grant" })) as unknown as typeof fetch;
    await expect(checkGmail(db, cfg, { tz: TZ, transcribe: null, namer: null }, expired)).rejects.toBeInstanceOf(GoogleAuthExpired);
    expect((await db.gmailConnection.findUnique({ where: { id: "owner" } }))!.lastError).toMatch(/Connect Gmail again/);
  });
});

describe("insights and suggestions", () => {
  const day = (iso: string) => new Date(`${iso}T17:00:00Z`);
  const p = (receiptId: string, iso: string, key: string, priceCents: number, store = "publix", kind = "item"): Purchase => ({ receiptId, store, at: day(iso), kind, text: key.split(":")[1]!, key, priceCents });
  const info = new Map<string, Info>([
    ["publix:chkn thighs", { name: "Chicken thighs", category: "Meat", detail: "Chicken", source: "ai" }],
    ["wildfork:chicken thighs 2lb", { name: "Chicken thighs", category: "Meat", detail: "Chicken", source: "owner" }],
    ["publix:grnd beef", { name: "Ground beef", category: "Meat", detail: "Beef", source: "ai" }],
    ["publix:lemons", { name: "Lemons", category: "Produce", detail: "Fruit", source: "ai" }],
    ["publix:diapers", { name: "Diapers size 4", category: "Baby", detail: "Diapers", source: "ai" }],
  ]);
  const purchases: Purchase[] = [
    p("r1", "2026-09-01", "publix:chkn thighs", 900),
    p("r1", "2026-09-01", "publix:lemons", 200),
    p("r1", "2026-09-01", "publix:perk", -300, "publix", "adjustment"),
    p("r2", "2026-09-15", "wildfork:chicken thighs 2lb", 1500, "wildfork"),
    p("r3", "2026-10-01", "publix:chkn thighs", 1000),
    p("r3", "2026-10-01", "publix:grnd beef", 700),
    p("r3", "2026-10-01", "publix:diapers", 2500),
    p("r4", "2026-10-15", "publix:lemons", 220),
    p("r4", "2026-10-15", "publix:unknown thing", 100),
  ];
  const months = ["2026-09", "2026-10"];

  it("spend by category and by detail level, per month, leaving out adjustments", () => {
    const cats = spendByCategory(purchases, info, months, TZ);
    expect(cats.find((c) => c.label === "Meat")).toEqual({ label: "Meat", byMonth: [2400, 1700], total: 4100 });
    expect(cats.find((c) => c.label === "Not sorted yet")!.total).toBe(100);
    expect(cats.flatMap((c) => c.byMonth).every((v) => v >= 0)).toBe(true);
    expect(spendByCategory(purchases, info, months, TZ, "Meat")).toEqual([
      { label: "Chicken", byMonth: [2400, 1000], total: 3400 },
      { label: "Beef", byMonth: [0, 700], total: 700 },
    ]);
  });

  it("spend by store uses what was paid", () => {
    const stores = spendByStore(
      [
        { id: "r1", store: "publix", storeName: "Publix", at: day("2026-09-01"), totalCents: 856, subtotalCents: 800 },
        { id: "r2", store: "wildfork", storeName: "Wild Fork", at: day("2026-09-15"), totalCents: 1500, subtotalCents: 1500 },
        { id: "r3", store: "publix", storeName: "Publix", at: day("2026-10-01"), totalCents: null, subtotalCents: 4200 },
      ],
      months,
      TZ,
    );
    expect(stores).toEqual([
      { label: "Publix", byMonth: [856, 4200], total: 5056 },
      { label: "Wild Fork", byMonth: [1500, 0], total: 1500 },
    ]);
  });

  it("per item: one row across stores and spellings, how often, typical price and last ordered", () => {
    const items = itemStats(purchases, info, TZ);
    const chicken = items.find((i) => i.id === "chicken thighs")!;
    expect(chicken).toMatchObject({ name: "Chicken thighs", source: "owner", orders: 3, typicalCents: 1000, intervalDays: 15, spentCents: 3400, stores: ["publix", "wildfork"] });
    expect(chicken.lastAt.toISOString()).toBe(day("2026-10-01").toISOString());
    expect(items.find((i) => i.id === "unknown thing")).toMatchObject({ name: "unknown thing", source: "none", category: null });
  });

  it("items likely due: bought on 3+ days and about their usual gap since", () => {
    const items = itemStats(purchases, info, TZ);
    expect(dueItems(items, day("2026-10-14")).map((d) => d.item.name)).toEqual(["Chicken thighs"]);
    expect(dueItems(items, day("2026-10-05"))).toEqual([]); // too soon
    expect(dueItems(items, day("2027-01-30"))).toEqual([]); // long stopped
  });

  it("meal ideas are only ever Pantry's own recipes, matched to what was bought", () => {
    expect(covers("Sweet onions", "Yellow onion")).toBe(true);
    expect(covers("Chicken thighs", "Chicken thighs (bone-in, skin-on)")).toBe(true);
    expect(covers("Chicken breast", "Chicken thighs")).toBe(false);
    expect(covers("Chicken broth", "Chicken thighs")).toBe(false);
    const items = itemStats(purchases, info, TZ);
    const recipes = [
      { id: "lemon-chicken", title: "Lemon chicken", items: ["Chicken thighs (bone-in)", "Lemons", "Garlic", "Salt"] },
      { id: "burgers", title: "Burgers", items: ["Ground beef (80/20)", "Burger buns", "Cheddar", "Lettuce"] },
    ];
    const ideas = mealIdeas(recipes, items, day("2026-10-20"));
    expect(ideas).toEqual([{ recipeId: "lemon-chicken", title: "Lemon chicken", have: ["Chicken thighs (bone-in)", "Lemons"], need: ["Garlic"] }]);
    expect(ideas.every((i) => recipes.some((r) => r.id === i.recipeId))).toBe(true);
    expect(mealIdeas([], items, day("2026-10-20"))).toEqual([]);
  });

  it("loads what was saved", async () => {
    const db = testDb();
    await wipe(db);
    await importMessage(db, forwardedMsg(), { tz: TZ, transcribe: null, namer: null });
    const { purchases: ps, totals } = await loadPurchases(db);
    expect(ps).toHaveLength(12);
    expect(totals).toEqual([expect.objectContaining({ storeName: "Publix", totalCents: 5474 })]);
    expect(reconcile({ lines: ps.map((x) => ({ priceCents: x.priceCents })) as never, subtotalCents: 5317, taxCents: 157, totalCents: 5474 })).toEqual([]);
    await db.$disconnect();
  });
});

describe("demo mode", () => {
  it("never reaches Gmail or the AI", async () => {
    vi.stubEnv("DEMO_MODE", "true");
    vi.stubEnv("GOOGLE_CLIENT_ID", "cid");
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
    vi.stubEnv("ANTHROPIC_API_KEY", "key");
    vi.resetModules();
    const svc = await import("../src/server/receipts/service");
    expect(svc.receiptsGoogleConfig()).toBeNull();
    expect(svc.receiptDeps()).toMatchObject({ transcribe: null, namer: null });
    expect(await svc.checkNow({} as never)).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe("demo receipts", () => {
  it("are made up, read by the same parser, and fully named without AI", async () => {
    const db = testDb();
    await wipe(db);
    const { seedDemoReceipts } = await import("../src/server/demo/receipts");
    await seedDemoReceipts(db, fs.readFileSync(path.join(ROOT, "prisma/seed/demo/publix-receipt.txt"), "utf8"), new Date("2026-12-12T12:00:00Z"));
    expect(await db.receipt.count()).toBe(11);
    expect(await db.receipt.count({ where: { engine: "demo", via: "demo", messageId: null } })).toBe(11);
    expect(await db.itemInfo.count({ where: { source: "none" } })).toBe(0);
    const { purchases, info } = await loadPurchases(db);
    expect(dueItems(itemStats(purchases, info, TZ), new Date("2026-12-22T12:00:00Z")).length).toBeGreaterThan(0);
    await db.$disconnect();
  });
});
