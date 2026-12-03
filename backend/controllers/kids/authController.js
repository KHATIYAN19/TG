import { sendWelcome } from "../../services/kids/mail.js";
import { KIDS, kidsNeedsLoginOtp } from "../../config/kids.js";
import KidsUser from "../../models/kids/KidsUser.js";
import { OTP_PURPOSES } from "../../models/kids/KidsOtp.js";
import { hashPassword, randomToken, verifyPassword } from "../../utils/authUtils.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { klog } from "../../services/kids/logger.js";
import { startChallenge, resendChallenge, verifyChallenge } from "../../services/kids/otpService.js";
import { takeAttempt, failedAttempt, clearAttempts } from "../../services/kids/loginAttempts.js";
import {
  startSession, refreshSession, endCurrentSession, endAllSessions,
  isTrustedDevice, trustDevice, clearRefreshCookie, clearDeviceCookie,
} from "../../services/kids/sessionService.js";
import { mobileSchema, signupSchema, loginSchema, challengeSchema, verifySchema, verifyLoginSchema } from "./schemas.js";

/* ==================== SIGN UP ==================== */

export const signup = handle(async (req, res) => {
  const body = signupSchema.parse(req.body);

  // Hashed before the lookup, so new and existing emails take the same time.
  const passwordHash = await hashPassword(body.password);
  const exists = Boolean(await KidsUser.exists({ email: body.email }));
  // The start of the sign-up funnel: later steps carry the same `who`, so a person who stops half way can be found.
  klog.info("signup_started", { email: body.email, countryCode: body.countryCode, hasMobile: Boolean(body.mobile), existingAccount: exists });

  const challenge = await startChallenge({
    purpose: OTP_PURPOSES.SIGNUP,
    email: body.email,
    name: body.name,
    signup: { name: body.name, passwordHash, countryCode: body.countryCode, mobile: body.mobile },
    decoy: exists,
  });

  res.status(202).json({ success: true, message: "Check your email to continue.", ...challenge });
});

export const verifySignup = handle(async (req, res) => {
  const { challengeId, otp } = verifySchema.parse(req.body);
  const challenge = await verifyChallenge({ challengeId, purpose: OTP_PURPOSES.SIGNUP, code: otp });
  const { name, passwordHash, countryCode, mobile } = challenge.signup;

  let user;
  try {
    const now = new Date();
    user = await KidsUser.create({
      name, email: challenge.email, passwordHash, countryCode, mobile,
      emailVerifiedAt: now, adultConfirmedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) {
      klog.warn("signup_duplicate", { email: challenge.email });
      throw new KidsError(409, "EMAIL_TAKEN", "An account with this email already exists. Please log in.");
    }
    throw error;
  }

  const session = await startSession({ req, res, user });
  klog.info("signup_completed", { email: user.email, userId: String(user._id), hasMobile: Boolean(user.mobile) });
  sendWelcome(user);
  res.status(201).json({ success: true, message: `Welcome to ${KIDS.name}!`, ...session });
});

export const resendSignup = handle(async (req, res) => {
  const { challengeId } = challengeSchema.parse(req.body);
  res.json({ success: true, ...(await resendChallenge({ challengeId, purpose: OTP_PURPOSES.SIGNUP })) });
});

/* ==================== LOG IN ==================== */

let dummyHash = null; // keeps "unknown email" as slow as "wrong password"
const getDummyHash = () => (dummyHash ||= hashPassword(randomToken()));

export const login = handle(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const count = await takeAttempt(email);

  const user = await KidsUser.findOne({ email }).select("+passwordHash");
  const matched = await verifyPassword(password, user?.passwordHash || (await getDummyHash()));
  if (!user || !matched) {
    klog.warn("login_failed", { email, reason: user ? "wrong_password" : "unknown_email", attempt: count });
    throw await failedAttempt(email, count);
  }

  await clearAttempts(email);

  // Said only to someone who knows the password.
  if (user.status !== "active") {
    klog.warn("login_blocked_account", { email, userId: String(user._id), status: user.status });
    throw new KidsError(403, "ACCOUNT_BLOCKED", "This account is blocked. Please contact support.");
  }

  if (kidsNeedsLoginOtp(user.role) && !(await isTrustedDevice(req, user._id))) {
    klog.info("login_code_required", { email, userId: String(user._id), role: user.role });
    const challenge = await startChallenge({ purpose: OTP_PURPOSES.LOGIN, email, user, name: user.name });
    return res.json({ success: true, requiresOtp: true, message: "We emailed you a login code.", ...challenge });
  }

  const session = await startSession({ req, res, user });
  klog.info("login_ok", { email, userId: String(user._id), method: "password" });
  res.json({ success: true, requiresOtp: false, ...session });
});

export const verifyLogin = handle(async (req, res) => {
  const { challengeId, otp, rememberDevice } = verifyLoginSchema.parse(req.body);
  const challenge = await verifyChallenge({ challengeId, purpose: OTP_PURPOSES.LOGIN, code: otp });

  const user = await KidsUser.findById(challenge.user);
  // The password changed or the account was blocked after the code was sent.
  if (!user || user.status !== "active" || user.authVersion !== challenge.authVersion) {
    throw new KidsError(400, "CHALLENGE_EXPIRED", "Please log in again.");
  }

  if (rememberDevice) await trustDevice(res, user._id);
  const session = await startSession({ req, res, user });
  klog.info("login_ok", { email: user.email, userId: String(user._id), method: "password+code", rememberDevice: Boolean(rememberDevice) });
  res.json({ success: true, ...session });
});

export const resendLogin = handle(async (req, res) => {
  const { challengeId } = challengeSchema.parse(req.body);
  res.json({ success: true, ...(await resendChallenge({ challengeId, purpose: OTP_PURPOSES.LOGIN })) });
});

/* ==================== SESSION ==================== */

export const refresh = handle(async (req, res) => {
  res.json({ success: true, ...(await refreshSession({ req, res })) });
});

export const logout = handle(async (req, res) => {
  await endCurrentSession({ req, res });
  res.json({ success: true, message: "Logged out." });
});

export const logoutAll = handle(async (req, res) => {
  await endAllSessions(req.kidsUser._id);
  await KidsUser.updateOne({ _id: req.kidsUser._id }, { $set: { trustedDevices: [] } });
  clearRefreshCookie(res);
  clearDeviceCookie(res);
  res.json({ success: true, message: "Logged out from all devices." });
});

/* Saves the mobile number for someone who signed in without one (older accounts, Google sign-in). */
export const setMobile = handle(async (req, res) => {
  const { countryCode, mobile } = mobileSchema.parse(req.body);
  req.kidsUser.countryCode = countryCode;
  req.kidsUser.mobile = mobile;
  await req.kidsUser.save();
  res.json({ success: true, user: req.kidsUser.toSafeObject() });
});

export const me = handle(async (req, res) => {
  res.json({ success: true, user: req.kidsUser.toSafeObject() });
});
