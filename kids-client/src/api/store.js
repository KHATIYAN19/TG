/* The public store: no sign-in needed. See backend/KIDS_CATALOG.md. */
import { api } from "./client.js";

const get = (path) => api(`/store${path}`, { method: "GET" });

export const PAGE_SIZE = 24;

/*
  The shelves are kept in memory: Back, switching shelves and returning to a page show at once.
  An answer older than FRESH_MS is asked for again (and shown meanwhile, up to KEEP_MS).
*/
const FRESH_MS = 30_000;
const KEEP_MS = 5 * 60_000;
const MAX_KEPT = 40;
const kept = new Map(); // path -> { value, at, pending }

const load = (path) => {
  const entry = kept.get(path) || {};
  if (entry.pending) return entry.pending; // a prefetch and the page share one request
  entry.pending = get(path).then(
    (value) => { Object.assign(entry, { value, at: Date.now(), pending: null }); return value; },
    (error) => { entry.pending = null; throw error; }
  );
  kept.delete(path);
  kept.set(path, entry);
  if (kept.size > MAX_KEPT) kept.delete(kept.keys().next().value);
  return entry.pending;
};
const ageOf = (path) => Date.now() - (kept.get(path)?.at ?? -Infinity);
const remembered = (path) => (ageOf(path) < FRESH_MS ? Promise.resolve(kept.get(path).value) : load(path));

/* One shelf: its address, a request for it, and what is already known about it. */
const list = (base, size = PAGE_SIZE) => {
  const pathFor = (params) => {
    const query = new URLSearchParams(Object.entries({ limit: size, ...params }).filter(([, v]) => v));
    query.sort();
    return `${base}?${query}`;
  };
  const fetcher = (params) => remembered(pathFor(params));
  fetcher.peek = (params) => (ageOf(pathFor(params)) < KEEP_MS ? kept.get(pathFor(params)).value : null);
  return fetcher;
};

export const storeApi = {
  // format: "physical" (printed), "digital" (printable), or left out for both.
  books: list("/books"),
  // The books page: books and bundles in one list. format may also be "bundles".
  shelf: list("/shelf"),
  // The books page: every book at once (a row each), with its cover, inside pages and sample.
  showcase: list("/shelf", 48),
  book: (slug) => get(`/books/${encodeURIComponent(slug)}`),
  filters: () => remembered("/filters"),
  bundles: () => remembered("/bundles?format=any"), // printed and printable sets; each says which
  bundle: (slug) => get(`/bundles/${encodeURIComponent(slug)}?format=any`),
  recommendations: (like, limit = 4, format = "physical") => get(`/recommendations?${new URLSearchParams({ like, limit, format })}`),
  reviews: (slug, kind = "book") => get(`/${kind === "product" ? "products" : "books"}/${encodeURIComponent(slug)}/reviews`),
  shop: () => remembered("/shop"),
  hero: () => get("/hero"), // the home page's four top cards, small and quick
  products: list("/products"),
  product: (slug) => get(`/products/${encodeURIComponent(slug)}`),
};

export { ageText } from "../lib/ages.js";
