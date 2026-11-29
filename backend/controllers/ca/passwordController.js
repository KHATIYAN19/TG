import CaUser from "../../models/ca/CaUser.js";
import CaOtp, { CA_OTP_PURPOSES } from "../../models/ca/CaOtp.js";
import { hashPassword, verifyPassword } from "../../utils/authUtils.js";
import { envInt } from "../../utils/limits.js";
import { CaError, handle } from "../../services/ca/errors.js";
import { startChallenge, resendChallenge, verifyChallenge } from "../../services/ca/otpService.js";
import { takeAttempt, failedAttempt, clearAttempts } from "../../services/ca/loginAttempts.js";
import {
  startSession, endAllSessions, canSignIn, clearRefreshCookie, clearDeviceCookie,
} from "../../services/ca/sessionService.js";
import { forgotSchema, challengeSchema, resetSchema, changePasswordSchema } from "./schemas.js";

/* Real accounts send an email and unknown ones do not. Answering no sooner than this floor
   hides that difference in response time. */
const withMinimumTime = async (work) => {
  const floor = new Promise((resolve) => setTimeout(resolve, envInt("CA_MIN_RESPONSE_MS", 2000)));
  const [result] = await Promise.allSettled([work(), floor]);
  if (result.status === "rejected") throw result.reason;
  return result.value;
};

/* Save a new password and cut off everything tied to the old one. */
const applyNewPassword = async (userId, password, extra = {}) => {
  const user = await CaUser.findByIdAndUpdate(
    userId,
    {
      $set: { passwordHash: await hashPassword(password), passwordChangedAt: new Date(), trustedDevices: [], ...extra },
      $inc: { authVersion: 1 },
    },
    { new: true }
  );
  await endAllSessions(userId);
  await CaOtp.deleteMany({ email: user.email, purpose: { $in: [CA_OTP_PURPOSES.LOGIN, CA_OTP_PURPOSES.RESET] } });
  await clearAttempts(user.email);
  return user;
};

/* ==================== FORGOT / RESET ==================== */

export const forgotPassword = handle(async (req, res) => {
  const { email } = forgotSchema.parse(req.body);

  const challenge = await withMinimumTime(async () => {
    const found = await CaUser.findOne({ email });
    const user = canSignIn(found) ? found : null; // blocked accounts may not reset
    return startChallenge({
      purpose: CA_OTP_PURPOSES.RESET, email, user, name: user?.name, decoy: !user, hideDelivery: true,
    });
  });

  res.json({ success: true, message: "If an account exists for this email, we have sent a reset code.", ...challenge });
});

export const resendReset = handle(async (req, res) => {
  const { challengeId } = challengeSchema.parse(req.body);
  const challenge = await withMinimumTime(() => resendChallenge({ challengeId, purpose: CA_OTP_PURPOSES.RESET }));
  res.json({ success: true, ...challenge });
});

export const resetPassword = handle(async (req, res) => {
  // The new password is validated first, so a weak one does not use up the code.
  const { challengeId, otp, password } = resetSchema.parse(req.body);
  const challenge = await verifyChallenge({ challengeId, purpose: CA_OTP_PURPOSES.RESET, code: otp });

  const user = await CaUser.findById(challenge.user);
  if (!canSignIn(user) || user.authVersion !== challenge.authVersion) {
    throw new CaError(400, "CHALLENGE_EXPIRED", "This code has expired. Please start again.");
  }

  await applyNewPassword(user._id, password, { emailVerifiedAt: user.emailVerifiedAt || new Date() });
  clearRefreshCookie(res);
  clearDeviceCookie(res);

  res.json({ success: true, message: "Password updated. Please log in with your new password." });
});

/* ==================== CHANGE (signed in) ==================== */

export const changePassword = handle(async (req, res) => {
  const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
  const { email, _id } = req.caUser;

  // Same lock as login: a stolen access token cannot be used to guess the password.
  const count = await takeAttempt(email);
  const { passwordHash } = await CaUser.findById(_id).select("+passwordHash");
  if (!(await verifyPassword(currentPassword, passwordHash))) {
    throw await failedAttempt(email, count, "WRONG_PASSWORD", "Your current password is incorrect.");
  }

  const user = await applyNewPassword(_id, newPassword);
  clearDeviceCookie(res);

  // Every other device is signed out; this one gets a fresh session.
  const session = await startSession({ req, res, user });
  res.json({ success: true, message: "Password changed. Other devices have been logged out.", ...session });
});
