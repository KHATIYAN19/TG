/* Checks every text/background pair against WCAG AA. Run: npm run check:colors */
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles/theme.css", import.meta.url), "utf8");
const colors = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+)/g)].map((m) => [m[1], m.slice(2).map(Number)]));

const luminance = (rgb) => {
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const TINTS = ["sun-soft", "coral-soft", "mint-soft", "sky-soft", "grape-soft"];
const BASES = ["bg", "surface", "surface-2", "header"];
const pairs = [
  ...[...BASES, ...TINTS].flatMap((bg) => [["ink", bg, 4.5], ["muted", bg, 4.5]]),
  ...BASES.map((bg) => ["primary", bg, 4.5]),
  ["on-primary", "primary", 4.5],
  ["on-primary", "primary-hover", 4.5],
  ...["sun", "coral", "mint", "sky", "grape"].map((bg) => ["on-accent", bg, 4.5]),
  ["on-cta", "cta", 4.5],
  ["on-cta", "cta-hover", 4.5],
  ["on-cta", "footer", 4.5],
  ["on-cta", "sale", 4.5],
  ["sale", "surface", 4.5],
  ["ink", "band", 4.5],
  ["on-accent", "orange", 4.5],
  ["success", "surface", 4.5],
  ["success", "mint-soft", 4.5],
  ["danger", "surface", 4.5],
  ["danger", "danger-soft", 4.5],
  // input borders only need to be visible
  ["field-line", "surface", 3],
];

let failed = 0;
for (const [fg, bg, min] of pairs) {
  const value = ratio(colors[fg], colors[bg]);
  if (value < min) {
    failed++;
    console.log(`FAIL ${fg} on ${bg} = ${value.toFixed(2)} (needs ${min})`);
  }
}
console.log(failed ? `${failed} pair(s) below WCAG AA` : `All ${pairs.length} color pairs pass WCAG AA`);
process.exit(failed ? 1 : 0);
