import { sendWelcome } from "../../services/kids/mail.js";
import { OAuth2Client } from "google-auth-library";

import { KIDS, KIDS_ROLES, kidsAuthConfig, kidsGoogleClientId } from "../../config/kids.js";
import KidsUser from "../../models/kids/KidsUser.js";
import KidsOtp, { OTP_PURPOSES } from "../../models/kids/KidsOtp.js";
import { hashPassword, randomToken } from "../../utils/authUtils.js";
import { klog } from "../../services/kids/logger.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { startSession } from "../../services/kids/sessionService.js";
import { googleSchema, googleCompleteSchema } from "./schemas.js";

/*
  GOOGLE SIGN-IN / SIGN-UP
  The browser gets a Google ID token and sends it here. Only what is inside the token, after Google's
  signature, audience and expiry check out, is trusted.

    known Google id              -> log in
    known email, no Google yet   -> link and log in (only when Google is authoritative for the address)
    unknown email                -> the parent confirms their details, then the account is created

  Admins always use email + password, so a Google account can never open the admin side.
*/

let client = null;

const verifyCredential = async (credential) => {
  const clientId = kidsGoogleClientId();
  if (!clientId) throw new KidsError(503, "GOOGLE_DISABLED", "Google sign-in is not available right now.");
  client ||= new OAuth2Client();

  let payload;
  try {
    payload = (await client.verifyIdToken({ idToken: credential, audience: clientId })).getPayload();
  } catch (error) {
    klog.warn("google_token_invalid", { reason: String(error.message).slice(0, 120) });
    throw new KidsError(401, "GOOGLE_TOKEN_INVALID", "Google sign-in failed. Please try again.");
  }

  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new KidsError(401, "GOOGLE_EMAIL_UNVERIFIED", "Your Google email address is not verified.");
  }

  const email = payload.email.trim().toLowerCase();
  const name = String(payload.name || email.split("@")[0]).trim().slice(0, 80);
  return {
    sub: payload.sub,
    email,
    name: name.length >= 2 ? name : "Parent",
    // Gmail and Google Workspace: Google itself runs the mailbox, so it knows who owns it today.
    authoritative: email.endsWith("@gmail.com") || Boolean(payload.hd),
  };
};

const assertCanUseGoogle = (user) => {
  if (user.role !== KIDS_ROLES.NORMAL) {
    throw new KidsError(403, "GOOGLE_NOT_ALLOWED", "This account must log in with email and password.");
  }
  if (user.status !== "active") {
    throw new KidsError(403, "ACCOUNT_BLOCKED", "This account is blocked. Please contact support.");
  }
};

const linkByEmail = async (google) => {
  const user = await KidsUser.findOne({ email: google.email }).select("+googleId");
  if (!user) return null;
  assertCanUseGoogle(user);

  if (user.googleId) {
    throw new KidsError(409, "GOOGLE_MISMATCH", "A different Google account is already linked to this email.");
  }
  if (!google.authoritative) {
    throw new KidsError(409, "GOOGLE_LINK_NOT_ALLOWED", "Please log in to this account with your email and password.");
  }

  user.googleId = google.sub;
  user.googleLinkedAt = new Date();
  await user.save();
  return user;
};

/* POST /google  { credential } */
export const googleAuth = handle(async (req, res) => {
  const { credential } = googleSchema.parse(req.body);
  const google = await verifyCredential(credential);

  let user = await KidsUser.findOne({ googleId: google.sub });
  if (user) assertCanUseGoogle(user);
  else user = await linkByEmail(google);

  if (user) {
    // Google has just proved who this is, so no emailed login code.
    klog.info("login_ok", { email: user.email, userId: String(user._id), method: "google" });
    return res.json({ success: true, needsDetails: false, ...(await startSession({ req, res, user })) });
  }

  const challengeId = randomToken(24);
  const expiresAt = new Date(Date.now() + kidsAuthConfig.otpMinutes * 60000);
  await KidsOtp.create({
    challengeId,
    purpose: OTP_PURPOSES.GOOGLE,
    email: google.email,
    signup: { name: google.name, googleId: google.sub },
    expiresAt,
  });

  klog.info("signup_started", { email: google.email, method: "google", needsDetails: true });
  res.json({ success: true, needsDetails: true, challengeId, email: google.email, name: google.name, expiresAt });
});

/* POST /google/complete  { challengeId, name, isAdult, countryCode, mobile } */
export const googleComplete = handle(async (req, res) => {
  // Validated first, so a typo does not use up the pending sign-up.
  const { challengeId, name, countryCode, mobile } = googleCompleteSchema.parse(req.body);

  // Taken atomically: it can create one account only.
  const pending = await KidsOtp.findOneAndDelete({
    challengeId, purpose: OTP_PURPOSES.GOOGLE, expiresAt: { $gt: new Date() },
  });
  if (!pending) {
    throw new KidsError(400, "CHALLENGE_EXPIRED", "Your sign-up expired. Please continue with Google again.");
  }

  let user;
  try {
    const now = new Date();
    user = await KidsUser.create({
      name,
      email: pending.email,
      countryCode,
      mobile,
      // Random and unknown to everyone. "Forgot password" sets a real one.
      passwordHash: await hashPassword(randomToken()),
      hasPassword: false,
      googleId: pending.signup.googleId,
      googleLinkedAt: now,
      emailVerifiedAt: now,
      adultConfirmedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new KidsError(409, "EMAIL_TAKEN", "An account with this email already exists. Please log in.");
    }
    throw error;
  }

  klog.info("signup_completed", { email: user.email, userId: String(user._id), method: "google", hasMobile: Boolean(user.mobile) });
  sendWelcome(user);
  res.status(201).json({ success: true, message: `Welcome to ${KIDS.name}!`, ...(await startSession({ req, res, user })) });
});
