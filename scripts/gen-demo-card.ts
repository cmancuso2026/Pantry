/**
 * Renders the demo's "photo of a handwritten card" from the seed recipe's exact
 * text (no changes), so the demo has an original, license-free image.
 * Output is committed: prisma/seed/demo/chicken-potatoes-card.jpg
 *   npx tsx scripts/gen-demo-card.ts
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import { snapshotToDraft } from "../src/lib/recipe/draft";
import { SeedFileSchema } from "../src/lib/recipe/schema";
import { CARD_FILE, HELD_OUT } from "../src/server/demo/fixtures";

const ROOT = path.resolve(import.meta.dirname, "..");
const file = SeedFileSchema.parse(JSON.parse(fs.readFileSync(path.join(ROOT, "prisma/seed/recipes.json"), "utf8")));
const r = snapshotToDraft(file.recipes.find((x) => x.id === HELD_OUT.card)!);

const W = 1500;
const LINE = 46;
const wrap = (s: string, n: number) => {
  const out: string[] = [];
  let cur = "";
  for (const w of s.split(" ")) {
    if ((cur + " " + w).trim().length > n) {
      out.push(cur);
      cur = w;
    } else cur = (cur + " " + w).trim();
  }
  if (cur) out.push(cur);
  return out;
};
const lines: { t: string; size: number; indent: number }[] = [{ t: r.title, size: 52, indent: 0 }];
for (const l of wrap(r.description, 70)) lines.push({ t: l, size: 30, indent: 0 });
if (r.time || r.extra) lines.push({ t: [r.time, r.extra].filter(Boolean).join(" · "), size: 32, indent: 0 });
lines.push({ t: "", size: 20, indent: 0 });
for (const g of r.groups) {
  if (g.name) lines.push({ t: g.name, size: 36, indent: 0 });
  for (const i of g.ingredients) for (const [k, l] of wrap(i.displayText, 62).entries()) lines.push({ t: (k ? "   " : "– ") + l, size: 32, indent: 20 });
}
lines.push({ t: "", size: 20, indent: 0 });
r.steps.forEach((s, i) => wrap(`${i + 1}. ${s.text}`, 64).forEach((l, k) => lines.push({ t: (k ? "    " : "") + l, size: 32, indent: 0 })));
lines.push({ t: "", size: 20, indent: 0 });
for (const n of r.notes) wrap(`* ${n}`, 64).forEach((l, k) => lines.push({ t: (k ? "   " : "") + l, size: 30, indent: 0 }));
if (r.sourceLabel) lines.push({ t: "", size: 20, indent: 0 }, { t: `— ${r.sourceLabel}`, size: 32, indent: 600 });

const H = 170 + lines.length * LINE;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
let y = 120;
const text = lines
  .map((l, i) => {
    y += LINE;
    const wobble = ((i * 37) % 7) - 3;
    return `<text x="${110 + l.indent + wobble}" y="${y}" font-size="${l.size}" transform="rotate(${(((i * 13) % 5) - 2) * 0.12} ${W / 2} ${y})">${esc(l.t)}</text>`;
  })
  .join("");
const rules = Array.from({ length: lines.length + 2 }, (_, i) => `<line x1="40" x2="${W - 40}" y1="${120 + (i + 1) * LINE + 10}" y2="${120 + (i + 1) * LINE + 10}" stroke="#9EC3D6" stroke-width="2"/>`).join("");
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <rect width="100%" height="100%" fill="#d9cbb4"/>
  <g transform="rotate(-1.2 ${W / 2} ${H / 2})">
    <rect x="30" y="30" width="${W - 60}" height="${H - 60}" fill="#FBF8EF" stroke="#c9bfa8"/>
    <line x1="30" x2="${W - 30}" y1="${120 + 10}" y2="${120 + 10}" stroke="#D98880" stroke-width="3"/>
    ${rules}
    <g font-family="DejaVu Serif, serif" font-style="italic" fill="#24315e">${text}</g>
  </g>
</svg>`;
const out = path.join(ROOT, "prisma/seed/demo", CARD_FILE);
await sharp(Buffer.from(svg)).blur(0.6).jpeg({ quality: 78 }).toFile(out);
console.log("wrote", path.relative(ROOT, out), W, "x", H);
