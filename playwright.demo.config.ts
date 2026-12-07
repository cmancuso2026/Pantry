import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

const DEMO_DB = process.env.DEMO_E2E_DATABASE_URL ?? "postgresql://postgres@localhost:5432/pantry_demo_e2e";
const PORT = 3200;

/** Demo mode (SPEC §10): sandboxes, reset, tour. Requires `npm run build` first. */
export default defineConfig({
  testDir: "e2e-demo",
  fullyParallel: false,
  workers: 1,
  globalSetup: "./e2e-demo/global-setup.ts",
  use: { baseURL: `http://localhost:${PORT}`, trace: "off" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next start -p ${PORT}`,
    port: PORT,
    reuseExistingServer: false,
    env: {
      DEMO_MODE: "true",
      DATABASE_URL: DEMO_DB,
      PANTRY_FAKE_AI_FIXTURE: path.resolve("tests/fixtures/extraction-test-card.json"),
      MEDIA_DIR: path.resolve("test-results/demo-media"),
      EMAIL_SERVER: "",
      ANTHROPIC_API_KEY: "",
      CRON_SECRET: "demo-cron",
      APP_URL: `http://localhost:${PORT}`,
      SLACK_BOT_TOKEN: "",
      SLACK_OWNER_DM_ID: "UDEMOOWNER",
      SLACK_SIGNING_SECRET: "e2e-slack",
    },
  },
});
