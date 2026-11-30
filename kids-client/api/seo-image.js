/* /seo-image/:kind/:slug — a picture address that never changes. Forwards to the current signed link. */
import { ApiFailure, send, store } from "./_lib.js";

const SOURCES = {
  book: (slug) => store(`/books/${slug}`).then((r) => r.book.images[0]),
  product: (slug) => store(`/products/${slug}`).then((r) => r.product.images[0]),
  bundle: (slug) => store(`/bundles/${slug}?format=physical`).then((r) => r.bundle.cover),
};

export default async function handler(req, res) {
  const query = new URL(req.url, "http://x").searchParams;
  const source = Object.hasOwn(SOURCES, query.get("kind")) ? SOURCES[query.get("kind")] : null;
  const slug = query.get("slug") || "";
  if (!source || !/^[a-z0-9-]{1,90}$/.test(slug)) return send(res, 404, "text/plain", "Not found", "public, s-maxage=60");
  try {
    const image = await source(slug);
    if (!image?.url) return send(res, 404, "text/plain", "Not found", "public, s-maxage=60");
    res.setHeader("Location", image.url);
    // Signed links live at least an hour; this forward is kept far shorter.
    return send(res, 302, "text/plain", "", "public, max-age=300, s-maxage=600");
  } catch (error) {
    const gone = error instanceof ApiFailure && error.status === 404;
    return send(res, gone ? 404 : 503, "text/plain", gone ? "Not found" : "Please try again", "no-store");
  }
}
