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

- The Owner signs in at `/signin` with `OWNER_USERNAME` and `OWNER_PASSWORD` (server env only). Sessions last 30
  days on that device (also after closing the browser); signing out ends them.
- Editors sign in with an emailed link (works once, expires in 15 minutes); the Owner invites them at `/admin/users`.
  That form only appears when `EMAIL_SERVER` is set. Note that Railway blocks outgoing SMTP below the Pro plan.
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
npm test                         # Vitest: migration, shopping parity, shopping list, Slack, auth, extraction, submissions (DB pantry_test)
npm run build && npm run test:e2e   # Playwright key flows (uses DB pantry_e2e, port 3100)
npm run test:e2e:demo            # Demo mode: two visitors at once, reset, tour (DB pantry_demo_e2e, port 3200)
node tests/visual/compare.mjs    # pixel-diff every card vs the legacy page (app running on :3000)
```

Test databases default to `postgresql://postgres@localhost:5432/pantry_test` and `…/pantry_e2e`
and `…/pantry_demo_e2e` (override with `TEST_DATABASE_URL` / `E2E_DATABASE_URL` / `DEMO_E2E_DATABASE_URL`). The suites truncate them, so never point them at real data.

## Deploying to Railway

1. New project from this repo → add a **Postgres** database.
2. **Web service** (this repo; `railway.json` handles the build, runs migrations + the idempotent seed as the app
   starts, and the health check).
   Variables: `DATABASE_URL` (reference the Postgres one), `APP_URL` (the service's public URL),
   `APP_TIMEZONE=America/New_York`, `OWNER_USERNAME`, `OWNER_PASSWORD`, `OWNER_EMAIL` (optional),
   `EMAIL_SERVER` + `EMAIL_FROM` (optional, editors only), `ANTHROPIC_API_KEY`,
   `SLACK_BOT_TOKEN`, `SLACK_OWNER_DM_ID`, `SLACK_SIGNING_SECRET`, and either the `STORAGE_*` bucket settings or a Railway volume mounted
   at `MEDIA_DIR` (photos must survive redeploys).
3. Slack app: bot scopes `chat:write`, `channels:read`, `groups:read`, `im:history`; App Home Messages tab on, with
   users allowed to message the app; Event Subscriptions on, request URL `<APP_URL>/api/slack/events`, bot event
   `message.im`. Invite the bot to any channel it should post in. `SLACK_OWNER_DM_ID` is your Slack member ID (the
   bot DMs you, and only your DMs change the list). `SLACK_SIGNING_SECRET` is under Basic Information → App
   Credentials.

The shopping list is shared on the server for signed-in users. DM the bot "add milk and eggs", "remove eggs" or
"list". Quick-add items (the old household items) are remembered on the shopping page.

## Demo deployment

The public demo is a **separate Railway service with its own Postgres**, running the same code with
`DEMO_MODE=true`. It never connects to the production database, bucket, Slack, or email.

- **Every visitor is the Owner.** A banner explains that changes are sandboxed, offers a 4-step tour and
  a "Reset my demo" button.
- **Per-visitor sandbox.** The demo database's `public` schema is a read-only template. Each visitor gets a
  cookie and their own Postgres schema (`demo_<id>`), built on first request by replaying the migrations and
  copying the template. Sandboxes expire 24 hours after creation; the nightly cron drops all of them; at most
  `DEMO_MAX_SANDBOXES` (500) are kept, dropping the least recently used first.
- **Template content** (`npm run db:seed-demo`): the 16 recipes from `prisma/seed/recipes.json`, with three held
  back so they arrive as suggestions instead, plus 7 queued suggestions made only from those same recipes:
  typed text, a photo of a handwritten card (`prisma/seed/demo/`, rendered from the recipe text by
  `npm run demo:card`), a web import missing its oven temperature, two one-field edits, a duplicate and an
  incomplete one. Submitters have obviously fake names.
- **Turned off:** Slack (a preview is shown), email, managing editors. Live AI reading
  is limited to 3 per visitor and `DEMO_DAILY_AI_BUDGET_USD` per day; past that, the draft is left empty for
  the visitor to fill in.

Setup:

1. Add a second **Postgres** and a **web service** from this repo. Variables: `DEMO_MODE=true` (needed at build
   time too), `DATABASE_URL` (the demo Postgres), `APP_URL`, `ANTHROPIC_API_KEY` (a separate, low-limit key),
   `DEMO_DAILY_AI_BUDGET_USD`, `CRON_SECRET`, and a volume at `MEDIA_DIR` or a separate bucket. Leave
   `SLACK_*`, `EMAIL_SERVER` and `OWNER_EMAIL` unset.
2. In the demo service's settings, **override the pre-deploy command** from `railway.json` with
   `npm run db:deploy && npm run db:seed-demo` (the demo seed refuses to run unless `DEMO_MODE=true`;
   it wipes and rebuilds the template).
3. **Demo cron service:** start command `npm run cron:demo-reset`, schedule `0 8 * * *` (nightly, UTC),
   variables `APP_URL` and `CRON_SECRET` matching the demo web service.
4. Postgres connections: each active visitor uses up to `DEMO_CONNECTIONS_PER_SANDBOX` (2), for at most
   `DEMO_MAX_SANDBOX_CLIENTS` (25) visitors at once, so keep the database's `max_connections` above ~60.
