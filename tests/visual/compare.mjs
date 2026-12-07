/**
 * Visual parity check (SPEC §12 Phase 1): renders every recipe card in the legacy
 * page and in the app at mobile + desktop sizes and pixel-diffs the #card element.
 *   node tests/visual/compare.mjs [baseUrl]
 * Writes diff images for any mismatch to tests/visual/__output__/.
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";

const ROOT = path.resolve(import.meta.dirname, "../..");
const BASE = process.argv[2] || "http://localhost:3000";
const OUT = path.join(ROOT, "tests/visual/__output__");
const LEGACY = "file://" + path.join(ROOT, "legacy/recipe-flipbook.html");
const ids = JSON.parse(fs.readFileSync(path.join(ROOT, "prisma/seed/recipes.json"), "utf8")).recipes.map((r) => r.id);
const viewports = { mobile: { width: 390, height: 844 }, desktop: { width: 1280, height: 900 } };
fs.mkdirSync(OUT, { recursive: true });

async function shot(page, url) {
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: "*{animation:none!important;transition:none!important}" });
  return page.locator("#card").screenshot();
}

const browser = await chromium.launch();
let failures = 0;
const rows = [];
for (const [vpName, vp] of Object.entries(viewports)) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const id of ids) {
    const a = PNG.sync.read(await shot(page, `${LEGACY}#${id}`));
    await page.evaluate(() => localStorage.clear());
    const b = PNG.sync.read(await shot(page, `${BASE}/r/${id}`));
    let diff = -1;
    if (a.width === b.width && a.height === b.height) {
      const d = new PNG({ width: a.width, height: a.height });
      diff = pixelmatch(a.data, b.data, d.data, a.width, a.height, { threshold: 0.1 });
      if (diff > 0) fs.writeFileSync(path.join(OUT, `${vpName}-${id}-diff.png`), PNG.sync.write(d));
    }
    if (diff !== 0) {
      failures++;
      fs.writeFileSync(path.join(OUT, `${vpName}-${id}-legacy.png`), PNG.sync.write(a));
      fs.writeFileSync(path.join(OUT, `${vpName}-${id}-app.png`), PNG.sync.write(b));
    }
    rows.push(`${vpName.padEnd(8)} ${id.padEnd(28)} ${a.width}x${a.height} vs ${b.width}x${b.height}  diff=${diff}`);
  }
  await ctx.close();
}
await browser.close();
console.log(rows.join("\n"));
console.log(failures ? `\n${failures} mismatches (see ${path.relative(ROOT, OUT)})` : "\nAll cards pixel-identical.");
process.exit(failures ? 1 : 0);
