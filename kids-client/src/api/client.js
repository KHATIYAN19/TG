/*
  Talks to /api/kids. The access token stays in memory only (never localStorage); the refresh token is
  an httpOnly cookie the page cannot read. See backend/KIDS_AUTH.md.
*/
/* Also used for links the browser opens itself, like a ZIP download. */
export const API_BASE = `${(import.meta.env.VITE_API_URL || "").replace(/\/+$/, "")}/api/kids`;
const TIMEOUT_MS = 30000;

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

const send = async (path, { method = "POST", body, auth = false, headers = {} } = {}) => {
  let response;
  try {
    response = await fetch(API_BASE + path, {
      method,
      credentials: "include",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        ...headers,
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("We can't reach the server. Check your connection and try again.");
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
