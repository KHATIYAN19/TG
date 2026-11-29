/* The public store: no sign-in needed. See backend/KIDS_CATALOG.md. */
import { api } from "./client.js";

const get = (path) => api(`/store${path}`, { method: "GET" });

export const storeApi = {
  // The shop sells printed books only, so every list asks for those.
  books: (params) => {
    const query = new URLSearchParams(Object.entries({ ...params, format: "physical" }).filter(([, v]) => v));
    return get(`/books${query.size ? `?${query}` : ""}`);
  },
  book: (slug) => get(`/books/${encodeURIComponent(slug)}`),
  filters: () => get("/filters"),
  bundles: () => get("/bundles?format=physical"),
  bundle: (slug) => get(`/bundles/${encodeURIComponent(slug)}?format=physical`),
  recommendations: (like, limit = 4) => get(`/recommendations?${new URLSearchParams({ like, limit, format: "physical" })}`),
  reviews: (slug, kind = "book") => get(`/${kind === "product" ? "products" : "books"}/${encodeURIComponent(slug)}/reviews`),
  shop: () => get("/shop"),
  products: (params) => {
    const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v));
    return get(`/products${query.size ? `?${query}` : ""}`);
  },
  product: (slug) => get(`/products/${encodeURIComponent(slug)}`),
};

export const ageText = ({ ageMin, ageMax }) =>
  ageMin === null || ageMax === null ? "" : ageMin === ageMax ? `Age ${ageMin}` : `Ages ${ageMin}–${ageMax}`;
