import { errorFields, klog } from "./logger.js";

export class KidsError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "KidsError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const sendError = (res, error) => {
  if (error instanceof KidsError) {
    // 5xx are our fault or a service's: errors. The rest are the person's mistake: kept so a support question can be traced.
    if (error.status >= 500) klog.error("request_failed", { code: error.code, status: error.status, message: error.message, path: res.req?.originalUrl?.split("?")[0] });
    else if (error.status !== 401 && error.status !== 404) klog.warn("request_refused", { code: error.code, status: error.status, message: error.message, path: res.req?.originalUrl?.split("?")[0] });
    if (error.extra.retryAfter) res.set("Retry-After", String(error.extra.retryAfter));
    return res.status(error.status).json({ success: false, code: error.code, message: error.message, ...error.extra });
  }

  if (error?.name === "ZodError") {
    return res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: error.issues?.[0]?.message || "Invalid request",
      issues: error.issues?.map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }

  // Someone else saved the same record in between.
  if (error?.name === "VersionError") {
    return res.status(409).json({ success: false, code: "VERSION_CONFLICT", message: "This was changed by someone else. Reload and try again." });
  }

  // A unique value (slug, ISBN, SKU) is already taken.
  if (error?.code === 11000) {
    const field = Object.keys(error.keyPattern || {})[0] || "value";
    const label = field.endsWith("sku") ? "SKU" : field === "isbn13" ? "ISBN-13" : field;
    return res.status(409).json({ success: false, code: "DUPLICATE", message: `That ${label} is already used.`, issues: [{ path: field, message: "Already used" }] });
  }

  if (error?.name === "ValidationError") {
    const issues = Object.values(error.errors || {}).map((e) => ({ path: e.path, message: e.message }));
    return res.status(400).json({ success: false, code: "VALIDATION_ERROR", message: issues[0]?.message || "Invalid request", issues });
  }

  if (error?.name === "StorageError") {
    return res.status(error.status).json({ success: false, code: error.code, message: error.message });
  }

  if (error?.name === "CastError") {
    return res.status(400).json({ success: false, code: "INVALID_ID", message: "Invalid identifier" });
  }

  console.error("[kids]", error);
  klog.error("request_crashed", { ...errorFields(error), path: res.req?.originalUrl?.split("?")[0], method: res.req?.method });
  return res.status(500).json({ success: false, code: "SERVER_ERROR", message: "Something went wrong. Please try again." });
};

/* Wrap async handlers so every failure becomes a JSON answer. */
export const handle = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (error) {
    sendError(res, error);
  }
};
