import { kidsAuthConfig as cfg } from "../../config/kids.js";
import redis from "../../utils/redis.js";
import { waitText } from "../../utils/limits.js";
import { hashToken } from "../../utils/authUtils.js";
import { KidsError } from "./errors.js";

/*
  Wrong-password lock, keyed by a hash of the email WHETHER OR NOT an account exists, so known and
  unknown emails behave identically. A try is counted before the password is checked, so parallel
  guesses cannot slip past the limit. Fails closed when Redis is down.
*/
const key = (email) => `tt:kids:login-fail:${hashToken(email)}`;
const lockSeconds = () => cfg.loginLockMinutes * 60;

const guard = async (fn) => {
  try {
    return await fn();
  } catch (error) {
    console.error("[kids] login attempts:", error.message);
    throw new KidsError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable. Please try again.");
  }
};

const locked = (retryAfter) =>
  new KidsError(
    429,
    "ACCOUNT_LOCKED",
    `Too many wrong passwords. Try again in ${waitText(retryAfter)}, or reset your password.`,
    { retryAfter }
  );

export const takeAttempt = async (email) => {
  const { count, ttl } = await guard(async () => {
    const k = key(email);
    const count = await redis.incr(k);
    if (count === 1) await redis.expire(k, lockSeconds());
    return { count, ttl: count > cfg.maxLoginAttempts ? await redis.ttl(k) : 0 };
  });
  if (count > cfg.maxLoginAttempts) throw locked(ttl > 0 ? ttl : lockSeconds());
  return count;
};

/* The password was wrong: build the error for this try. */
export const failedAttempt = async (email, count, code = "INVALID_CREDENTIALS", message = "Incorrect email or password.") => {
  const attemptsLeft = cfg.maxLoginAttempts - count;
  if (attemptsLeft <= 0) {
    await guard(() => redis.expire(key(email), lockSeconds()));
    return locked(lockSeconds());
  }
  const warning = attemptsLeft <= 2 ? ` ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} left before a temporary lock.` : "";
  return new KidsError(code === "INVALID_CREDENTIALS" ? 401 : 400, code, `${message}${warning}`, { attemptsLeft });
};

export const clearAttempts = (email) => guard(() => redis.del(key(email)));
