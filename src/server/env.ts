/** Server-only configuration. Secrets are read here and never sent to the client. */
export const env = {
  get demo() {
    return process.env.DEMO_MODE === "true";
  },
  get appUrl() {
    const raw = (process.env.APP_URL || "http://localhost:3000").trim().replace(/\/+$/, "");
    // Accept "example.up.railway.app" as well as "https://example.up.railway.app".
    return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  },
  get tz() {
    return process.env.APP_TIMEZONE || "America/New_York";
  },
  get slackToken() {
    return process.env.SLACK_BOT_TOKEN || "";
  },
  get slackSigningSecret() {
    return process.env.SLACK_SIGNING_SECRET || "";
  },
  get slackOwnerDm() {
    return process.env.SLACK_OWNER_DM_ID || "";
  },
};
