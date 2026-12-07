# CLAUDE.md — Pantry

This app is called **Pantry** (recipes + shopping). It replaces the old Recipe Flipbook artifact. Read `SPEC.md` before doing anything. Work one phase at a time and stop for review at the end of each phase.

## Hard rules
- **Never invent or reconstruct recipe content.** Recipe data comes only from `legacy/recipe-flipbook.html` (via `scripts/migrate-legacy.ts`), from `prisma/seed/recipes.json`, or from user submissions. Don't "fix", round, re-group, or improve quantities, ingredients, steps, or notes. If something looks wrong, flag it in your summary; don't change it.
- AI extraction must transcribe, not improve. Missing values stay null and are flagged.
- **Light mode only.** `color-scheme: light`; no dark theme, no `prefers-color-scheme: dark` styles.
- Keep the legacy design tokens and fonts listed in SPEC §8.
- Secrets live only in env vars on the server. Never expose them to the client or commit them.
- The app never places orders or makes payments. Instacart integration only creates shopping list links.
- Demo mode must never call real Slack, Instacart, or email, and must never read production data.

## Working conventions
- TypeScript strict. Zod for all external input (forms, AI output, URL imports).
- Every recipe write goes through one service function that also writes a `RecipeRevision`.
- Tests: Vitest for unit/migration tests, Playwright for the key flows (browse, check-off, shopping list, suggest → approve, demo reset).
- Run the migration tests before and after any change that touches the recipe schema.
- At the end of each phase: run all tests, list what's done against the phase's acceptance criteria, and list anything skipped or uncertain.
