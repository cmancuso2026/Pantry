# Pantry — Build Spec

**App name:** Pantry (recipes + shopping) · **Owner:** Cole · **Target:** Railway · **Builder:** Claude Code
**Status:** Draft v1 (Dec 7, 2026)

---

## 0. How to use this spec

1. Create an empty repo and put this file in it as `SPEC.md`, plus the companion `CLAUDE.md`.
2. Download the current flipbook page and save it as `legacy/recipe-flipbook.html`. **This file is the only source of recipe data for the migration** (see §5).
3. Tell Claude Code: *"Read SPEC.md and CLAUDE.md. Start with Phase 1. Stop at the end of each phase so I can review."*

Each phase ends with acceptance criteria. Claude Code should not start the next phase until the current one passes them.

---

## 1. Goal

Turn the single-file Recipe Flipbook (currently a Claude artifact, 16 recipes) into **Pantry**, a hosted web app on Railway that:

1. Carries every current recipe over **exactly** — no retyped or "cleaned up" versions.
2. Lets approved people add recipes by **uploading photos** (handwritten cards, screenshots, cookbook pages), **pasting text**, or **pasting a URL**, and turns them into the same structured format the flipbook uses today.
3. Lets anyone **suggest** a recipe (or an edit) that Cole approves, edits, or declines.
4. Supports **multiple display modes** that Cole can configure.
5. Keeps today's shopping list and grows into **automated shopping** (meal plan → combined list → Instacart cart).
6. Ships a **public demo** with the same recipes and features where visitors can play the approver role (approve/decline seeded suggestions) without touching real data.

### Non-goals (for now)
- Native mobile app (mobile-first responsive web + "Add to Home Screen" is enough).
- Nutrition data, ratings/comments, social features.
- Dark mode. **Light mode only, everywhere** (owner preference).

---

## 2. Decisions to confirm (defaults chosen so the build can start)

| # | Decision | Default |
|---|---|---|
| D1 | Who are "people" who can upload? | Invited **Editors** (e.g., household) can add recipes directly; everyone else can only **Suggest**. |
| D2 | Is the main site public? | Read-only public browsing **on**; can be switched to invite-only in Settings. |
| D3 | Auth | Email magic link (Auth.js / Lucia) for Owner + Editors. Suggesters don't need an account (name + optional email, with rate limiting + captcha-free honeypot). |
| D4 | Stack | Next.js (App Router, TypeScript) + Postgres + Prisma, all on Railway. Images in S3-compatible storage (Cloudflare R2 or a Railway volume behind a `/media` route). |
| D5 | AI extraction | Anthropic API (Claude, vision) for photo/text/URL → structured recipe. |
| D6 | Shopping integration | No grocer integration (Instacart dropped 2026-12-07). Slack send stays; Phase 4 adds Slack add-by-message. |
| D7 | Domain | Railway subdomain first; custom domain later. |
| D8 | Demo hosting | Same codebase, separate Railway service + separate database, `DEMO_MODE=true`. |

---

## 3. Users & roles

| Role | Can |
|---|---|
| **Owner** (Cole) | Everything: create/edit/delete recipes, approve/decline suggestions, manage Editors, configure displays, categories, shopping settings, integrations. |
| **Editor** | Add recipes via upload/paste/URL (published immediately *or* saved as draft, per Owner setting), edit recipes they created, propose edits to others' (goes to review). |
| **Suggester** (no login) | Submit a new recipe or a suggested edit. Sees a "thanks, it's in review" confirmation. Optional email to be told the outcome. |
| **Viewer** | Browse, search, cook mode, build a personal shopping list (stored locally). |

---

## 4. Data model

Mirror the existing flipbook structure so nothing is lost in translation. Prisma-style sketch:

```
Recipe
  id            String  @id            // keep legacy slugs: "burgers", "trout", "marry-me", ...
  title         String
  description   String
  icon          String                 // burger | fish | bowl | pot | pasta | steak | wing (+ new)
  categoryId    String                 // chicken | pasta | seafood | redmeat (Owner can add more)
  serves        String?                // string on purpose: "3–4", "8–10", null
  time          String?                // "30 min", "About 4½ hr", null
  extra         String?                // "425°F oven", "Dutch oven · 300°F"
  notes         String[]               // ordered
  sourceLabel   String                 // "Cole's recipe", "Khin's Kitchen, scaled 3.2×", ...
  sourceUrl     String?
  status        Draft | Published | Archived
  createdById, createdAt, updatedAt
  groups        IngredientGroup[]
  steps         Step[]
  media         Media[]                // original upload photos + optional hero image
  revisions     RecipeRevision[]

IngredientGroup  { id, recipeId, name, position }

Ingredient
  id, groupId, position
  displayText   String                 // exactly what the card shows: "2 lbs ground beef (80/20 blend)"
  shopping      ShoppingLine[]         // 0..n; empty = not bought (e.g. water, garden rosemary)

ShoppingLine
  id, ingredientId
  storeCategory String                 // produce | meat | dairy | bakery | grains | canned | broth | sauces | oils | baking | spices | alcohol | household
  item          String                 // "Ground beef (80/20)"
  qty           Decimal?               // null = to taste / unmeasured
  unit          String?                // "lb", "tsp", "can", "clove", "3 cup cooked"...

Step
  id, recipeId, position
  subtitle      String?                // "Sear", "Deglaze"
  text          String
  timer         String?                // "4 min per side", "Until 115°F inside"

RecipeRevision                          // full JSON snapshot on every save; enables diff + rollback
  id, recipeId, snapshot Json, authorId, reason String?, createdAt

Media           { id, recipeId?, submissionId?, kind: source|hero, url, width, height, createdAt }

Submission                               // suggestions + editor drafts awaiting review
  id
  type          NewRecipe | EditRecipe
  targetRecipeId String?                 // for EditRecipe
  submitterName, submitterEmail?, submitterUserId?
  rawInputs     Json                     // original text / URL / media ids, kept forever
  proposed      Json                     // structured recipe (same shape as Recipe snapshot)
  extraction    Json                     // per-field provenance + confidence (see §6)
  status        Pending | Approved | Declined | ChangesRequested
  reviewerNote  String?
  decidedById?, decidedAt?

Category        { id, label, icon, position }
DisplayView     { id, name, slug, layout, filter Json, sort, options Json, isDefault, position }   // §8
~~HouseholdItem~~ (merged into ShopItem in Phase 4; groups Baby|Pet|Paper Goods|Cleaning|Other become sections)
~~Reminder~~      (removed 2026-12-07 at Cole's request)
ShopItem        { id, name, key (lowercase, unique), section }   // Phase 4: quick-add catalog (replaces HouseholdItem)
ShoppingList    { id "household", recipes [{ id, factor }], items [{ name, section }], checked [key] }   // Phase 4: the shared list
```

Notes:
- `serves`, `time`, `extra`, `unit` stay **strings** because the legacy data uses ranges and prose ("3–4", "3 cup cooked"). Don't coerce.
- A single ingredient line can map to **two** shopping items (e.g., "1 cup chicken broth mixed with chicken bouillon"; "2 cans Rotel (one hot, one not hot)"). Keep the 1→many relation.

---

## 5. Migration of existing recipes (Phase 1, must be exact)

**Rule: never retype recipe content. Parse it from the legacy file.**

The legacy page `legacy/recipe-flipbook.html` defines these JS constants inside its `<script>`:
- `RECIPES` — array of 16 recipes. Each: `id, icon, title, desc, serves, time, extra?, groups, steps, notes, source`.
  - `groups`: `[groupName, [ingredient, ...]]`
  - ingredient: `[displayText, storeCategory, shoppingItem, amount]`, **or** `[displayText, [[cat, item, amount], ...]]` for multi-item lines, **or** `[displayText, "skip"]` for not-bought items.
  - `amount`: `"<number> <unit>"` (e.g. `"0.5 tsp"`, `"2 can"`, `"3"`), or `""` for unmeasured.
  - step: plain string, **or** `[stepBody, timer]`, where `stepBody` is a string or `{ sub, text }`.
- `RCATS` — category list in display order: chicken, pasta ("Pasta & Stews"), seafood, redmeat ("Red Meat").
- `CAT_OF` — recipe id → category.
- `CATS` — store categories in store-walk order.
- `ICONS` — inline SVG paths per icon key (carry these over as-is).
- Household defaults (`REM_DEFAULT`): Toilet paper, Paper towels; groups Baby, Pet, Paper Goods, Cleaning, Other.

**Migration script** (`scripts/migrate-legacy.ts`):
1. Extract the `<script>` block, evaluate **only** the constant declarations in a Node `vm` sandbox (no DOM, no network) to get the objects. Do not regex-parse recipe content by hand.
2. Map to the §4 schema 1:1. Parse `amount` into `qty` + `unit` (`"0.5 tsp"` → 0.5, `"tsp"`; `"3 cup cooked"` → 3, `"cup cooked"`; `""` → null, null).
3. Write `prisma/seed/recipes.json` (committed to the repo — this becomes the reviewed source of truth) and seed the DB from it.
4. Create an initial `RecipeRevision` for each recipe with reason `"Imported from legacy flipbook"`.

**Migration acceptance tests** (`tests/migration.test.ts`):
- Exactly 16 recipes; the id set matches the legacy file.
- For every recipe: same title, description, group names in order, ingredient display text in order, step count, step text, timers, subtitles, notes, source.
- Round-trip: rebuilding the legacy-shaped object from the DB deep-equals the original (after normalizing `amount` formatting).
- Spot checks that must pass (these formulations are fixed):
  - Homemade Beef Burgers: 2 lbs 80/20 ground beef, 1 egg, ¼ cup plain breadcrumbs, 1 tbsp Worcestershire, serves 5.
  - Arroz con Pollo: ghee (not olive oil); "1 cup chicken broth mixed with chicken bouillon"; 425°F oven method.
  - Marry Me Chicken Pasta: 6 thighs, serves 8.
  - Classic Red Wine Pot Roast: 2 tbsp ketchup (no tomato paste), 1 lb cremini mushrooms, 2 rosemary sprigs, 300°F, 3.5 lb chuck, serves 6.
- Shopping-list parity: selecting {Burgers, Korean Beef, Pot Roast} produces the same combined list (items, categories, amounts) as the legacy `buildList()` logic. Port that function and its unit-combining helpers (`fmtAmounts`, `fmtNum`, `fmtUnit`) and test against fixtures generated from the legacy file.

---

## 6. Adding recipes: upload / paste / URL → structured recipe

### Input options (one submission can mix them)
- **Photos** (1–10): handwritten cards, screenshots, cookbook pages. JPEG/PNG/HEIC, client-side resized to ≤2000px, max 10 MB each.
- **Text**: free-form paste or typed recipe.
- **URL**: server fetches the page; prefer `schema.org/Recipe` JSON-LD if present, else readable-text extraction.

### Extraction pipeline
1. Store raw inputs (original photos + text + fetched HTML snapshot) on the `Submission`. Never discard originals.
2. Call Claude (vision for photos) with a strict JSON schema matching §4 (groups, ingredients with displayText + shopping lines, steps with optional subtitle/timer, notes, serves, time, extra, suggested category + icon).
3. **Faithfulness rules in the system prompt** (non-negotiable):
   - Transcribe; don't improve. Keep the author's quantities, ingredients, and order.
   - If an amount, temperature, or time is not in the source, leave it **null** and add it to `missingFields`. Do not fill gaps from general cooking knowledge.
   - Every field gets provenance: `verbatim` (copied), `normalized` (reformatted only, e.g. "1/4c" → "¼ cup"), or `inferred` (anything else, e.g. store category, shopping item name, icon).
   - Return `confidence` per field for handwritten/blurry sources and list unreadable spans.
   - Ingredient groups should be labeled (Protein, Carbs, Sauce, Aromatics, etc.); if the source has no groups, propose them and mark the grouping `inferred`.
4. Validate with Zod; on failure retry once with the validation errors; else surface a manual-entry form prefilled with what parsed.

### Review screen (Owner and Editors)
- Side-by-side: original photo(s)/text on the left, editable structured card on the right, rendered in the real card style.
- Fields marked `inferred` or low-confidence get a visible highlight; `missingFields` show as "Not in source — fill in or leave blank".
- Live preview of how it will look in each display mode, and of its shopping-list lines.
- Actions: **Publish**, **Save draft**, **Discard**. Owner can toggle whether Editors publish directly or go to review.

---

## 7. Suggestions & approval

### Submitting (public)
- "Suggest a recipe" button on every page; "Suggest an edit" on every recipe card.
- Same inputs as §6. The suggester sees the extracted card and can fix it before sending.
- Name required, email optional ("tell me if it's added"). Honeypot field + per-IP rate limit (e.g., 5/day).

### Review queue (Owner)
- `/admin/review`: list of pending submissions with thumbnail, title, submitter, age, type (New / Edit).
- New recipe: full review screen from §6.
- Edit to an existing recipe: **field-level diff** against the current version (added/removed/changed ingredients and steps highlighted).
- Actions:
  - **Approve** → publishes (new) or applies (edit); creates a `RecipeRevision` with the submitter credited in `sourceLabel` or notes.
  - **Approve with changes** → Owner edits first, then approves.
  - **Decline** → optional note; status saved, never deleted.
  - **Request changes** → note sent to the submitter's email if given.
- Notifications: new submission → Slack message to Cole (link to the review item). Optional email to submitter on decision.
- Badge count of pending items in the admin nav.

---

## 8. Display modes (configurable)

Ship these layouts; each recipe renders in any of them from the same data:

| Layout | What it is |
|---|---|
| **Flip card** (default) | Recipe index (search + recipes grouped by category, each row showing serves and time) at `/`; tapping a recipe opens its own page at `/r/[id]` with a back link. Tap-to-check ingredients and steps, "Mark all" per group. (Prev/next, dots, swipe and arrow keys were removed 2026-12-11 at Cole's request.) |
| **Cook mode** | One step at a time, large type, timers as tappable countdowns, Screen Wake Lock on, ingredients for the current step in a drawer. |
| **Gallery** | Grid of cards with hero image (or icon), title, category, time; filters on top. |
| **Compact list** | Dense table: title, category, serves, time, # ingredients; sortable. |
| **Print card** | 4×6 or letter-size printable layout. |

**Saved views** (`DisplayView`), managed by Owner at `/admin/views`:
- name + slug (`/v/weeknight`), layout, filters (category, tags, max time, source, contains ingredient), sort, and options (show notes? show source? show shopping button?).
- Optional per-view accent color **from a light palette only**.
- One view marked default for the home page. Views appear as tabs or a dropdown.
- Add **tags** to recipes (many-to-many, Owner-managed) so views like "Weeknight" or "Francesca's" are possible.

### Design system (carry over)
- CSS variables: `--cream #F6EEE3`, `--paper #FFFBF6`, `--ink #2C1810`, `--ink-soft #6B5446`, `--accent #B5603F`, `--accent-deep #8E4528`, `--tint #F7E6DA`, `--line #E8D6C6`, `--done #A8968A`.
- Fonts: Fraunces (display), Source Sans 3 (body).
- Card anatomy (revised 2026-12-11 with Cole for readability): icon tile (hidden on phones), title, description, one plain meta line (serves · time · extra; no category or step-count pills), action row (Cook mode first, Add to shopping list, Keep screen on, Print, Edit/Suggest an edit), ingredient groups and numbered steps with check circles, optional step subtitle and timer chip, notes box with italic source line. On phones a sticky Ingredients / Steps switch shows one at a time.
- App shell (2026-12-11): header is the Pantry name, the Recipes / Shopping list tabs and a Menu (Add a recipe, Admin, Sign out); on phones the tabs are a bottom tab bar. "Keep screen on" lives on the recipe page. Accent color is for things you tap and checked states; headings and labels are sentence case in ink, not tracked capitals. No instruction hints ("tap to check off").
- `color-scheme: light` everywhere; do not add a dark theme or respect `prefers-color-scheme: dark`.
- Mobile-first; safe-area insets; works well one-handed in a kitchen.

---

## 9. Shopping

### Phase 1 parity (port what exists)
- Pick recipes → combined list grouped by store category in store-walk order, amounts combined across recipes (volume units merged tsp/tbsp/cup), "from" recipe names under each item, tap to cross off, "Mark all" per category, Copy list, Clear all.
- Send to Slack (DM or chosen channel) via a Slack bot token (server-side), replacing the artifact's connector call.
- Household items (groups Baby, Pet, Paper Goods, Cleaning, Other) became quick-add items in Phase 4.
- ~~**Household reminder**~~ (removed 2026-12-07 at Cole's request): no scheduled reminder, cron service or `/api/cron/reminder` endpoint. Household items live on as quick-add items (Phase 4).
- Lists persist server-side for signed-in users (shared between Cole and Editors in the same household) and in localStorage for anonymous viewers.

### Phase 4: shopping list (rewritten 2026-12-07 with Cole)
1. **Servings scaling**: set servings per recipe on the list. When the recipe's `serves` is a single number the control is a servings count (factor = target ÷ serves); otherwise (a range like "3–4", or not stated) it's a multiplier (½×, 1×, 1½×, 2×, 3×). Amounts are `qty × factor`, shown with the existing fraction formatting; unmeasured lines stay unmeasured. At 1× the list is identical to the legacy list (parity test).
2. **Quick-add items** (merges the old "household items"): a remembered catalog of things Cole buys that aren't from a recipe (salt, pepper, chicken bouillon, toilet paper…), each with a section (a store category, or a household group). Tap to put one on the list; type to add anything new, which is remembered. Section guess: the catalog's own entry → the same item name in a recipe's shopping lines → the household keyword rules → "Other"; Cole can change it.
3. **One shared list**: recipes (with servings) + added items, combined and grouped by store section as today, with check-off, Mark all, Copy, Send to Slack and Clear. Stored on the server as one household list for signed-in users (Owner and Editors), so every device and the Slack bot see the same list. Anonymous visitors keep a list in their browser only.
4. **Add by Slack message**: Cole DMs the Pantry bot ("add chicken, rice and beans to the shopping list", "add milk and eggs", "remove eggs", "what's on the list?"). Only messages from `SLACK_OWNER_DM_ID` are acted on; requests are verified with `SLACK_SIGNING_SECRET`. A plain rules parser (no AI) splits the message into items on commas, "and" and new lines, so every item is word for word from the message. "remove"/"got" takes Cole's own items off the list and crosses off recipe items. The bot replies with what changed. Demo mode never calls Slack.

### Phase 5: receipts and insights
5. **Receipts from Gmail**: Publix and Wild Fork receipt emails in Cole's Gmail are read automatically and transcribed line by line (item text, quantity, price, date, store, totals exactly as printed; missing values stay null and are flagged). Each line gets a plain item name and a category with a detail level (e.g. Meat → Chicken), inferred and correctable; corrections are remembered.
   - **Gmail access (decided 2026-12-12, Cole): Google sign-in**, read-only scope (`gmail.readonly`). Cole connects once under Admin → Spending → Receipts; the refresh token is stored encrypted (key derived from `GOOGLE_CLIENT_SECRET`). The server checks every 15 minutes, plus a "Check now" button. Each Gmail message is read once (`ReceiptEmail`).
   - **Direct and forwarded** (Cole, 2026-12-12): receipts reach Gmail either straight from the store or forwarded from his work address (Outlook "Fw:"). Forwards are unwrapped to the original sender, subject and body. The purchase date comes from the receipt itself, never the forward. The same receipt arriving both ways is saved once (fingerprint: store, printed store/register or order number, printed date, total).
   - **Publix** is read by rules (no AI) from the email layout and must add up to the printed subtotal and total; otherwise Claude transcribes it, and if neither adds up the rules copy is kept with a flag. **Wild Fork** (layout not yet seen) is transcribed by Claude. Card and payment lines (masked card numbers, card brand, auth/trace and reference numbers) are removed from the email before it is stored or sent to the AI.
   - **Privacy policy** at `/privacy` (public; Google requires it to publish the sign-in). Keep it in step with what's read and stored.
   - Plain names and categories (`ItemInfo`, keyed by store + printed text) come from Claude and show as "guess"; Cole's corrections are source "owner", are never overwritten, and are given to Claude as examples.
6. **Insights** (Admin → Spending): spending over time by category and detail level, by store and by item; per item: how often it's bought, typical price, and the last time it was ordered. Category totals use printed item prices (before tax and store-wide discounts); store totals use what was paid.
7. **Recommendations** (Spending → Suggestions): items likely due (bought on 3+ separate days, and about their usual gap since the last order) with "+ Add to list", and meals chosen only from Pantry's own recipes where most shopping items (staples aside) were bought in the last 90 days. No AI; never invents recipes.
8. **Demo**: never reads email; seeded with made-up receipts.

**Additions before Phase 5 (2026-12-12, Cole):** servings control on each recipe card (only the leading amount of each ingredient line is scaled, on screen; the stored recipe never changes; lines with no amount are marked *); Admin menu trimmed to + Add recipe, Recipes (unfinished drafts at the top) and Shopping groups; public Suggest buttons hidden while Pantry isn't shared (pages still work); **shopping groups**: named sets of items made in Admin (e.g. "Seasonings") and picked on the shopping list like a recipe, never hidden as pantry staples; the recipe picker stays open until Done.

**Recipe card and index (2026-12-12, Cole):** one − / + servings control everywhere (single numbers step by a serving; ranges like "3–4" and missing servings step through ½×…10×). The card header has "+ Add to shopping list" at the top right with underlined Cook mode / Print / Edit links beneath; the "keep screen on" button left the card; descriptions span the card. **Calorie estimates**: Claude estimates calories per serving from the ingredient lines and servings (no recipe states calories). They are stored in `CalorieEstimate` apart from the recipe, always labelled "est.", filled in the background at server start and every 30 minutes, and redone when a recipe's servings or ingredients change. The index rows show time and the estimate.

The old Phase 4 items (meal plan, Instacart, scheduled auto-list) were dropped at Cole's request. Pantry staples came back in a simpler form: a toggle that leaves salt, pepper, oil, butter, sugar and the like off the list.

---

## 10. Demo

A public sandbox that looks and behaves like the real app.

- **Separate Railway service + separate Postgres**, same code, `DEMO_MODE=true`. No connection to production data or secrets.
- Seeded with the same 16 recipes (from `prisma/seed/recipes.json`) **plus** ~8 fake pending submissions covering the interesting cases:
  - clean typed recipe (easy approve),
  - photo of a handwritten card with low-confidence fields highlighted,
  - URL import with a missing oven temperature,
  - suggested edit to an existing recipe (shows the diff),
  - duplicate of an existing recipe (should be declined),
  - obviously incomplete submission (request changes).
  Use photos/text that are original or license-free; credit fake submitters with clearly fake names.
- **Every visitor is the Owner** in the demo: a "Demo" banner at the top explains changes are sandboxed and reset.
- **Per-visitor sandbox**: each visitor gets a session-scoped copy (e.g., `demo_session_id` column on mutable tables, or a schema per session) so testers don't overwrite each other. Sessions expire after 24h; a nightly cron wipes and reseeds.
- Visitors can: approve / approve-with-changes / decline / request changes, submit their own suggestion (extraction runs live but rate-limited, e.g., 3 per session, with a capped daily API budget; fall back to canned extractions when the budget is spent), switch display modes, build a shopping list.
- **Disabled in demo**: real Slack sends (show a preview of the message instead), Instacart calls (show the request payload instead), emails, managing users.
- A "Reset my demo" button.
- Short guided tour (3–4 tooltips): browse → review queue → approve/decline → shopping list.

---

## 11. Non-functional requirements

- **Performance**: recipe pages server-rendered and cached; LCP < 2s on a mid-range phone over 4G.
- **Offline-ish**: PWA with cached recipe pages so cook mode works with flaky kitchen Wi-Fi.
- **Accessibility**: keyboard navigation (keep arrow keys), focus rings, `aria-pressed` on checkable items, 4.5:1 contrast.
- **Security**: server-side secrets only (Anthropic, Slack, Instacart, storage); signed upload URLs; image EXIF stripped; input sanitized (no raw HTML in recipes); admin routes behind role checks; CSRF protection; rate limits on public endpoints.
- **Data safety**: every recipe change creates a revision; "Restore this version" in admin. Nightly Postgres backup (Railway backups or `pg_dump` to storage).
- **Observability**: structured logs; error tracking (Sentry or similar); log each AI extraction's token use and latency.
- **Export**: `/admin/export` downloads all recipes as JSON and as a single static HTML flipbook (same shape as the legacy file), so there's always a portable copy.

---

## 12. Phases & acceptance criteria

### Phase 1 — Foundation + exact migration
Repo, Next.js + Prisma + Postgres on Railway, migration script + tests (§5), flip-card layout with category browse, search (titles, ingredients, notes, steps), check-off, shopping list parity, Slack send, household items (the reminder cron was later removed at Cole's request).
**Done when:** all migration tests pass; all 16 recipes render visually matching the legacy page on mobile and desktop; shopping parity test passes.

### Phase 2 — Accounts, upload & AI extraction
Magic-link auth, roles, Editor invites, upload/paste/URL pipeline (§6), review screen, revisions + restore, image storage.
**Done when:** Cole can photograph a handwritten card and publish it after review; inferred and missing fields are visibly flagged; originals are viewable from the recipe; a revision exists for every change.

### Phase 3 — Suggestions, display modes, demo
Public suggestion flow, review queue with diffs, Slack notification on new submission, the five layouts + saved views + tags, demo deployment (§10).
**Done when:** a logged-out user can suggest a recipe and an edit; Cole can approve/decline/request changes; views are configurable from admin; the demo URL works end to end in two browsers at once without interference and resets.

### Phase 4 — Shopping list
Servings scaling, quick-add items (merged with household items), one shared server-side list of recipes + added items, add/remove by Slack message.
**Done when:** Cole can put recipes at chosen servings and quick-add items on one list that's the same on every signed-in device; a Slack DM like "add chicken, rice and beans" puts exactly those items on it and the bot confirms; the list at 1× still matches the legacy parity test.

### Phase 5 — Receipts and insights
Publix and Wild Fork receipts read from Gmail, spending by category/detail/store/item, last-ordered dates, recommendations from history and Pantry's own recipes.
**Done when:** new receipt emails show up as transcribed orders without manual steps; Cole can see spend by category (e.g. Meat → Chicken) over time and the last time an item was ordered; recommendations only use his own recipes and real purchase history.

---

## 13. Environment variables

```
DATABASE_URL
AUTH_SECRET
EMAIL_SERVER / EMAIL_FROM            # magic links
ANTHROPIC_API_KEY
ANTHROPIC_MODEL                       # configurable, don't hard-code
STORAGE_BUCKET / STORAGE_ENDPOINT / STORAGE_KEY / STORAGE_SECRET
SLACK_BOT_TOKEN
SLACK_OWNER_DM_ID                     # Cole's DM channel/user for notifications
SLACK_SIGNING_SECRET                  # Phase 4: verifies Slack messages to the bot
CRON_SECRET
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   # Phase 5: read-only Gmail (receipts)
DEMO_MODE                             # "true" only on the demo service
DEMO_DAILY_AI_BUDGET_USD
APP_TIMEZONE=America/New_York
```

---

## 14. Open questions (answer anytime; defaults above apply until then)

1. Should Editors publish directly, or should everything go through review?
2. Keep public read-only browsing, or invite-only?
3. Any recipes that should be private (household-only) even if the site is public?
4. ~~Instacart vs. another grocer~~ (dropped; Phase 4 was rewritten).
5. Custom domain name?
