/**
 * App wiring for receipts: AI helpers and Google config from the environment, and
 * one check at a time (the background timer and the "Check now" button share it).
 * Demo mode never reaches Gmail.
 */
import Anthropic from "@anthropic-ai/sdk";
import type { PrismaClient } from "@prisma/client";
import { createClaudeNamer, createClaudeTranscriber } from "./ai";
import { googleConfig } from "./gmail";
import { checkGmail, type ReceiptDeps, type SyncSummary } from "./import";

const appUrl = () => {
  const raw = (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
};

export const receiptsGoogleConfig = () => (process.env.DEMO_MODE === "true" ? null : googleConfig(appUrl()));

export function receiptDeps(): ReceiptDeps {
  const tz = process.env.APP_TIMEZONE || "America/New_York";
  const aiOn = !!process.env.ANTHROPIC_API_KEY && !process.env.PANTRY_FAKE_AI_FIXTURE && process.env.DEMO_MODE !== "true";
  if (!aiOn) return { tz, transcribe: null, namer: null };
  const client = new Anthropic({ timeout: 3 * 60_000 });
  const model = process.env.ANTHROPIC_MODEL || "claude-opus-5-5";
  return { tz, transcribe: createClaudeTranscriber(client, model), namer: createClaudeNamer(client, model) };
}

const g = globalThis as unknown as { __pantryGmailCheck?: Promise<SyncSummary | null> | null };

/** Runs a Gmail check, or joins the one already running. */
export function checkNow(db: PrismaClient): Promise<SyncSummary | null> {
  const cfg = receiptsGoogleConfig();
  if (!cfg) return Promise.resolve(null);
  if (g.__pantryGmailCheck) return g.__pantryGmailCheck;
  const run = checkGmail(db, cfg, receiptDeps()).finally(() => {
    g.__pantryGmailCheck = null;
  });
  g.__pantryGmailCheck = run;
  return run;
}
