/** Server-only configuration. Secrets are read here and never sent to the client. */
export const env = {
  get demo() {
    return process.env.DEMO_MODE === "true";
  },
  get appUrl() {
    return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  get tz() {
    return process.env.APP_TIMEZONE || "America/New_York";
  },
  get slackToken() {
    return process.env.SLACK_BOT_TOKEN || "";
  },
  get slackOwnerDm() {
    return process.env.SLACK_OWNER_DM_ID || "";
  },
};
