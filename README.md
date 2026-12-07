# Pantry

Recipes + shopping. Replaces the Recipe Flipbook artifact. See `SPEC.md` (what to build) and `CLAUDE.md` (rules).

## Local development

Needs Node 20+ and Postgres.

```bash
cp .env.example .env          # then fill in values
npm install
npx prisma migrate deploy
npm run db:seed               # imports prisma/seed/recipes.json (idempotent)
npm run dev
```

## Accounts and adding recipes

- Sign in at `/signin` with an emailed link (works once, expires in 15 minutes). The address in `OWNER_EMAIL`
  becomes the Owner; the Owner invites Editors at `/admin/users`. Without `EMAIL_SERVER`, links are printed to the server log.
- `/admin/add`: photos (resized in the browser to ≤2000px), pasted text, or a link. The server strips photo metadata,
  stores the originals (never deleted), and Claude transcribes the recipe in the background.
- `/admin/review/[id]`: originals beside an editable card. AI guesses, hard-to-read text and "not in source" fields
  are highlighted. Publish goes through `saveRecipe()`, so every change has a revision (`/admin/recipes/[id]/history`,
  Owner can restore). Originals are served only through `/media/[id]`, public once the recipe is published.
- Tests and e2e use `PANTRY_FAKE_AI_FIXTURE` (a fixed, clearly fake extraction) instead of calling Claude.

## Recipe data

- `legacy/recipe-flipbook.html` — the original page, byte-for-byte. Only source for the migration.
- `npm run migrate:legacy` — evaluates the page's constants in a `vm` sandbox and writes `prisma/seed/recipes.json`.
  It refuses to overwrite a reviewed `recipes.json` that differs (use `--force` deliberately).
- `prisma/seed/recipes.json` — the reviewed source of truth that seeds the database.
- All recipe writes go through `saveRecipe()` in `src/server/recipes.ts`, which always writes a `RecipeRevision`.

## Tests

```bash
npm test                         # Vitest: migration, shopping parity, reminder, auth, extraction, submissions (DB pantry_test)
npm run build && npm run test:e2e   # Playwright key flows (uses DB pantry_e2e, port 3100)
node tests/visual/compare.mjs    # pixel-diff every card vs the legacy page (app running on :3000)
```

Test databases default to `postgresql://postgres@localhost:5432/pantry_test` and `…/pantry_e2e`
(override with `TEST_DATABASE_URL` / `E2E_DATABASE_URL`). The suites truncate them, so never point them at real data.

## Deploying to Railway

1. New project from this repo → add a **Postgres** database.
2. **Web service** (this repo; `railway.json` handles build, migrations + seed before each deploy, and the health check).
   Variables: `DATABASE_URL` (reference the Postgres one), `APP_URL` (the service's public URL),
   `APP_TIMEZONE=America/New_York`, `OWNER_EMAIL`, `EMAIL_SERVER`, `EMAIL_FROM`, `ANTHROPIC_API_KEY`, `CRON_SECRET`,
   `SLACK_BOT_TOKEN`, `SLACK_OWNER_DM_ID`, and either the `STORAGE_*` bucket settings or a Railway volume mounted
   at `MEDIA_DIR` (photos must survive redeploys).
3. **Cron service**: add a second service from the same repo. Start command `npm run cron:reminder`,
   cron schedule `*/15 * * * *`, variables `APP_URL` and `CRON_SECRET` (same values as the web service).
4. Slack app: bot scopes `chat:write`, `channels:read`, `groups:read`; invite the bot to any channel it should post in.
   `SLACK_OWNER_DM_ID` is your Slack user ID (the bot DMs you).
5. **Cutover:** once the cron service is live, turn off the old Claude scheduled task that sends the reminder today,
   or you'll get two reminders.
