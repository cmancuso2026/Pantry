import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { requireStaff } from "@/server/owner";
import { listRecipes } from "@/server/recipes";
import { getCatalog } from "@/server/shopping-list";
import { CATEGORIES } from "@/server/receipts/ai";
import { dueItems, itemStats, loadPurchases, mealIdeas, monthsFor, spendByCategory, spendByStore, spendFlows, UNSORTED, type ItemRow } from "@/server/receipts/insights";
import { receiptsGoogleConfig } from "@/server/receipts/service";
import { fmtMoney, STORE_NAMES } from "@/server/receipts/types";
import { guessSection } from "@/lib/shopping";
import { fmtDay } from "@/lib/zoned";
import { AddToList, GmailActions } from "./clients";
import { SpendSankey } from "./SpendSankey";
import { ItemsTable, type ItemTableRow } from "./ItemsTable";
import { MonthBars, SeriesTable, ShareList, Stat } from "./parts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Spending · Pantry" };

const TABS = [
  ["spending", "Spending"],
  ["items", "Items"],
  ["ideas", "Suggestions"],
  ["receipts", "Receipts"],
] as const;
const RANGES = [3, 6, 12, 24];

type SP = Promise<Record<string, string | string[] | undefined>>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

function link(base: Record<string, string>, change: Record<string, string | null>) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...base, ...change })) if (v) q.set(k, v);
  return `/admin/spending?${q}`;
}

const ago = (d: Date, now: Date) => {
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  return days <= 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

export default async function Spending({ searchParams }: { searchParams: SP }) {
  if ((await requireStaff()).role !== "Owner") notFound();
  const sp = await searchParams;
  const tab = TABS.some(([t]) => t === one(sp.tab)) ? one(sp.tab) : "spending";
  const months = RANGES.includes(Number(one(sp.months))) ? Number(one(sp.months)) : 6;
  const category = one(sp.category) || null;
  const view = one(sp.view) === "list" ? "list" : "flow";
  const base: Record<string, string> = { tab, months: String(months), ...(view === "list" ? { view } : {}) };
  const tz = env.tz;
  const now = new Date();

  const { purchases, info, totals } = await loadPurchases(prisma);
  const receiptCount = totals.length;

  return (
    <>
      <nav className="tabs subtabs" aria-label="Spending">
        {TABS.map(([t, label]) => (
          <a key={t} href={link({ months: String(months) }, { tab: t })} aria-current={t === tab ? "page" : undefined}>
            {label}
          </a>
        ))}
      </nav>
      {tab === "spending" ? <SpendingTab {...{ purchases, info, totals, months, category, base, view, tz, now, receiptCount }} /> : null}
      {tab === "items" ? <ItemsTab items={itemStats(purchases, info, tz)} tz={tz} now={now} /> : null}
      {tab === "ideas" ? <IdeasTab items={itemStats(purchases, info, tz)} now={now} /> : null}
      {tab === "receipts" ? <ReceiptsTab notice={one(sp.gmail)} msg={one(sp.msg)} tz={tz} /> : null}
    </>
  );
}

function SpendingTab(p: {
  purchases: Awaited<ReturnType<typeof loadPurchases>>["purchases"];
  info: Awaited<ReturnType<typeof loadPurchases>>["info"];
  totals: Awaited<ReturnType<typeof loadPurchases>>["totals"];
  months: number;
  category: string | null;
  base: Record<string, string>;
  view: "flow" | "list";
  tz: string;
  now: Date;
  receiptCount: number;
}) {
  const ms = monthsFor(p.now, p.months, p.tz);
  const ranges = (
    <div className="row ranges" role="group" aria-label="Time range">
      {RANGES.map((n) => (
        <a key={n} className={`pillbtn${n === p.months ? " on" : ""}`} href={link({ ...p.base, ...(p.category ? { category: p.category } : {}) }, { months: String(n) })} aria-current={n === p.months ? "true" : undefined}>
          {n} months
        </a>
      ))}
    </div>
  );
  if (!p.receiptCount)
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>Spending</h2>
        </div>
        <p className="empty">
          No receipts yet. <a href="/admin/spending?tab=receipts">Connect Gmail</a> and Pantry reads your Publix and Wild Fork receipts on its own.
        </p>
      </section>
    );

  if (p.category) {
    const details = spendByCategory(p.purchases, p.info, ms, p.tz, p.category);
    const monthly = ms.map((_, i) => details.reduce((a, d) => a + d.byMonth[i]!, 0));
    const total = monthly.reduce((a, b) => a + b, 0);
    return (
      <section className="panel">
        <div className="panel-head">
          <h2>
            <a href={link(p.base, {})} className="crumb">
              Spending
            </a>{" "}
            › {p.category}
          </h2>
          {ranges}
        </div>
        <div className="stats">
          <Stat label={`${p.category}, last ${p.months} months`} value={fmtMoney(total)} />
          <Stat label="Per month" value={fmtMoney(Math.round(total / p.months))} note="average" />
        </div>
        <MonthBars months={ms} values={monthly} label={`${p.category} spending per month`} />
        <h3 className="admin-h">By detail</h3>
        <ShareList rows={details} />
        <details className="tableview">
          <summary>Month by month</summary>
          <SeriesTable months={ms} rows={details} first="Detail" />
        </details>
        <p className="status">Item prices as printed, before tax and store-wide discounts.</p>
      </section>
    );
  }

  const cats = spendByCategory(p.purchases, p.info, ms, p.tz);
  const stores = spendByStore(p.totals, ms, p.tz);
  const monthly = ms.map((_, i) => stores.reduce((a, s) => a + s.byMonth[i]!, 0));
  const total = monthly.reduce((a, b) => a + b, 0);
  const catHref = (label: string) => (label === UNSORTED ? null : link(p.base, { category: label }));
  const flows = p.view === "flow" ? spendFlows(p.purchases, p.info, ms, p.tz, (c) => STORE_NAMES[c as keyof typeof STORE_NAMES] ?? c) : [];
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Spending</h2>
          {ranges}
        </div>
        <div className="stats">
          <Stat label={`Last ${p.months} months`} value={fmtMoney(total)} note="paid, with tax" />
          <Stat label="Per month" value={fmtMoney(Math.round(total / p.months))} note="average" />
          <Stat label="This month" value={fmtMoney(monthly[monthly.length - 1] ?? 0)} />
        </div>
        <MonthBars months={ms} values={monthly} label="Spending per month" />
        <details className="tableview">
          <summary>By store, month by month</summary>
          <SeriesTable months={ms} rows={stores} first="Store" />
        </details>
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Where it went</h2>
          <div className="row ranges" role="group" aria-label="Show as">
            <a className={`pillbtn${p.view === "flow" ? " on" : ""}`} href={link(p.base, { view: null })} aria-current={p.view === "flow" ? "true" : undefined}>
              Flow
            </a>
            <a className={`pillbtn${p.view === "list" ? " on" : ""}`} href={link(p.base, { view: "list" })} aria-current={p.view === "list" ? "true" : undefined}>
              List
            </a>
          </div>
        </div>
        {p.view === "flow" ? (
          <SpendSankey rows={flows} categoryHref={link(p.base, {})} />
        ) : (
          <>
            <ShareList rows={cats} hrefFor={catHref} />
            <details className="tableview">
              <summary>Month by month</summary>
              <SeriesTable months={ms} rows={cats} first="Category" hrefFor={catHref} />
            </details>
          </>
        )}
        <p className="status">Item prices as printed, before tax and store-wide discounts, so these add up to a little more than what was paid.</p>
      </section>
    </>
  );
}

function ItemsTab({ items, tz, now }: { items: ItemRow[]; tz: string; now: Date }) {
  const unnamed = items.filter((i) => i.source === "none").length;
  const rows: ItemTableRow[] = items.map((i) => ({
    id: i.id,
    name: i.name,
    category: i.category ?? UNSORTED,
    rawCategory: i.category,
    detail: i.detail,
    source: i.source,
    keys: i.keys,
    texts: i.texts,
    stores: i.stores.map((st) => STORE_NAMES[st as keyof typeof STORE_NAMES] ?? st).join(", "),
    orders: i.orders,
    lastMs: i.lastAt.getTime(),
    lastLabel: fmtDay(i.lastAt, tz),
    ago: ago(i.lastAt, now),
    typical: i.typicalCents != null ? fmtMoney(i.typicalCents) : null,
    every: i.intervalDays != null ? `every ~${i.intervalDays} days` : null,
    spentCents: i.spentCents,
  }));
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Items</h2>
        <p>
          {items.length} items you&apos;ve ordered, by category. Spent is all time. <span className="tag muted">guess</span> means Pantry named it; fix one and it&apos;s remembered.
        </p>
      </div>
      {unnamed ? <p className="status">{unnamed} items are waiting for a plain name (filled in on the next check).</p> : null}
      <ItemsTable rows={rows} categories={CATEGORIES} unsorted={UNSORTED} />
    </section>
  );
}

async function IdeasTab({ items, now }: { items: ItemRow[]; now: Date }) {
  const [recipes, catalog] = await Promise.all([listRecipes(prisma), getCatalog(prisma)]);
  const due = dueItems(items, now);
  const ideas = mealIdeas(
    recipes.map((r) => ({ id: r.id, title: r.title, items: r.groups.flatMap((g) => g.ingredients.flatMap((i) => i.shopping.map((l) => l.item))) })),
    items,
    now,
  );
  return (
    <>
      <section className="panel">
        <div className="panel-head">
          <h2>Likely due</h2>
          <p>Things you buy regularly and it&apos;s about time again, from your receipts.</p>
        </div>
        {due.length ? (
          <ul className="admin-list">
            {due.map(({ item: i, daysSince, dueInDays }) => (
              <li key={i.id} data-due={i.id}>
                <div>
                  <span className="t">{i.name}</span>
                  <small>
                    Usually every {i.intervalDays} days · last bought {daysSince} days ago
                    {dueInDays < 0 ? ` · ${-dueInDays} days past usual` : dueInDays === 0 ? " · due about now" : ` · due in about ${dueInDays} days`}
                  </small>
                </div>
                <AddToList name={i.name} section={guessSection(i.name, catalog, recipes)} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">Nothing yet. Items show here once they&apos;ve been bought on three separate days.</p>
        )}
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Meals that fit what you buy</h2>
          <p>Only your own Pantry recipes, where you bought most of the shopping items in the last 90 days.</p>
        </div>
        {ideas.length ? (
          <ul className="admin-list">
            {ideas.map((m) => (
              <li key={m.recipeId} data-idea={m.recipeId}>
                <div>
                  <a className="t" href={`/r/${m.recipeId}`}>
                    {m.title}
                  </a>
                  <small>You usually buy: {m.have.join(", ")}</small>
                  {m.need.length ? <small>Also needs: {m.need.join(", ")}</small> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No recipe fits recent receipts closely enough yet.</p>
        )}
      </section>
    </>
  );
}

async function ReceiptsTab({ notice, msg, tz }: { notice: string; msg: string; tz: string }) {
  const [conn, receipts, problems] = await Promise.all([
    prisma.gmailConnection.findUnique({ where: { id: "owner" } }),
    prisma.receipt.findMany({ orderBy: [{ purchasedAt: { sort: "desc", nulls: "first" } }], take: 200, include: { _count: { select: { lines: true } } } }),
    prisma.receiptEmail.findMany({ where: { status: "Failed" }, orderBy: { receivedAt: "desc" }, take: 20 }),
  ]);
  const configured = !!receiptsGoogleConfig();
  return (
    <>
      <section className="panel" id="gmail">
        <div className="panel-head">
          <h2>Gmail</h2>
          <p>
            Reads Publix and Wild Fork receipts, sent straight to Gmail or forwarded from another address. Read-only: Pantry never sends or changes mail. <a href="/privacy">Privacy</a>
          </p>
        </div>
        {notice === "connected" ? <p className="notice">Gmail connected. Pantry is reading your past receipts now; refresh in a minute.</p> : null}
        {notice === "error" ? <p className="notice err">{msg || "Gmail couldn't be connected."}</p> : null}
        {env.demo ? (
          <p className="notice">The demo doesn&apos;t read email. The receipts below are made up.</p>
        ) : !configured ? (
          <p className="notice warn">Gmail isn&apos;t set up on this server yet: add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET (see README, “Receipts from Gmail”).</p>
        ) : (
          <div className="gmail">
            {conn ? (
              <p>
                Connected to <b>{conn.email}</b>. {conn.lastSyncAt ? `Last checked ${conn.lastSyncAt.toLocaleString("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" })}.` : "First check is running."} New receipts are read every 15 minutes.
              </p>
            ) : (
              <p>Not connected.</p>
            )}
            {conn?.lastError ? <p className="notice err">{conn.lastError}</p> : null}
            <GmailActions connected={!!conn} />
          </div>
        )}
      </section>
      <section className="panel">
        <div className="panel-head">
          <h2>Receipts</h2>
          <p>{receipts.length} orders</p>
        </div>
        {receipts.length ? (
          <ul className="admin-list">
            {receipts.map((r) => (
              <li key={r.id} data-receipt={r.id}>
                <div>
                  <a className="t" href={`/admin/spending/receipts/${r.id}`}>
                    {r.storeName} · {r.purchasedAt ? fmtDay(r.purchasedAt, tz) : "date not printed"}
                  </a>
                  <small>
                    {fmtMoney(r.totalCents)} · {r._count.lines} lines{r.via === "forwarded" ? " · forwarded" : ""}
                    {r.engine === "claude" ? " · read by AI" : ""}
                  </small>
                </div>
                {r.flags.length ? <span className="tag">check {r.flags.length}</span> : <span className="tag ok">adds up</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty">No receipts yet.</p>
        )}
      </section>
      {problems.length ? (
        <section className="panel">
          <div className="panel-head">
            <h2>Couldn&apos;t read</h2>
            <p>Retried on the next checks.</p>
          </div>
          <ul className="admin-list">
            {problems.map((e) => (
              <li key={e.id}>
                <div>
                  <span className="t">{e.subject || "(no subject)"}</span>
                  <small>
                    {fmtDay(e.receivedAt, tz)} · {e.reason}
                  </small>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
