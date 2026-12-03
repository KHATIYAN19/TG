import { shopHttp } from "./api";

/* Published reviews: one request shared by everything on the page, and the last answer kept for the next visit. */
const KEY = "cf-reviews";
let pending;
const EMPTY = { data: [], more: { show: false, fiveStar: false } };
export const peekReviews = () => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY + ":2") || "null") || EMPTY;
  } catch {
    return EMPTY;
  }
};
export const getReviews = () =>
  (pending ||= shopHttp
    .get("/reviews")
    .then(({ data }) => {
      const out = { data: data.data || [], more: data.more || EMPTY.more };
      try {
        sessionStorage.setItem(KEY + ":2", JSON.stringify(out));
      } catch {}
      return out;
    })
    .catch(() => {
      pending = null;
      return EMPTY;
    }));
