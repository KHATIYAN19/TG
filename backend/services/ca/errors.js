export class CaError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "CaError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

/* Every error answer has the same shape: { success: false, code, message, ... } */
export const sendError = (res, error) => {
  if (error instanceof CaError) {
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

  if (error?.name === "CastError") {
    return res.status(400).json({ success: false, code: "INVALID_ID", message: "Invalid identifier" });
  }

  console.error("[ca]", error);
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
