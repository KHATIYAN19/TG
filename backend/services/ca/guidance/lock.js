import redis from "../../../utils/redis.js";
import { randomToken } from "../../../utils/authUtils.js";
import { CA_PRODUCT } from "../../../config/ca/product.js";
import { CaError } from "../errors.js";

const unavailable = () => new CaError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable. Please try again.");

/*
  One change at a time per name. Used per host (so two requests cannot both pass the "no overlapping
  time" check) and per session (so two students cannot both take the last seat).
  `waitMs` retries for a moment instead of answering BUSY at once.
*/
export const withLock = async (name, work, { seconds = 15, waitMs = 0 } = {}) => {
  const key = `tt:${CA_PRODUCT.slug}:lock:${name}`;
  const token = randomToken(8);
  const deadline = Date.now() + waitMs;
  for (;;) {
    let got;
    try {
      got = await redis.set(key, token, { nx: true, ex: seconds });
    } catch (error) {
      console.error("[ca] lock:", error.message);
      throw unavailable();
    }
    if (got) break;
    if (Date.now() >= deadline) throw new CaError(409, "BUSY", "Another change is being saved. Please try again.");
    await new Promise((resolve) => setTimeout(resolve, 60 + Math.random() * 90));
  }

  try {
    return await work();
  } finally {
    await redis.del(key).catch((error) => console.error("[ca] unlock:", error.message));
  }
};

export const withHostLock = (hostId, work, options) => withLock(`host:${hostId}`, work, options);
