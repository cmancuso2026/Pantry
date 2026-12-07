import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const E2E_DB = process.env.E2E_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_e2e";
const PORT = 3100;

/** Key flows. Requires `npm run build` first; runs against its own database. */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  globalSetup: "./e2e/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: E2E_DB,
      OWNER_EMAIL: "owner-e2e@example.invalid",
      OWNER_USERNAME: "owner-e2e",
      OWNER_PASSWORD: "e2e password 123",
      PANTRY_FAKE_AI_FIXTURE: path.resolve("tests/fixtures/extraction-test-card.json"),
      MEDIA_DIR: path.resolve("test-results/e2e-media"),
      EMAIL_SERVER: "",
      ANTHROPIC_API_KEY: "",
      CRON_SECRET: "e2e-cron",
      APP_URL: `http://localhost:${PORT}`,
      SLACK_BOT_TOKEN: "",
      SLACK_OWNER_DM_ID: "UE2EOWNER",
      SLACK_SIGNING_SECRET: "e2e-slack",
    },
  },
});
