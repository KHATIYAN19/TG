import crypto from "node:crypto";

import { caAuthConfig as cfg, caSecret } from "../../config/ca/auth.js";
import { CA_PRODUCT } from "../../config/ca/product.js";
import CaOtp, { CA_OTP_PURPOSES } from "../../models/ca/CaOtp.js";
import { consume, waitText, HOUR, DAY } from "../../utils/limits.js";
import { hashToken, randomToken, secureEqual } from "../../utils/authUtils.js";
import { CaError } from "./errors.js";
import { sendCaMail, otpMessage, alreadyRegisteredMessage } from "./mail.js";

const newCode = () => crypto.randomInt(100000, 1000000).toString();

const hashCode = (challengeId, code) =>
  crypto.createHmac("sha256", caSecret).update(`${challengeId}:${code}`).digest("hex");

const expiry = () => new Date(Date.now() + cfg.otpMinutes * 60000);

/* Caps emails per address so nobody can be mail-bombed and codes cannot be farmed for guessing.
   Counted for decoys too, so the limit itself reveals nothing. Fails closed. */
const spendEmailQuota = async (purpose, email) => {
  const id = `${purpose}:${hashToken(email)}`;
  for (const [window, limit, seconds] of [["h", cfg.otpPerEmailHour, HOUR], ["d", cfg.otpPerEmailDay, DAY]]) {
    let result;
    try {
      result = await consume(`tt:${CA_PRODUCT.slug}:otp-email:${window}:${id}`, limit, seconds);
    } catch (error) {
      console.error("[ca] otp quota:", error.message);
      throw new CaError(503, "SERVICE_UNAVAILABLE", "Service temporarily unavailable. Please try again.");
    }
    if (!result.allowed) {
      throw new CaError(429, "OTP_LIMIT", `Too many codes requested for this email. Please try again in ${waitText(result.ttl)}.`, {
        retryAfter: result.ttl,
      });
    }
  }
};

/* What goes in the inbox for this challenge (nothing, for a silent decoy). */
const deliver = async (challenge, code) => {
  if (code) {
    await sendCaMail(challenge.email, otpMessage({ purpose: challenge.purpose, name: challenge.name, code }), `code=${code}`);
  } else if (challenge.purpose === CA_OTP_PURPOSES.SIGNUP) {
    await sendCaMail(challenge.email, alreadyRegisteredMessage());
  }
};

const publicChallenge = (challenge) => ({
  challengeId: challenge.challengeId,
  expiresAt: challenge.expiresAt,
  resendAfter: cfg.otpResendCooldownSeconds,
});

const mailFailed = () => new CaError(503, "MAIL_FAILED", "We could not send the email. Please try again.");

/*
  Create a challenge and email its code.
    decoy         never verifiable (see CaOtp)
    hideDelivery  swallow mail errors: used where an error would reveal that the account exists
*/
export const startChallenge = async ({ purpose, email, user = null, name, signup, decoy = false, hideDelivery = false }) => {
  await spendEmailQuota(purpose, email);

  const challengeId = randomToken(24);
  const code = decoy ? null : newCode();

  const challenge = await CaOtp.create({
    challengeId,
    purpose,
    email,
    name,
    user: user?._id || null,
    authVersion: user?.authVersion || 0,
    signup,
    codeHash: code ? hashCode(challengeId, code) : null,
    expiresAt: expiry(),
  });

  try {
    await deliver(challenge, code);
  } catch (error) {
    console.error("[ca] code email failed:", error.message);
    if (!hideDelivery) {
      await CaOtp.deleteOne({ _id: challenge._id });
      throw mailFailed();
    }
  }

  return publicChallenge(challenge);
};

const expired = () => new CaError(400, "CHALLENGE_EXPIRED", "This code has expired. Please start again.");

/* A new code for the same challenge. The wrong-attempt count is NOT reset. */
export const resendChallenge = async ({ challengeId, purpose }) => {
  const filter = { challengeId, purpose, expiresAt: { $gt: new Date() } };
  const current = await CaOtp.findOne(filter);
  if (!current || current.attempts >= cfg.otpMaxAttempts) throw expired();

  if (current.sends >= cfg.otpMaxSends) {
    throw new CaError(429, "RESEND_LIMIT", "No more resends for this request. Please start again.");
  }

  const wait = Math.ceil((current.lastSentAt.getTime() + cfg.otpResendCooldownSeconds * 1000 - Date.now()) / 1000);
  if (wait > 0) {
    throw new CaError(429, "RESEND_COOLDOWN", `Please wait ${waitText(wait)} before asking for another code.`, { retryAfter: wait });
  }

  await spendEmailQuota(purpose, current.email);

  const code = current.codeHash ? newCode() : null;

  // Conditional on the send count, so parallel clicks produce only one email.
  const challenge = await CaOtp.findOneAndUpdate(
    { ...filter, sends: current.sends },
    {
      $inc: { sends: 1 },
      $set: { lastSentAt: new Date(), expiresAt: expiry(), ...(code ? { codeHash: hashCode(challengeId, code) } : {}) },
    },
    { new: true }
  );
  if (!challenge) throw new CaError(429, "RESEND_COOLDOWN", "A code was just sent. Please check your email.");

  try {
    await deliver(challenge, code);
  } catch (error) {
    console.error("[ca] code email failed:", error.message);
    // A reset hides mail errors, like its first send.
    if (purpose !== CA_OTP_PURPOSES.RESET) throw mailFailed();
  }

  return publicChallenge(challenge);
};

/*
  Check a code. The attempt is counted BEFORE comparing (parallel guesses cannot exceed the limit)
  and a correct code is consumed atomically, so it works exactly once.
*/
export const verifyChallenge = async ({ challengeId, purpose, code }) => {
  const challenge = await CaOtp.findOneAndUpdate(
    { challengeId, purpose, expiresAt: { $gt: new Date() }, attempts: { $lt: cfg.otpMaxAttempts } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!challenge) throw expired();

  if (!challenge.codeHash || !secureEqual(challenge.codeHash, hashCode(challengeId, code))) {
    const attemptsLeft = cfg.otpMaxAttempts - challenge.attempts;
    throw new CaError(
      400,
      "INVALID_OTP",
      attemptsLeft > 0
        ? `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? "" : "s"} left.`
        : "Incorrect code. No attempts left, please start again.",
      { attemptsLeft }
    );
  }

  const consumed = await CaOtp.findOneAndDelete({ _id: challenge._id, codeHash: challenge.codeHash });
  if (!consumed) throw expired();
  return consumed;
};
