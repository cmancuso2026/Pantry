/**
 * Railway cron service entry point (schedule: nightly, e.g. 0 8 * * * UTC).
 * Demo service only: asks the demo web service to drop every visitor sandbox.
 * Needs APP_URL (the web service's URL) and CRON_SECRET.
 */
const base = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
const url = `${/^https?:\/\//i.test(base) ? base : `https://${base}`}/api/cron/demo-reset`;
if (!process.env.APP_URL || !process.env.CRON_SECRET) {
  console.error("APP_URL and CRON_SECRET are required");
  process.exit(1);
}
const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${process.env.CRON_SECRET}` } });
const body = await res.text();
console.log(JSON.stringify({ evt: "cron.demo_reset", status: res.status, body: body.slice(0, 500) }));
process.exit(res.ok ? 0 : 1);
