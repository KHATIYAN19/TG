/*
  Writes every logo file in public/ from src/components/brand/art.js. Run after changing the logo: npm run brand
  The PNGs are drawn by a Chrome or Chromium browser through playwright-core (not a project dependency):
    npm i --no-save playwright-core && npm run brand
  Without it, only the SVG files are written.
*/
import { writeFileSync } from "node:fs";
import { BRAND_COLORS, markSvg, wordmarkGroup, wordmarkSvg, WORDMARK } from "../src/components/brand/art.js";

const out = (name) => new URL(`../public/${name}`, import.meta.url);

writeFileSync(out("favicon.svg"), markSvg());
writeFileSync(out("logo-mark.svg"), markSvg());
writeFileSync(out("logo.svg"), wordmarkSvg());
writeFileSync(out("logo-on-dark.svg"), wordmarkSvg(true));

const [, , width, height] = WORDMARK.viewBox.split(" ").map(Number);
// The picture shown when a link to the site is shared.
const share = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
<rect width="1200" height="630" fill="${BRAND_COLORS.cream}"/>
<circle cx="1110" cy="70" r="150" fill="#F2E8FA"/><circle cx="90" cy="590" r="170" fill="#FFF2C9"/>
<path d="M90 120c40-60 90 20 50 40s-50-50 20-60 90 20 110 0" fill="none" stroke="${BRAND_COLORS.sun}" stroke-width="9" stroke-linecap="round"/>
<path d="M930 500q30-40 60 0t60 0 60 0" fill="none" stroke="${BRAND_COLORS.plum}" stroke-width="9" stroke-linecap="round" opacity=".35"/>
<svg x="190" y="170" width="820" height="${(820 * height) / width}" viewBox="${WORDMARK.viewBox}">${wordmarkGroup()}</svg>
<text x="600" y="465" text-anchor="middle" font-family="Nunito, Arial, sans-serif" font-size="38" font-weight="700" fill="${BRAND_COLORS.ink}">Books and playful things for curious kids</text>
<text x="600" y="530" text-anchor="middle" font-family="Nunito, Arial, sans-serif" font-size="30" font-weight="700" fill="${BRAND_COLORS.plum}">thedoodle.in</text>
</svg>`;

let chromium;
try { ({ chromium } = await import(process.env.PLAYWRIGHT_PATH || "playwright-core")); }
catch { console.log("SVG files written. Install playwright-core to also write the PNG files."); process.exit(0); }

const browser = await chromium.launch({ channel: "chrome" });
/* A new page for each size: resizing one page can leave the earlier frame in part of the picture. */
const png = async (name, svg, w, h, transparent = true) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  await page.setContent(`<style>html,body{margin:0;overflow:hidden}body>svg{display:block;width:${w}px;height:${h}px}</style>${svg}`);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await page.screenshot({ path: out(name).pathname, omitBackground: transparent });
  await page.close();
};
await png("apple-touch-icon.png", markSvg({ rounded: false, inset: 0.08 }), 180, 180);
await png("icon-192.png", markSvg(), 192, 192);
await png("icon-512.png", markSvg(), 512, 512);
await png("icon-maskable-512.png", markSvg({ rounded: false, inset: 0.2 }), 512, 512);
await png("og-image.png", share, 1200, 630, false);
// For emails, which can't show SVG.
await png("email-logo.png", wordmarkSvg(), 440, Math.round((440 * height) / width));
await browser.close();
console.log("Logo files written to public/.");
