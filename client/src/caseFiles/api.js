import axios from "axios";
import { API_ROOT } from "../arena/api";

/* The shop needs no account. */
export const shopHttp = axios.create({ baseURL: `${API_ROOT}/api/case-files`, timeout: 30000 });

export const messageOf = (error, fallback = "Something went wrong. Please try again.") =>
  error?.response?.data?.message || (!error?.response ? "Unable to reach the server. Check your connection." : fallback);

/*
  Reads of the public shop, kept so a page can paint at once. Answers live in memory and in sessionStorage, so a reload
  or a back-button still shows the last known page straight away while a fresh copy is fetched in the background.
*/
const FRESH_MS = 30_000;
const KEY = "cf-shop:";
const mem = new Map(); // path -> { at, data, pending }

/* The server put the first answers in the page (api/cases.js). at: 0 = good enough to paint now, but refetched in the background. */
if (typeof window !== "undefined" && window.__CF_SEED__) {
  Object.entries(window.__CF_SEED__).forEach(([path, data]) => mem.set(path, { at: 0, data }));
  delete window.__CF_SEED__;
}

const stored = (path) => {
  try {
    return JSON.parse(sessionStorage.getItem(KEY + path) || "null");
  } catch {
    return null;
  }
};

/* The last answer we know for this path, without waiting. */
export const peekShop = (path) => {
  const hit = mem.get(path)?.data ?? stored(path)?.data;
  return hit || null;
};

/* The answer for this path: reused for 30 seconds, and shared by everyone asking at the same moment. */
export const getShop = (path) => {
  const hit = mem.get(path);
  if (hit?.pending) return hit.pending;
  if (hit?.data && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.data);
  const pending = shopHttp
    .get(path)
    .then(({ data }) => {
      mem.set(path, { at: Date.now(), data });
      try {
        sessionStorage.setItem(KEY + path, JSON.stringify({ data }));
      } catch {
        /* storage full or blocked: the memory copy is enough */
      }
      return data;
    })
    .catch((error) => {
      mem.delete(path);
      throw error;
    });
  mem.set(path, { at: hit?.at || 0, data: hit?.data, pending });
  return pending;
};

/* Warm a page before it is opened (hover, focus). Failing is fine. */
export const prefetchShop = (path) => {
  getShop(path).catch(() => {});
  import("./CaseDetailPage.jsx").catch(() => {}); // the page's code too, so the click opens instantly
};

/* Open the connection to the API (it also serves the pictures) before the first request needs it. */
if (typeof document !== "undefined" && API_ROOT && !document.head.querySelector(`link[rel="preconnect"][href="${API_ROOT}"]`)) {
  const link = document.createElement("link");
  link.rel = "preconnect";
  link.href = API_ROOT;
  document.head.appendChild(link);
}
