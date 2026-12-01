/* The public store: no sign-in needed. See backend/KIDS_CATALOG.md. */
import { api } from "./client.js";

const get = (path) => api(`/store${path}`, { method: "GET" });

export const storeApi = {
  // format: "physical" (printed), "digital" (printable), or left out for both.
  books: (params) => {
    const query = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v));
    return get(`/books${query.size ? `?${query}` : ""}`);
  },
  // The books page: books and bundles in one list. format may also be "bundles".
  shelf: (params) => {
    const query = new URLSearchParams(Object.entries(params || {}).filter(([, v]) => v));
    return get(`/shelf${query.size ? `?${query}` : ""}`);
  },
  book: (slug) => get(`/books/${encodeURIComponent(slug)}`),
  filters: () => get("/filters"),
  bundles: () => get("/bundles?format=any"), // printed and printable sets; each says which
  bundle: (slug) => get(`/bundles/${encodeURIComponent(slug)}?format=any`),
  recommendations: (like, limit = 4, format = "physical") => get(`/recommendations?${new URLSearchParams({ like, limit, format })}`),
  reviews: (slug, kind = "book") => get(`/${kind === "product" ? "products" : "books"}/${encodeURIComponent(slug)}/reviews`),
  shop: () => get("/shop"),
  hero: () => get("/hero"), // the home page's four top cards, small and quick
  products: (params) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    return get(`/products${query.size ? `?${query}` : ""}`);
  },
  product: (slug) => get(`/products/${encodeURIComponent(slug)}`),
};

export { ageText } from "../lib/ages.js";
