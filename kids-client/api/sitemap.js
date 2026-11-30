/* /sitemap.xml — the fixed pages plus everything published right now. */
import { POLICIES, policyPath } from "../src/pages/legal/content.js";
import { abs, imageUrl } from "../src/seo/head.js";
import { CACHE, catalog, escape, send } from "./_lib.js";

export default async function handler(req, res) {
  try {
    const { books, products, bundles } = await catalog();
    const rows = [
      ...["/", "/books", "/shop", "/faq", ...POLICIES.map((x) => policyPath(x.slug))].map((path) => ({ path })),
      ...books.map((b) => ({ path: `/books/${b.slug}`, image: b.cover && imageUrl("book", b.slug) })),
      ...products.map((x) => ({ path: `/shop/${x.slug}`, image: x.cover && imageUrl("product", x.slug) })),
      ...bundles.map((b) => ({ path: `/bundles/${b.slug}`, image: b.cover && imageUrl("bundle", b.slug) })),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${rows.map((r) => `  <url><loc>${escape(abs(r.path))}</loc>${r.image ? `<image:image><image:loc>${escape(r.image)}</image:loc></image:image>` : ""}</url>`).join("\n")}
</urlset>
`;
    return send(res, 200, "application/xml", xml, CACHE);
  } catch (error) {
    // Better no sitemap for a minute than one that says the products are gone.
    console.error("[seo] sitemap:", error.message);
    return send(res, 503, "text/plain", "Please try again shortly.", "no-store");
  }
}
