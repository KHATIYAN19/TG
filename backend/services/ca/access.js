import { CA_STATUSES, effectiveStatus } from "../../config/ca/roles.js";
import { CaError } from "./errors.js";
import { whenIst } from "./mail.js";
import { canSignIn } from "./sessionService.js";

/* Why this account cannot sign in. Say it ONLY to someone who proved they own the account
   (right password, or a verified Google token). */
const refusal = (user) => {
  const status = effectiveStatus(user);
  if (status === CA_STATUSES.SUSPENDED) {
    return new CaError(
      403, "ACCOUNT_SUSPENDED",
      `Your account is suspended until ${whenIst(user.suspendedUntil)}. Please contact support.`,
      { suspendedUntil: user.suspendedUntil }
    );
  }
  if (status === CA_STATUSES.DELETED) {
    return new CaError(403, "ACCOUNT_DELETED", "This account has been closed. Please contact support.");
  }
  return new CaError(403, "ACCOUNT_BLOCKED", "This account is blocked. Please contact support.");
};

export const assertCanSignIn = (user) => {
  if (!canSignIn(user)) throw refusal(user);
};
