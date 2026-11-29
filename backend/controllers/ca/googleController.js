/*
  GOOGLE SIGN-IN / SIGN-UP for CA. Google and email + password are two ways into the SAME account:

    POST /auth/google            { credential }
      known Google id            -> sign in
      known email, no Google yet -> link Google to that account, sign in
      new person                 -> { needsProfile, signupToken, email, name }
    POST /auth/google/complete   { signupToken, name, countryCode, mobile, acceptTerms }
      creates the account (default role) and signs in

  A role with allowGoogle: false (admin) can never use this. A Google-created account gets a random
  password nobody knows; "Forgot password" sets a real one, and then both ways work.
*/
import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_DEFAULT_ROLE, CA_STATUSES, getRole } from "../../config/ca/roles.js";
import CaUser from "../../models/ca/CaUser.js";
import { hashPassword, randomToken } from "../../utils/authUtils.js";
import { CaError, handle } from "../../services/ca/errors.js";
import { startSession } from "../../services/ca/sessionService.js";
import { assertCanSignIn } from "../../services/ca/access.js";
import { signInOrChallenge } from "../../services/ca/signIn.js";
import {
  PENDING_SECONDS, verifyGoogleCredential, savePendingSignup, readPendingSignup, claimPendingSignup,
} from "../../services/ca/google.js";
import { googleSchema, googleCompleteSchema } from "./schemas.js";

const assertMayUseGoogle = (user) => {
  assertCanSignIn(user);
  if (!getRole(user.role).allowGoogle) {
    throw new CaError(403, "GOOGLE_NOT_ALLOWED", "Please log in with your email and password.");
  }
};

const mismatch = () =>
  new CaError(409, "GOOGLE_MISMATCH", "A different Google account is already linked. Please log in with your password.");

const linkByEmail = async (google) => {
  const user = await CaUser.findOne({ email: google.email });
  if (!user) return null;

  assertMayUseGoogle(user);
  if (user.googleId) throw mismatch(); // linked to another Google id, or we would have found it by id
  if (!google.ownsMailbox) {
    throw new CaError(403, "GOOGLE_LINK_UNSAFE", "An account with this email exists. Please log in with your password.");
  }

  try {
    const result = await CaUser.updateOne(
      { _id: user._id, googleId: null },
      { $set: { googleId: google.sub, googleLinkedAt: new Date() } }
    );
    if (!result.modifiedCount) throw mismatch();
  } catch (error) {
    if (error?.code === 11000) throw mismatch();
    throw error;
  }

  user.googleId = google.sub;
  return user;
};

export const googleAuth = handle(async (req, res) => {
  const { credential } = googleSchema.parse(req.body);
  const google = await verifyGoogleCredential(credential);

  let user = await CaUser.findOne({ googleId: google.sub });
  if (user) assertMayUseGoogle(user);
  else user = await linkByEmail(google);

  if (user) {
    return res.json({ success: true, needsProfile: false, ...(await signInOrChallenge({ req, res, user })) });
  }

  const signupToken = await savePendingSignup(google);
  res.json({
    success: true,
    needsProfile: true,
    signupToken,
    email: google.email,
    name: google.name,
    expiresAt: new Date(Date.now() + PENDING_SECONDS * 1000),
  });
});

const signupExpired = () =>
  new CaError(410, "SIGNUP_EXPIRED", "Your sign-up session expired. Please continue with Google again.");
const accountExists = () =>
  new CaError(409, "ACCOUNT_EXISTS", "An account with this email already exists. Please log in.");

export const googleComplete = handle(async (req, res) => {
  // Validated first, so a typing mistake does not use up the signup token.
  const { signupToken, name, countryCode, mobile } = googleCompleteSchema.parse(req.body);

  const pending = await readPendingSignup(signupToken);
  if (!pending) throw signupExpired();
  if (await CaUser.exists({ email: pending.email })) throw accountExists();
  if (!(await claimPendingSignup(signupToken))) throw signupExpired();

  let user;
  try {
    const now = new Date();
    user = await CaUser.create({
      name,
      email: pending.email, // from the verified Google token, never from this request
      countryCode,
      mobile,
      passwordHash: await hashPassword(randomToken()),
      role: CA_DEFAULT_ROLE,
      status: CA_STATUSES.ACTIVE,
      signupMethod: "google",
      googleId: pending.sub,
      googleLinkedAt: now,
      emailVerifiedAt: now,
      termsAcceptedAt: now,
    });
  } catch (error) {
    if (error?.code === 11000) throw accountExists();
    throw error;
  }

  res.status(201).json({
    success: true,
    message: `Welcome to ${CA_PRODUCT.name}!`,
    ...(await startSession({ req, res, user })),
  });
});
