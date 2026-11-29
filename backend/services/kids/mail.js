/* Sending account emails. How they look: emails/account.js and emails/kit.js. */
import { kidsMailFrom, kidsSupportEmail } from "../../config/kids.js";
import { deliverMail } from "../../utils/MailSender.js";
import { passwordChangedMessage, welcomeMessage } from "./emails/account.js";

export { otpMessage, alreadyRegisteredMessage } from "./emails/account.js";

export const sendKidsMail = async (to, { subject, text, html }, devNote = "") => {
  // Local development only: print instead of sending.
  if (process.env.NODE_ENV !== "production" && process.env.KIDS_DEV_LOG_OTP === "true") {
    console.log(`[kids dev mail] to=${to} subject="${subject}" ${devNote}`);
    return;
  }
  // Codes are sent directly, never through the background queue.
  await deliverMail(to, subject, text, html, { from: kidsMailFrom(), ...(kidsSupportEmail() ? { replyTo: kidsSupportEmail() } : {}) });
};

/* Notices the person doesn't wait for. A mail problem must never undo what they just did. */
const notify = (user, message) => {
  sendKidsMail(user.email, message({ name: user.name })).catch((error) => console.error("[kids] notice email failed:", error.message));
};
export const sendWelcome = (user) => notify(user, welcomeMessage);
export const sendPasswordChanged = (user) => notify(user, passwordChangedMessage);
