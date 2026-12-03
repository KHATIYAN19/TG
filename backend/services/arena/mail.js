import sendMail, { deliverMail } from "../../utils/MailSender.js";
import { unsubscribeUrl } from "../campaign/render.js";
import { memoriesOtpEmail } from "../memory/otpMail.js";
import { resumeOtpEmail } from "../resume/otpMail.js";
import { otpEmail, matchedEmail, requestReceivedEmail, requestDeclinedEmail, unmatchedEmail, reminderEmail, supportEmail } from "../mail/templates.js";

/*
  EMAIL POLICY (Prep Buddy Arena): six emails, nothing else
    1. the sign-up verification code
    2. the forgot-password code (only when the member asks for it)
    3. "You're matched", when a request is accepted
    4. "Your partnership has ended", when a partnership ends
    5. "New buddy request", to the member who receives a request (anonymous alias + short intro only)
    6. "Request declined", to the member whose request was declined
  (Acceptance is covered by email 3.) No receipts or cancellation emails.
  Plus ONE admin-triggered email: a payment reminder to sign-ups who never paid (sendPaymentReminder).

  The designs live in services/mail/templates.js. Every email carries
  Reply-To: <support address>, so a reply goes to a real inbox.
*/

/* Mail must never break a request: log and move on. */
const safeSend = async (to, mail, { direct = false, selectedOnly = false } = {}) => {
  try {
    // OTP emails (direct) are sent live, never through the queue.
    const send = direct ? deliverMail : sendMail;
    await send(to, mail.subject, mail.text, mail.html, { replyTo: supportEmail(), ...(selectedOnly ? { selectedOnly: true } : {}) });
  } catch (error) {
    console.error("[arena:mail]", mail.subject, error.message);
  }
};

/* `source` is where the person is signing in: "memories" gets the Memories email, "resume" the Resume Lab one, anything else the Prep Buddy Arena one. */
const otpFor = (source, purpose, args) => (source === "memories" ? memoriesOtpEmail({ purpose, ...args }) : source === "resume" ? resumeOtpEmail({ purpose, ...args }) : otpEmail({ purpose, ...args }));

export const sendSignupOtp = (to, name, otp, minutes, source = "arena") =>
  safeSend(to, otpFor(source, "signup", { name, otp, minutes }), { direct: true });

export const sendPasswordResetOtp = (to, name, otp, minutes, source = "arena") =>
  safeSend(to, otpFor(source, "reset", { name, otp, minutes }), { direct: true });

/* data: { name, buddyAlias, buddyTopics, buddyLevel, matchesLeft } */
export const sendMatchedMail = (to, data = {}) => safeSend(to, matchedEmail(data));

/* data: { name, fromAlias, fromTopics, fromLevel, fromYears, message, expiresInDays } */
export const sendRequestReceivedMail = (to, data = {}) => safeSend(to, requestReceivedEmail(data), { direct: true, selectedOnly: true });

/* data: { name, toAlias, toTopics, toLevel } */
export const sendRequestDeclinedMail = (to, data = {}) => safeSend(to, requestDeclinedEmail(data), { direct: true, selectedOnly: true });

/* data: { name, buddyAlias, variant, matchesLeft, backInArena, notCounted } */
export const sendUnmatchedMail = (to, data = {}) => safeSend(to, unmatchedEmail(data));

/*
  Admin-triggered payment reminder. Unlike the others this one THROWS on failure, so the
  admin sees whether it really went out. data: { name, pricePaise, matches, offerText }
*/
export const sendPaymentReminder = async (to, data = {}) => {
  const unsubscribe = unsubscribeUrl(to);
  const mail = reminderEmail({ ...data, unsubscribeUrl: unsubscribe });
  await deliverMail(to, mail.subject, mail.text, mail.html, {
    replyTo: supportEmail(),
    // Lets Gmail / Apple Mail show their own one-click "Unsubscribe" (RFC 8058): mail with
    // a working unsubscribe is far less likely to be filtered as bulk.
    headers: {
      "List-Unsubscribe": `<${unsubscribe}>, <mailto:${supportEmail()}?subject=unsubscribe>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
  return mail.subject;
};

/*
  Admin "send again": THROWS on failure so the admin sees the real reason. Goes through the provider chosen at
  /admin/mail only. `kind` is "received" (to the recipient) or "declined" (to the sender).
*/
export const resendRequestMail = async (kind, to, data = {}) => {
  const mail = kind === "declined" ? requestDeclinedEmail(data) : requestReceivedEmail(data);
  await deliverMail(to, mail.subject, mail.text, mail.html, { replyTo: supportEmail(), selectedOnly: true });
  return mail.subject;
};
