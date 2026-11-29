import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_DEFAULT_ROLE, CA_STATUSES } from "../../config/ca/roles.js";
import CaUser from "../../models/ca/CaUser.js";
import { CA_OTP_PURPOSES } from "../../models/ca/CaOtp.js";
import { hashPassword, randomToken, verifyPassword } from "../../utils/authUtils.js";
import { CaError, handle } from "../../services/ca/errors.js";
import { startChallenge, resendChallenge, verifyChallenge } from "../../services/ca/otpService.js";
import { takeAttempt, failedAttempt, clearAttempts } from "../../services/ca/loginAttempts.js";
import {
  startSession, refreshSession, endCurrentSession, endAllSessions, canSignIn,
  trustDevice, clearRefreshCookie, clearDeviceCookie,
} from "../../services/ca/sessionService.js";
import { assertCanSignIn } from "../../services/ca/access.js";
import { signInOrChallenge } from "../../services/ca/signIn.js";
import { googleClientId } from "../../services/ca/google.js";
import { signupSchema, loginSchema, challengeSchema, verifySchema, verifyLoginSchema } from "./schemas.js";

/* Public: what the frontend needs before anyone signs in. The Google client id is public by design. */
export const meta = handle(async (req, res) => {
  res.json({ success: true, productName: CA_PRODUCT.name, googleClientId: googleClientId() || null });
});

/* ==================== SIGN UP ==================== */

export const signup = handle(async (req, res) => {
  const body = signupSchema.parse(req.body);

  // Hashed before the lookup, so new and existing emails take the same time.
  const passwordHash = await hashPassword(body.password);
  const exists = Boolean(await CaUser.exists({ email: body.email }));

  const challenge = await startChallenge({
    purpose: CA_OTP_PURPOSES.SIGNUP,
    email: body.email,
    name: body.name,
    signup: {
      name: body.name,
      passwordHash,
      countryCode: body.mobile ? body.countryCode : undefined,
      mobile: body.mobile,
    },
    decoy: exists,
  });

  res.status(202).json({ success: true, message: "Check your email to continue.", ...challenge });
});

export const verifySignup = handle(async (req, res) => {
  const { challengeId, otp } = verifySchema.parse(req.body);
  const challenge = await verifyChallenge({ challengeId, purpose: CA_OTP_PURPOSES.SIGNUP, code: otp });
  const { name, passwordHash, countryCode, mobile } = challenge.signup;

  let user;
  try {
    const now = new Date();
    user = await CaUser.create({
      name, email: challenge.email, passwordHash, countryCode, mobile,
      role: CA_DEFAULT_ROLE,
      status: CA_STATUSES.ACTIVE,
      emailVerifiedAt: now,
      termsAcceptedAt: challenge.createdAt,
    });
  } catch (error) {
    if (error?.code === 11000) {
      throw new CaError(409, "EMAIL_TAKEN", "An account with this email already exists. Please log in.");
    }
    throw error;
  }

  const session = await startSession({ req, res, user });
  res.status(201).json({ success: true, message: `Welcome to ${CA_PRODUCT.name}!`, ...session });
});

export const resendSignup = handle(async (req, res) => {
  const { challengeId } = challengeSchema.parse(req.body);
  res.json({ success: true, ...(await resendChallenge({ challengeId, purpose: CA_OTP_PURPOSES.SIGNUP })) });
});

/* ==================== LOG IN ==================== */

let dummyHash = null; // keeps "unknown email" as slow as "wrong password"
const getDummyHash = () => (dummyHash ||= hashPassword(randomToken()));

export const login = handle(async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const count = await takeAttempt(email);

  const user = await CaUser.findOne({ email }).select("+passwordHash");
  const matched = await verifyPassword(password, user?.passwordHash || (await getDummyHash()));
  if (!user || !matched) throw await failedAttempt(email, count);

  await clearAttempts(email);

  // Said only to someone who knows the password.
  assertCanSignIn(user);

  res.json({ success: true, ...(await signInOrChallenge({ req, res, user })) });
});

export const verifyLogin = handle(async (req, res) => {
  const { challengeId, otp, rememberDevice } = verifyLoginSchema.parse(req.body);
  const challenge = await verifyChallenge({ challengeId, purpose: CA_OTP_PURPOSES.LOGIN, code: otp });

  const user = await CaUser.findById(challenge.user);
  // The password changed or the account was suspended / blocked after the code was sent.
  if (!canSignIn(user) || user.authVersion !== challenge.authVersion) {
    throw new CaError(400, "CHALLENGE_EXPIRED", "Please log in again.");
  }

  if (rememberDevice) await trustDevice(res, user._id);
  res.json({ success: true, ...(await startSession({ req, res, user })) });
});

export const resendLogin = handle(async (req, res) => {
  const { challengeId } = challengeSchema.parse(req.body);
  res.json({ success: true, ...(await resendChallenge({ challengeId, purpose: CA_OTP_PURPOSES.LOGIN })) });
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
  await endAllSessions(req.caUser._id);
  await CaUser.updateOne({ _id: req.caUser._id }, { $set: { trustedDevices: [] } });
  clearRefreshCookie(res);
  clearDeviceCookie(res);
  res.json({ success: true, message: "Logged out from all devices." });
});

export const me = handle(async (req, res) => {
  res.json({ success: true, user: req.caUser.toSafeObject() });
});
