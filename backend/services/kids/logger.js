/*
  THE KIDS STORE'S LOG. Every important thing that happens (sign-up steps, codes sent, emails, payments,
  file storage, errors) is written here as one JSON line. See KIDS_LOGGING.md for every event and for queries.

    · Always printed to the console as JSON. On Cloud Run that goes to Cloud Logging by itself, and
      Grafana can read it from there (the "Google Cloud Logging" data source).
    · When KIDS_LOKI_URL is set it is also pushed to Grafana Loki (Grafana Cloud), in batches.

  Safe by design: logging never throws and never slows a request down. Passwords, codes, tokens and keys are
  never written, and an email address appears only masked (j***@gmail.com) with a short hash (`who`) that
  lets you follow one person through the funnel without saying who they are.
*/
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";

const SERVICE = "kids";
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const SEVERITY = { debug: "DEBUG", info: "INFO", warn: "WARNING", error: "ERROR" };

const env = (name) => String(process.env[name] || "").trim();
const minLevel = () => LEVELS[env("KIDS_LOG_LEVEL").toLowerCase()] || LEVELS.info;
const environment = () => env("KIDS_LOG_ENV") || process.env.NODE_ENV || "development";

/* ---------------- what is never written ---------------- */

const SECRET_KEY = /password|codehash|^otp$|^code$|token|secret|authorization|cookie|api[-_]?key|signature/i;
const MAX_TEXT = 500;
const MAX_DEPTH = 4;

export const whoIs = (email) =>
  email ? crypto.createHash("sha256").update(String(email).trim().toLowerCase()).digest("hex").slice(0, 12) : undefined;

export const maskEmail = (email) => {
  const [name = "", domain = ""] = String(email || "").trim().split("@");
  if (!domain) return name ? "***" : "";
  return `${name.slice(0, 1)}***@${domain}`;
};

/* A field named `email` is replaced by its masked form and `who`; strings are cut; secrets are dropped. */
const clean = (value, depth = 0, key = "") => {
  if (value == null) return value;
  if (SECRET_KEY.test(key)) return "[hidden]";
  if (value instanceof Error) return { name: value.name, message: String(value.message).slice(0, MAX_TEXT), code: value.code };
  if (typeof value === "string") return value.length > MAX_TEXT ? `${value.slice(0, MAX_TEXT)}…` : value;
  if (typeof value !== "object") return value;
  if (value instanceof Date) return value.toISOString();
  if (depth >= MAX_DEPTH) return "[deep]";
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => clean(v, depth + 1, key));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, clean(v, depth + 1, k)]));
};

/* Pulls the email out of the fields so it is only ever seen masked. */
const privacy = (fields) => {
  const out = { ...fields };
  for (const key of ["email", "to"]) {
    if (typeof out[key] === "string" && out[key].includes("@")) {
      out.who ??= whoIs(out[key]);
      out[key === "email" ? "emailMasked" : "toMasked"] = maskEmail(out[key]);
      delete out[key];
    }
  }
  return out;
};

/* ---------------- who is asking: set once per request, added to every line it causes ---------------- */

const context = new AsyncLocalStorage();

export const withLogContext = (values, run) => context.run({ ...(context.getStore() || {}), ...values }, run);
export const addLogContext = (values) => Object.assign(context.getStore() || {}, values);
export const currentRequestId = () => context.getStore()?.requestId;

/* ---------------- sending to Grafana Loki ---------------- */

const FLUSH_MS = 2000;
const BATCH = 200;
const MAX_QUEUE = 5000;
let queue = [];
let timer = null;
let lastWarning = 0;

const lokiConfig = () => ({
  url: env("KIDS_LOKI_URL") || env("GRAFANA_LOKI_URL"),
  user: env("KIDS_LOKI_USER") || env("GRAFANA_LOKI_USER"),
  token: env("KIDS_LOKI_TOKEN") || env("GRAFANA_LOKI_TOKEN"),
});

export const lokiStatus = () => {
  const { url, user, token } = lokiConfig();
  return { configured: Boolean(url), url: url ? new URL(url).host : "", auth: Boolean(user && token) };
};

const pushWarning = (message) => {
  if (Date.now() - lastWarning < 60_000) return; // never a flood of its own
  lastWarning = Date.now();
  console.error(JSON.stringify({ severity: "WARNING", service: SERVICE, event: "log_push_failed", message }));
};

export const flushKidsLogs = async () => {
  clearTimeout(timer);
  timer = null;
  const { url, user, token } = lokiConfig();
  if (!url || !queue.length) {
    if (!url) queue = [];
    return;
  }
  const batch = queue.splice(0, BATCH);
  // Loki wants one stream per set of labels.
  const streams = new Map();
  for (const item of batch) {
    const key = JSON.stringify(item.labels);
    if (!streams.has(key)) streams.set(key, { stream: item.labels, values: [] });
    streams.get(key).values.push([item.ts, item.line]);
  }
  try {
    const response = await fetch(url.replace(/\/+$/, "").replace(/(\/loki\/api\/v1\/push)?$/, "/loki/api/v1/push"), {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(user && token ? { Authorization: `Basic ${Buffer.from(`${user}:${token}`).toString("base64")}` } : {}) },
      body: JSON.stringify({ streams: [...streams.values()] }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Loki answered ${response.status}`);
  } catch (error) {
    pushWarning(error.message);
    queue = [...batch, ...queue].slice(-MAX_QUEUE); // try again later, but never grow without end
  }
  if (queue.length) schedule();
};

const schedule = () => {
  if (timer) return;
  timer = setTimeout(() => flushKidsLogs().catch(() => {}), FLUSH_MS);
  timer.unref?.();
};

const enqueue = (level, event, line, service) => {
  if (!lokiConfig().url) return;
  // Labels stay few (they are indexed): the rest of the detail is inside the line.
  queue.push({ ts: `${Date.now()}000000`, labels: { service, env: environment(), level, event }, line });
  if (queue.length > MAX_QUEUE) queue.shift();
  if (queue.length >= BATCH) flushKidsLogs().catch(() => {});
  else schedule();
};

/* ---------------- writing a line ---------------- */

/* `service` tells the stores apart in Grafana ("kids", "cases"). */
export const write = (level, event, fields = {}, service = SERVICE) => {
  try {
    if (LEVELS[level] < minLevel()) return;
    const entry = {
      severity: SEVERITY[level], level, service, env: environment(), event,
      ...context.getStore(), ...clean(privacy(fields)),
    };
    const line = JSON.stringify({ time: new Date().toISOString(), ...entry });
    (level === "error" ? console.error : console.log)(line);
    enqueue(level, event, line, service);
  } catch {
    // Logging must never break what it describes.
  }
};

export const klog = {
  debug: (event, fields) => write("debug", event, fields),
  info: (event, fields) => write("info", event, fields),
  warn: (event, fields) => write("warn", event, fields),
  error: (event, fields) => write("error", event, fields),
};

/* An error as fields: what happened, its code and the top of its stack. */
export const errorFields = (error) => ({
  error: String(error?.message || error || "").slice(0, MAX_TEXT),
  errorName: error?.name,
  errorCode: error?.code,
  ...(error?.status ? { status: error.status } : {}),
  ...(error?.stack && !(error?.name === "KidsError") ? { stack: String(error.stack).split("\n").slice(0, 6).join(" | ") } : {}),
});

/* ---------------- one line for every request ---------------- */

const SLOW_MS = 2000;

/* One line per request for a store. `userOf(req)` names who asked (an id, never an email). */
export const makeRequestLog = (service, userOf = () => undefined) => (req, res, next) => {
  const requestId = String(req.get("x-request-id") || "").slice(0, 64).replace(/[^\w.-]/g, "") || crypto.randomUUID().slice(0, 12);
  res.set("X-Request-Id", requestId);
  const started = Date.now();
  const ip = req.ip;
  withLogContext({ requestId }, () => {
    res.on("finish", () => {
      const ms = Date.now() - started;
      const status = res.statusCode;
      // Quiet for the many fast, successful reads. Everything else is kept.
      if (req.method === "GET" && status < 400 && ms < SLOW_MS) return;
      const level = status >= 500 ? "error" : status >= 400 && status !== 401 && status !== 404 ? "warn" : "info";
      write(level, "http_request", {
        method: req.method, route: `${req.baseUrl}${req.route?.path && req.route.path !== "/" ? req.route.path : ""}` || req.path,
        status, ms, ip, userId: userOf(req),
        ua: String(req.get("user-agent") || "").slice(0, 120), ...(ms >= SLOW_MS ? { slow: true } : {}),
      }, service);
    });
    next();
  });
};

export const kidsRequestLog = makeRequestLog(SERVICE, (req) => (req.kidsUser?._id ? String(req.kidsUser._id) : undefined));
