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
