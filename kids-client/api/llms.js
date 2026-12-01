/*
  /llms.txt — a plain summary for AI assistants (https://llmstxt.org): what the store is, what is on sale now
  with current prices, and the answers to common questions.
*/
import { PRODUCT, SUPPORT_EMAIL } from "../src/config/product.js";
import { ageText } from "../src/lib/ages.js";
import { rupees } from "../src/lib/money.js";
import { POLICIES, policyPath } from "../src/pages/legal/content.js";
import { siteFaq } from "../src/seo/faq.js";
import { abs, clip } from "../src/seo/head.js";
import { CACHE, catalog, send, store } from "./_lib.js";

/* A listing's words must not be able to start a new heading or link in this file. */
const plain = (text) => clip(String(text || "").replace(/[\[\]()<>#*`]/g, " "), 240);
const item = (title, path, parts, note) => `- [${plain(title)}](${abs(path)}): ${[...parts.filter(Boolean), plain(note)].filter(Boolean).join(". ")}`;
const list = (title, rows) => (rows.length ? `## ${title}\n\n${rows.join("\n")}\n\n` : "");

export default async function handler(req, res) {
  try {
    const [{ books, products, bundles }, shop] = await Promise.all([catalog(), store("/shop").catch(() => null)]);
    const text = `# ${PRODUCT.name}

> ${PRODUCT.name} (${PRODUCT.domain}) is an online store in India for children's books, printable books, activity sets, flash cards, games and toys. Parents and other adults buy; no account is needed. Delivery is within India only. Prices are in Indian Rupees.

Prices and availability change. The page of each item is the up-to-date source. Support: ${SUPPORT_EMAIL}

${list("Books", books.map((b) => item(b.title, `/books/${b.slug}`, [ageText(b), b.physical && `Printed ${rupees(b.physical.pricePaise)}`, b.digital && `Printable download ${b.digital.isFree ? "free" : rupees(b.digital.pricePaise)}`], b.shortDescription)))}${list("Toys, games and flash cards", products.map((x) => item(x.title, `/shop/${x.slug}`, [ageText(x), rupees(x.pricePaise)], x.shortDescription)))}${list("Book bundles", bundles.map((b) => item(b.title, `/bundles/${b.slug}`, [`${b.bookCount} ${b.format === "digital" ? "printable" : "printed"} books`, rupees(b.pricePaise)], b.summary)))}## Common questions

${siteFaq(shop).flatMap(([, qa]) => qa).map(({ q, a }) => `### ${q}\n${a}`).join("\n\n")}

## Policies and help

${[`- [Help & FAQs](${abs("/faq")})`, ...POLICIES.map((x) => `- [${x.title}](${abs(policyPath(x.slug))}): ${x.summary}`)].join("\n")}
`;
    return send(res, 200, "text/plain", text, CACHE);
  } catch (error) {
    console.error("[seo] llms:", error.message);
    return send(res, 503, "text/plain", "Please try again shortly.", "no-store");
  }
}
