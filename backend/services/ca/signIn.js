import { caNeedsLoginOtp } from "../../config/ca/auth.js";
import { CA_OTP_PURPOSES } from "../../models/ca/CaOtp.js";
import { startChallenge } from "./otpService.js";
import { startSession, isTrustedDevice } from "./sessionService.js";

/* The identity is proven (password or Google). Either sign in, or ask for the emailed code first. */
export const signInOrChallenge = async ({ req, res, user }) => {
  if (caNeedsLoginOtp(user.role) && !(await isTrustedDevice(req, user._id))) {
    const challenge = await startChallenge({
      purpose: CA_OTP_PURPOSES.LOGIN, email: user.email, user, name: user.name,
    });
    return { requiresOtp: true, message: "We emailed you a login code.", email: user.email, ...challenge };
  }
  return { requiresOtp: false, ...(await startSession({ req, res, user })) };
};
