/*
  Every public page, sent with its own title, description, canonical address, structured data and words, so
  search engines, answer engines and share cards can read it without running JavaScript. vercel.json sends
  public addresses here as ?p=/path. The app then starts and takes over as usual.
*/
import { POLICIES } from "../src/pages/legal/content.js";
import {
  abs, bookSeo, booksSeo, bundleSeo, faqSeo, headTags, homeSeo, imageUrl, jsonText, notFoundSeo, policySeo, productSeo, shopSeo,
} from "../src/seo/head.js";
import { ApiFailure, CACHE, escape, send, store } from "./_lib.js";
import { bookHtml, bundleHtml, faqHtml, homeHtml, listHtml, notFoundHtml, policyHtml, productHtml } from "./_html.js";

const SLUG = "([a-z0-9]+(?:-[a-z0-9]+)*)";
const shopInfo = () => store("/shop").catch(() => null);

const ROUTES = [
  [/^\/$/, async () => {
    const [shop, b, x] = await Promise.all([shopInfo(), store("/books?limit=8"), store("/products?limit=8")]);
    return { seo: homeSeo({ shop }), html: homeHtml({ shop, books: b.books, products: x.products }) };
  }],
  [/^\/books$/, async () => {
    const [{ books }, { bundles }] = await Promise.all([store("/books?limit=48"), store("/bundles?format=physical")]);
    return { seo: booksSeo({ books, bundles }), html: listHtml("Books", "Printed books delivered to your door, and printable books to download and print today.", { books, bundles }) };
  }],
  [/^\/shop$/, async () => {
    const { products } = await store("/products?limit=48");
    return { seo: shopSeo({ products }), html: listHtml("Toys & games", "Flash cards, games, puzzles and kits that teach through play.", { products }) };
  }],
  [new RegExp(`^/books/${SLUG}$`), async (slug) => {
    const { book, related } = await store(`/books/${slug}`);
    return { seo: bookSeo(book), html: bookHtml(book, book.images.length ? imageUrl("book", slug) : null, related) };
  }],
  [new RegExp(`^/shop/${SLUG}$`), async (slug) => {
    const { product, related } = await store(`/products/${slug}`);
    return { seo: productSeo(product), html: productHtml(product, product.images.length ? imageUrl("product", slug) : null, related) };
  }],
  [new RegExp(`^/bundles/${SLUG}$`), async (slug) => {
    const { bundle } = await store(`/bundles/${slug}?format=physical`);
    return { seo: bundleSeo(bundle), html: bundleHtml(bundle, bundle.cover ? imageUrl("bundle", slug) : null) };
  }],
  [/^\/faq$/, async () => {
    const shop = await shopInfo();
    return { seo: faqSeo({ shop }), html: faqHtml(shop) };
  }],
  [new RegExp(`^/(${POLICIES.map((x) => x.slug).join("|")})$`), async (slug) => {
    const policy = POLICIES.find((x) => x.slug === slug);
    return { seo: policySeo(slug), html: policyHtml(policy, policy.live ? await shopInfo() : null) };
  }],
];

const headHtml = (seo) => [
  `<title>${escape(seo.title)}</title>`,
  ...headTags(seo).map(([tag, attributes]) => `<${tag} ${Object.entries(attributes).map(([k, v]) => `${k}="${escape(v)}"`).join(" ")} data-seo />`),
  seo.jsonld ? `<script type="application/ld+json" data-seo>${jsonText(seo.jsonld)}</script>` : "",
].join("\n    ");

/* Functions are used for the replacements, so a "$" in a listing is never read as a pattern. */
export const inject = (template, seo, html) =>
  template
    .replace(/<!-- seo:start[\s\S]*?seo:end -->/, () => headHtml(seo))
    .replace('<div id="root"></div>', () => `<div id="root">${html}</div>`);

/* The built page with its current script and style links (scripts/postbuild-seo.mjs saves it as _shell.html). */
let shell = null;
const template = async (req) => {
  if (shell) return shell;
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  const proto = req.headers["x-forwarded-proto"] || "https";
  const response = await fetch(`${proto}://${host}/_shell.html`, { signal: AbortSignal.timeout(8000) });
  const text = await response.text();
  if (!response.ok || !text.includes('<div id="root"></div>')) throw new Error("The page shell could not be loaded");
  shell = text;
  return shell;
};

export default async function handler(req, res) {
  const asked = new URL(req.url, "http://x").searchParams.get("p") || "/";
  const path = asked.length > 1 ? asked.replace(/\/+$/, "") : asked;

  let base;
  try {
    base = await template(req);
  } catch (error) {
    console.error("[seo]", error.message);
    return send(res, 503, "text/plain", "Please try again in a moment.", "no-store");
  }

  if (path === "/bundles") {
    res.setHeader("Location", "/books#bundles");
    return send(res, 308, "text/plain", "", CACHE);
  }
  // One address per page: no trailing slash.
  if (path !== asked) {
    res.setHeader("Location", path);
    return send(res, 308, "text/plain", "", CACHE);
  }

  const missing = () => send(res, 404, "text/html", inject(base, notFoundSeo(), notFoundHtml()), "public, max-age=0, s-maxage=60");
  const match = ROUTES.map(([pattern, build]) => [path.match(pattern), build]).find(([found]) => found);
  if (!match) return missing();

  try {
    const { seo, html } = await match[1](match[0][1]);
    return send(res, 200, "text/html", inject(base, seo, html), CACHE);
  } catch (error) {
    if (error instanceof ApiFailure && error.status === 404) return missing();
    // The store couldn't be reached: send the plain app, which shows its own retry. Never cached, never a 404.
    console.error("[seo]", path, error.message);
    res.setHeader("Retry-After", "60");
    return send(res, 200, "text/html", base, "no-store");
  }
}
