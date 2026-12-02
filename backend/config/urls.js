// Single source of truth for this backend's own public URL.
// Uses BACKEND_URL from the environment, else the Cloud Run service URL.
export const DEFAULT_BACKEND_URL = "https://tg-540700086743.asia-south2.run.app";

export const BACKEND_URL = String(process.env.BACKEND_URL || DEFAULT_BACKEND_URL).replace(/\/+$/, "");

// Public URL of the website. Uses FRONTEND_URL from the environment, else the live site.
export const DEFAULT_FRONTEND_URL = "https://www.targettrek.in";

export const FRONTEND_URL = String(process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL).replace(/\/+$/, "");

// Same as FRONTEND_URL but read at call time (for code that must see env changes after startup).
export const getFrontendUrl = () => String(process.env.FRONTEND_URL || DEFAULT_FRONTEND_URL).replace(/\/+$/, "");

/*
  The website address to put in EMAILS. Mail is read by people on their phones, so a link must never point at a developer's machine:
  when FRONTEND_URL is localhost or a private address (a local server sending real mail) the live site is used instead.
  CASES_PUBLIC_URL overrides it.
*/
const isLocalUrl = (value) => {
  try {
    const host = new URL(value).hostname;
    return host === "localhost" || host === "0.0.0.0" || host.endsWith(".local") || /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) || host === "::1";
  } catch {
    return true;
  }
};
export const getPublicSiteUrl = () => {
  const explicit = String(process.env.CASES_PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (explicit && !isLocalUrl(explicit)) return explicit;
  const front = getFrontendUrl();
  return isLocalUrl(front) ? DEFAULT_FRONTEND_URL : front;
};
