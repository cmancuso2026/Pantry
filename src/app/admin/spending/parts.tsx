import { fmtMoney } from "@/server/receipts/types";
import { monthLabel } from "@/lib/zoned";

/** Monthly totals as bars (one series, one hue). Hover or focus a bar for its amount; the table below has every value. */
export function MonthBars({ months, values, label }: { months: string[]; values: number[]; label: string }) {
  const max = Math.max(1, ...values);
  return (
    <figure className="mbars" aria-label={label}>
      <div className="mbars-plot" role="list">
        {months.map((m, i) => {
          const v = values[i] ?? 0;
          return (
            <div key={m} className="mbar" role="listitem" tabIndex={0} aria-label={`${monthLabel(m)}: ${fmtMoney(v)}`}>
              <span className="mbar-tip">
                {monthLabel(m)} · <b>{fmtMoney(v)}</b>
              </span>
              <span className="mbar-fill" style={{ height: v ? `max(3px, ${(v / max) * 100}%)` : 0 }} />
            </div>
          );
        })}
      </div>
      <div className="mbars-axis" aria-hidden="true">
        {months.map((m, i) => (
          <span key={m}>{months.length <= 12 || i % 3 === 0 ? monthLabel(m) : ""}</span>
        ))}
      </div>
    </figure>
  );
}

/** Series × months as a table (the chart's table view). */
export function SeriesTable({ months, rows, first, hrefFor }: { months: string[]; rows: { label: string; byMonth: number[]; total: number }[]; first: string; hrefFor?: (label: string) => string | null }) {
  if (!rows.length) return <p className="empty">Nothing in this range.</p>;
  return (
    <div className="ledger-wrap">
      <table className="ledger">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            {months.map((m) => (
              <th key={m} scope="col" className="num">
                {monthLabel(m)}
              </th>
            ))}
            <th scope="col" className="num">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const href = hrefFor?.(r.label);
            return (
              <tr key={r.label}>
                <th scope="row">{href ? <a href={href}>{r.label}</a> : r.label}</th>
                {r.byMonth.map((v, i) => (
                  <td key={months[i]} className="num">
                    {v ? fmtMoney(v) : "–"}
                  </td>
                ))}
                <td className="num">
                  <b>{fmtMoney(r.total)}</b>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Share of the range's spend, one row per category (or detail). */
export function ShareList({ rows, hrefFor }: { rows: { label: string; total: number }[]; hrefFor?: (label: string) => string | null }) {
  const sum = rows.reduce((a, r) => a + r.total, 0) || 1;
  const max = Math.max(1, ...rows.map((r) => r.total));
  return (
    <ul className="share">
      {rows.map((r) => {
        const href = hrefFor?.(r.label);
        return (
          <li key={r.label}>
            <span className="share-label">{href ? <a href={href}>{r.label}</a> : r.label}</span>
            <span className="share-bar" aria-hidden="true">
              <span style={{ width: `${(r.total / max) * 100}%` }} />
            </span>
            <span className="share-val">
              {fmtMoney(r.total)} <small>{Math.round((r.total / sum) * 100)}%</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stat">
      <span className="stat-l">{label}</span>
      <span className="stat-v">{value}</span>
      {note ? <span className="stat-n">{note}</span> : null}
    </div>
  );
}
