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
   `SLACK_BOT_TOKEN`, `SLACK_OWNER_DM_ID`, `SLACK_SIGNING_SECRET`, `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`
   (receipts, see below), and either the `STORAGE_*` bucket settings or a Railway volume mounted
   at `MEDIA_DIR` (photos must survive redeploys).
3. Slack app: bot scopes `chat:write`, `channels:read`, `groups:read`, `im:history`; App Home Messages tab on, with
   users allowed to message the app; Event Subscriptions on, request URL `<APP_URL>/api/slack/events`, bot event
   `message.im`. Invite the bot to any channel it should post in. `SLACK_OWNER_DM_ID` is your Slack member ID (the
   bot DMs you, and only your DMs change the list). `SLACK_SIGNING_SECRET` is under Basic Information → App
   Credentials.

The shopping list is shared on the server for signed-in users. DM the bot "add milk and eggs", "remove eggs" or
"list". Quick-add items (the old household items) are remembered on the shopping page.

## Receipts from Gmail (Phase 5)

Pantry reads Publix and Wild Fork receipt emails from your Gmail on its own, every 15 minutes: both receipts sent
straight to Gmail and receipts forwarded from another address (e.g. a work inbox). Access is read-only; Pantry never
sends, changes or deletes mail. Admin → **Spending** shows spend by category (e.g. Meat → Chicken), store and item,
the last time each item was ordered, items likely due, and meals from your own recipes that fit what you buy.

One-time Google setup (about 10 minutes, at console.cloud.google.com, signed in as the Gmail account to read):

1. Create a project (e.g. "Pantry").
2. **APIs & Services → Library**: enable the **Gmail API**.
3. **Google Auth Platform** (OAuth consent screen): app name "Pantry", External, your email as support/contact.
   - **Branding**: homepage `<APP_URL>`, privacy policy `<APP_URL>/privacy`, and your Railway domain (e.g.
     `pantry-production.up.railway.app`) under Authorized domains. No logo (a logo needs Google's review).
   - **Data access**: add the scope `https://www.googleapis.com/auth/gmail.readonly`.
   - **Audience**: click **Publish app** (status "In production"). Leave it unverified; that's fine for your own
     account. While it says "Testing", Google ends the sign-in after 7 days and Pantry would stop reading mail.
4. **Clients → Create client → Web application**. Authorized redirect URI: `<APP_URL>/api/gmail/callback`
   (e.g. `https://pantry-production.up.railway.app/api/gmail/callback`). Copy the client ID and secret.
5. Railway variables on the web service: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`. Redeploy.
6. In Pantry: Admin → Spending → Receipts → **Connect Gmail**. Google warns "Google hasn't verified this app":
   choose Advanced → Go to Pantry, and allow reading email. The first check reads all past receipts.

Notes:
- Publix receipts are read line by line by rules (no AI) and checked against the printed subtotal and total. Wild
  Fork receipts, and any Publix email that doesn't add up, are transcribed by Claude, so they need
  `ANTHROPIC_API_KEY`. Claude also gives each printed item ("Quak Inst Grts Chse Lvr") a plain name and category,
  marked "guess"; fix one under Spending → Items and it's remembered.
- The refresh token is stored encrypted with a key derived from `GOOGLE_CLIENT_SECRET`. Disconnecting (Receipts tab)
  revokes it; saved receipts stay. If Google ever ends the sign-in, the Receipts tab says so: connect again.
- The demo never reads email; it shows made-up receipts.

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
