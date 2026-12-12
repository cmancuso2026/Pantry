/** Runs once when the server starts (Next.js instrumentation hook). */
export async function register() {
  // The Node-only imports must sit inside this check so the edge build leaves them out.
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startCalorieFill } = await import("./server/calories-runner");
    startCalorieFill();
    const { startReceiptChecks } = await import("./server/receipts-runner");
    startReceiptChecks();
  }
}
