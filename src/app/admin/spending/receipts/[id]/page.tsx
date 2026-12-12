import { notFound } from "next/navigation";
import { prisma } from "@/server/db";
import { env } from "@/server/env";
import { requireStaff } from "@/server/owner";
import { CATEGORIES } from "@/server/receipts/ai";
import { fmtMoney } from "@/server/receipts/types";
import { ItemEdit, DeleteReceipt } from "../../clients";

export const dynamic = "force-dynamic";
export const metadata = { title: "Receipt · Pantry" };

/** One receipt, line by line as printed, with each line's plain name and category. */
export default async function ReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  if ((await requireStaff()).role !== "Owner") notFound();
  const { id } = await params;
  const r = await prisma.receipt.findUnique({ where: { id }, include: { lines: { orderBy: { position: "asc" } } } });
  if (!r) notFound();
  const info = new Map((await prisma.itemInfo.findMany({ where: { key: { in: r.lines.map((l) => l.itemKey) } } })).map((i) => [i.key, i]));
  const when = r.purchasedAt ? r.purchasedAt.toLocaleString("en-US", { timeZone: env.tz, dateStyle: "full", timeStyle: "short" }) : "Date not printed";
  return (
    <>
      <p>
        <a className="crumb" href="/admin/spending?tab=receipts">
          ← All receipts
        </a>
      </p>
      <section className="panel">
        <div className="panel-head">
          <h2>
            {r.storeName} · {when}
          </h2>
          <p>
            {r.location ?? ""}
            {r.via === "forwarded" ? " · forwarded email" : ""}
            {r.engine === "claude" ? " · read by AI" : r.engine === "rules" ? " · read line by line" : ""}
          </p>
        </div>
        {r.flags.length ? (
          <div className="notice warn">
            <h3>To check</h3>
            <ul>
              {r.flags.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <div className="ledger-wrap">
          <table className="ledger receipt">
            <thead>
              <tr>
                <th scope="col" className="printed-col">
                  As printed
                </th>
                <th scope="col">Item</th>
                <th scope="col" className="num">
                  Qty
                </th>
                <th scope="col" className="num">
                  Price
                </th>
                <th scope="col" className="num">
                  Saved
                </th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l) => {
                const i = info.get(l.itemKey);
                const qty = l.weight ? `${l.weight} ${l.unit ?? ""}${l.unitPriceCents != null ? ` @ ${fmtMoney(l.unitPriceCents)}/${l.unit}` : ""}` : l.qty ? `${l.qty}${l.unitPriceCents != null ? ` @ ${fmtMoney(l.unitPriceCents)}` : ""}${l.deal ? ` (${l.deal})` : ""}` : "";
                return (
                  <tr key={l.id} className={l.kind === "adjustment" ? "adj" : undefined}>
                    <td className="printed-col">
                      <code>{l.text}</code>
                      {l.taxFlag ? <small> {l.taxFlag}</small> : null}
                    </td>
                    <td>
                      <code className="printed-inline">
                        {l.text}
                        {l.taxFlag ? ` ${l.taxFlag}` : ""}
                      </code>
                      {l.kind === "adjustment" ? (
                        <span className="muted">Order discount</span>
                      ) : i?.name ? (
                        <>
                          {i.name}
                          {i.source === "ai" ? <span className="tag muted">guess</span> : null}
                          <small className="block">
                            {i.category} → {i.detail}
                          </small>
                          <ItemEdit keys={[l.itemKey]} name={i.name} category={i.category} detail={i.detail} categories={CATEGORIES} />
                        </>
                      ) : (
                        <>
                          <span className="muted">Not named yet</span> <ItemEdit keys={[l.itemKey]} name={l.text} category={null} detail={null} categories={CATEGORIES} label="Name it" />
                        </>
                      )}
                      {l.flags.length ? <small className="block flagged">{l.flags.join("; ")}</small> : null}
                    </td>
                    <td className="num">{qty || "–"}</td>
                    <td className="num">{fmtMoney(l.priceCents)}</td>
                    <td className="num">{l.savingsCents ? fmtMoney(l.savingsCents) : ""}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={2} className="printed-col" />
                <th scope="row">
                  Subtotal
                </th>
                <td className="num">{fmtMoney(r.subtotalCents)}</td>
                <td />
              </tr>
              <tr>
                <th scope="row" colSpan={2} className="printed-col" />
                <th scope="row">
                  Tax
                </th>
                <td className="num">{fmtMoney(r.taxCents)}</td>
                <td />
              </tr>
              <tr>
                <th scope="row" colSpan={2} className="printed-col" />
                <th scope="row">
                  Total
                </th>
                <td className="num">
                  <b>{fmtMoney(r.totalCents)}</b>
                </td>
                <td className="num">{r.savingsCents != null ? fmtMoney(r.savingsCents) : ""}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="status">“–” means the receipt doesn&apos;t print it.{r.purchasedAtText ? ` Printed date: ${r.purchasedAtText}.` : ""}</p>
        <details className="tableview">
          <summary>The email as received</summary>
          <pre className="rawmail">{r.rawText}</pre>
        </details>
        <div className="row">
          <DeleteReceipt id={r.id} />
        </div>
      </section>
    </>
  );
}
