import crypto from "node:crypto";

import { kidsAuthConfig as cfg, kidsSecret } from "../../config/kids.js";
import KidsOtp from "../../models/kids/KidsOtp.js";
import { consume, waitText, HOUR, DAY } from "../../utils/limits.js";
import { hashToken, randomToken, secureEqual } from "../../utils/authUtils.js";
import { KidsError } from "./errors.js";
import { errorFields, klog } from "./logger.js";
import { sendKidsMail, otpMessage, alreadyRegisteredMessage } from "./mail.js";

const newCode = () => crypto.randomInt(100000, 1000000).toString();

const hashCode = (challengeId, code) =>
  crypto.createHmac("sha256", kidsSecret).update(`${challengeId}:${code}`).digest("hex");

const expiry = () => new Date(Date.now() + cfg.otpMinutes * 60000);

/* Caps emails per address so nobody can be mail-bombed and codes cannot be farmed for guessing.
   Counted for decoys too, so the limit itself reveals nothing. Fails closed. */
const spendEmailQuota = async (purpose, email) => {
  const id = `${purpose}:${hashToken(email)}`;
  for (const [window, limit, seconds] of [["h", cfg.otpPerEmailHour, HOUR], ["d", cfg.otpPerEmailDay, DAY]]) {
    let result;
    try {
      result = await consume(`tt:kids:otp-email:${window}:${id}`, limit, seconds);
    } catch (error) {
      console.error("[kids] otp quota:", error.message);
      klog.error("otp_quota_unavailable", { purpose, email, ...errorFields(error) });
      throw new KidsError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable. Please try again.");
    }
    if (!result.allowed) {
      klog.warn("otp_rate_limited", { purpose, email, window: window === "h" ? "hour" : "day", limit, waitSeconds: result.ttl });
      throw new KidsError(429, "OTP_LIMIT", `Too many codes requested for this email. Please try again in ${waitText(result.ttl)}.`, {
        retryAfter: result.ttl,
      });
    }
  }
};

/* What goes in the inbox for this challenge (nothing, for a silent decoy). */
const deliver = async (challenge, code, name, { resend = false } = {}) => {
  const base = { purpose: challenge.purpose, email: challenge.email, challenge: challenge.challengeId.slice(0, 8), sends: challenge.sends, resend };
  const started = Date.now();
  try {
    if (code) {
      await sendKidsMail(challenge.email, otpMessage({ purpose: challenge.purpose, name, code }), `code=${code}`);
      klog.info("otp_mail_sent", { ...base, ms: Date.now() - started });
    } else if (challenge.purpose === "signup") {
      await sendKidsMail(challenge.email, alreadyRegisteredMessage());
      klog.info("otp_mail_sent", { ...base, notice: "already_registered", ms: Date.now() - started });
    } else {
      // A decoy (an address with no account): nothing is sent, and that is kept here for whoever asks "where is my code?".
      klog.info("otp_not_sent", { ...base, reason: "no_account" });
    }
  } catch (error) {
    klog.error("otp_mail_failed", { ...base, ms: Date.now() - started, ...errorFields(error) });
    throw error;
  }
};

const publicChallenge = (challenge) => ({
  challengeId: challenge.challengeId,
  expiresAt: challenge.expiresAt,
  resendAfter: cfg.otpResendCooldownSeconds,
});

/*
  Create a challenge and email its code.
    decoy         never verifiable (see KidsOtp)
    hideDelivery  swallow mail errors: used where an error would reveal that the account exists
*/
export const startChallenge = async ({ purpose, email, user = null, name, signup, decoy = false, hideDelivery = false }) => {
  await spendEmailQuota(purpose, email);

  const challengeId = randomToken(24);
  const code = decoy ? null : newCode();

  const challenge = await KidsOtp.create({
    challengeId,
    purpose,
    email,
    user: user?._id || null,
    authVersion: user?.authVersion || 0,
    signup,
    codeHash: code ? hashCode(challengeId, code) : null,
    expiresAt: expiry(),
  });

  klog.info("otp_created", { purpose, email, challenge: challengeId.slice(0, 8), decoy });
  try {
    await deliver(challenge, code, name);
  } catch (error) {
    console.error("[kids] code email failed:", error.message);
    if (!hideDelivery) {
      await KidsOtp.deleteOne({ _id: challenge._id });
      throw new KidsError(503, "MAIL_FAILED", "We could not send the email. Please try again.");
    }
  }

  return publicChallenge(challenge);
};

const expired = () => new KidsError(400, "CHALLENGE_EXPIRED", "This code has expired. Please start again.");

/* A new code for the same challenge. Wrong-attempt count is NOT reset. */
export const resendChallenge = async ({ challengeId, purpose }) => {
  const filter = { challengeId, purpose, expiresAt: { $gt: new Date() } };
  const current = await KidsOtp.findOne(filter);
  if (!current || current.attempts >= cfg.otpMaxAttempts) {
    klog.warn("otp_resend_refused", { purpose, challenge: String(challengeId).slice(0, 8), reason: current ? "too_many_wrong_codes" : "expired_or_unknown" });
    throw expired();
  }

  if (current.sends >= cfg.otpMaxSends) {
    klog.warn("otp_resend_refused", { purpose, email: current.email, challenge: String(challengeId).slice(0, 8), reason: "resend_limit", sends: current.sends });
    throw new KidsError(429, "RESEND_LIMIT", "No more resends for this request. Please start again.");
  }

  const wait = Math.ceil((current.lastSentAt.getTime() + cfg.otpResendCooldownSeconds * 1000 - Date.now()) / 1000);
  if (wait > 0) {
    klog.info("otp_resend_refused", { purpose, email: current.email, challenge: String(challengeId).slice(0, 8), reason: "cooldown", waitSeconds: wait });
    throw new KidsError(429, "RESEND_COOLDOWN", `Please wait ${waitText(wait)} before asking for another code.`, { retryAfter: wait });
  }

  await spendEmailQuota(purpose, current.email);

  const code = current.codeHash ? newCode() : null;

  // Conditional on the send count, so parallel clicks produce only one email.
  const challenge = await KidsOtp.findOneAndUpdate(
    { ...filter, sends: current.sends },
    {
      $inc: { sends: 1 },
      $set: { lastSentAt: new Date(), expiresAt: expiry(), ...(code ? { codeHash: hashCode(challengeId, code) } : {}) },
    },
    { new: true }
  );
  if (!challenge) throw new KidsError(429, "RESEND_COOLDOWN", "A code was just sent. Please check your email.");

  // A reset for a real account hides mail errors, like the first send.
  try {
    await deliver(challenge, code, challenge.signup?.name, { resend: true });
  } catch (error) {
    console.error("[kids] code email failed:", error.message);
    if (purpose !== "reset") throw new KidsError(503, "MAIL_FAILED", "We could not send the email. Please try again.");
  }

  return publicChallenge(challenge);
};

/*
  Check a code. The attempt is counted BEFORE comparing (parallel guesses cannot exceed the limit)
  and a correct code is consumed atomically, so it works exactly once.
*/
export const verifyChallenge = async ({ challengeId, purpose, code }) => {
  const challenge = await KidsOtp.findOneAndUpdate(
    { challengeId, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: cfg.otpMaxAttempts } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!challenge) {
    klog.warn("otp_verify_expired", { purpose, challenge: String(challengeId).slice(0, 8) });
    throw expired();
  }

  if (!challenge.codeHash || !secureEqual(challenge.codeHash, hashCode(challengeId, code))) {
    const attemptsLeft = cfg.otpMaxAttempts - challenge.attempts;
    klog.warn("otp_verify_failed", { purpose, email: challenge.email, challenge: String(challengeId).slice(0, 8), attempt: challenge.attempts, attemptsLeft, decoy: !challenge.codeHash });
    throw new KidsError(
      400,
      "INVALID_OTP",
      attemptsLeft > 0
        ? `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} left.`
        : "Incorrect code. No attempts left, please start again.",
      { attemptsLeft }
    );
  }

  const consumed = await KidsOtp.findOneAndDelete({ _id: challenge._id, codeHash: challenge.codeHash });
  if (!consumed) throw expired();
  klog.info("otp_verified", { purpose, email: challenge.email, challenge: String(challengeId).slice(0, 8), attempts: challenge.attempts, sends: challenge.sends });
  return consumed;
};
