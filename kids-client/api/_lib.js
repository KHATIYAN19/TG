/* Shared by the server functions. Files starting with "_" are not turned into addresses by Vercel. */
const API = (process.env.KIDS_SEO_API || process.env.VITE_API_URL || "https://api.thedoodle.in").replace(/\/+$/, "");

export class ApiFailure extends Error {
  constructor(status) {
    super(`The store API answered ${status}`);
    this.status = status;
  }
}

/* The same public endpoints shoppers use: only published items ever come back. */
export const store = async (path) => {
  const response = await fetch(`${API}/api/kids/store${path}`, { signal: AbortSignal.timeout(8000) });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) throw new ApiFailure(response.status);
  return data;
};

/* Every page of a list (48 at a time; the cap only stops a runaway loop). */
export const allOf = async (kind) => {
  const out = [];
  for (let page = 1; page <= 20; page += 1) {
    const data = await store(`/${kind}?limit=48&page=${page}`);
    out.push(...data[kind]);
    if (page >= (data.pages || 1)) break;
  }
  return out;
};

export const catalog = async () => {
  const [books, products, bundles] = await Promise.all([allOf("books"), allOf("products"), store("/bundles?format=any").then((r) => r.bundles)]);
  return { books, products, bundles };
};

export const escape = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const send = (res, status, type, body, cache) => {
  res.statusCode = status;
  res.setHeader("Content-Type", `${type}; charset=utf-8`);
  res.setHeader("Cache-Control", cache);
  res.end(body);
};

/* Shared by Vercel's cache for 5 minutes. For a day after that it is still sent at once and refreshed in the background. */
export const CACHE = "public, max-age=0, s-maxage=300, stale-while-revalidate=86400";
