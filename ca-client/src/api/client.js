/*
  Talks to /api/ca. The access token stays in memory only (never localStorage); the refresh token is
  an httpOnly cookie the page cannot read. See backend/CA_AUTH.md.
*/
const BASE = `${(import.meta.env.VITE_API_URL || "").replace(/\/+$/, "")}/api/ca`;
const TIMEOUT_MS = 30_000;

let accessToken = null;
let onSessionLost = () => {};

export const setAccessToken = (token) => { accessToken = token || null; };
export const setSessionLostHandler = (fn) => { onSessionLost = fn; };

export class ApiError extends Error {
  constructor(message, { status = 0, code = "NETWORK", ...extra } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    Object.assign(this, extra); // issues, retryAfter, attemptsLeft
  }
}

const send = async (path, { method = "POST", body, auth = false, file = false } = {}) => {
  let response;
  try {
    response = await fetch(BASE + path, {
      method,
      credentials: "include",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("We can't reach the server. Check your connection and try again.");
  }

  // A file download (CSV export): errors still arrive as JSON.
  if (file && response.ok) {
    const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") || "")?.[1];
    return { success: true, blob: await response.blob(), name };
  }

  const data = await response.json().catch(() => null);
  if (!response.ok || !data?.success) {
    const { message, success, ...extra } = data || {};
    throw new ApiError(message || "Something went wrong. Please try again.", {
      code: "SERVER_ERROR", ...extra, status: response.status,
    });
  }
  return data;
};

/* One refresh at a time, however many callers ask. */
let refreshing = null;
export const refreshSession = () => {
  refreshing ||= send("/auth/refresh")
    .then((data) => { setAccessToken(data.token); return data; })
    .finally(() => { refreshing = null; });
  return refreshing;
};

const SIGNED_OUT = new Set(["NO_SESSION", "SESSION_EXPIRED", "INVALID_TOKEN", "TOKEN_MISSING"]);

/* api("/auth/login", { body })   api("/auth/me", { method: "GET", auth: true }) */
export const api = async (path, options = {}) => {
  try {
    try {
      return await send(path, options);
    } catch (error) {
      if (!options.auth || error.code !== "TOKEN_EXPIRED") throw error;
      await refreshSession();
      return await send(path, options);
    }
  } catch (error) {
    if (options.auth && SIGNED_OUT.has(error.code)) onSessionLost();
    throw error;
  }
};

/* "?a=1&b=2" from an object; empty values are left out. */
export const query = (params = {}) => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
};

/* Signed-in shortcuts for the admin area. */
export const adminGet = (path, params) => api(`/admin${path}${query(params)}`, { method: "GET", auth: true });
export const adminSend = (method, path, body) => api(`/admin${path}`, { method, body: body || {}, auth: true });

export const downloadFile = async (path, fallbackName) => {
  const { blob, name } = await api(path, { method: "GET", auth: true, file: true });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name || fallbackName });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
