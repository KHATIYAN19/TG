/* Checks text/background pairs against WCAG AA. Run: npm run check:colors */
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/theme/theme.css", import.meta.url), "utf8");
const colors = Object.fromEntries([...css.matchAll(/--([\w-]+):\s*(\d+)\s+(\d+)\s+(\d+);/g)].map((m) => [m[1], m.slice(2).map(Number)]));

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

const pairs = [
  ...["bg", "surface", "soft"].flatMap((bg) => [["ink", bg], ["body", bg], ["muted", bg], ["primary", bg]]),
  ["on-primary", "primary"],
  ["on-primary", "primary-hover"],
  ["mark-ink", "mark"],
  ["danger", "surface"], ["danger", "danger-soft"],
  ["warn", "warn-soft"],
  ["success", "surface"], ["success", "success-soft"],
  ["panel-ink", "panel-to"], ["panel-muted", "panel-to"],
];

let failed = 0;
for (const [fg, bg] of pairs) {
  const value = ratio(colors[fg], colors[bg]);
  if (value < 4.5) {
    failed++;
    console.log(`FAIL ${fg} on ${bg} = ${value.toFixed(2)} (needs 4.5)`);
  }
}
console.log(failed ? `${failed} pair(s) below WCAG AA` : `All ${pairs.length} color pairs pass WCAG AA`);
process.exit(failed ? 1 : 0);
