/**
 * Reads new receipt emails in the background: shortly after the server starts,
 * then every 15 minutes. Does nothing until Gmail is connected, and never runs in
 * demo mode or without Google credentials.
 */
import { PrismaClient } from "@prisma/client";
import { checkNow, receiptsGoogleConfig } from "./receipts/service";

export function startReceiptChecks() {
  if (process.env.DEMO_MODE === "true" || !receiptsGoogleConfig()) return;
  const db = new PrismaClient();
  const run = async () => {
    try {
      const s = await checkNow(db);
      if (s && (s.looked || s.named)) console.log(JSON.stringify({ evt: "receipts.checked", ...s }));
    } catch (e) {
      console.error(JSON.stringify({ evt: "receipts.check_failed", error: (e as Error).message }));
    }
  };
  setTimeout(run, 30_000).unref();
  setInterval(run, 15 * 60_000).unref();
}
