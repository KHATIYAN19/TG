/*
  Sending the store's emails. How account emails look: emails/account.js and emails/kit.js.
  Every email is written to the email record (emails/log.js), which the admin's Email page shows.
*/
import crypto from "node:crypto";

import { kidsMailFrom, kidsMailProvider, kidsSupportEmail } from "../../config/kids.js";
import KidsEmailLog from "../../models/kids/KidsEmailLog.js";
import { deliverMail } from "../../utils/MailSender.js";
import { passwordChangedMessage, welcomeMessage } from "./emails/account.js";
import { endTry, openEmail, startTry } from "./emails/log.js";

export { otpMessage, alreadyRegisteredMessage } from "./emails/account.js";

/* Every kids email leaves through here, so the provider is chosen in one place. */
export const deliverKidsMail = (to, subject, text, html, options = {}) => {
  const provider = kidsMailProvider();
  return deliverMail(to, subject, text, html, { ...options, ...(provider ? { provider } : {}) });
};

/*
  Notices nobody is waiting for are tried again by themselves. A code isn't: the person is told at once and
  asks for a new one. Waits are in minutes, after the 1st and 2nd try.
*/
const RETRIED = ["welcome", "password_changed"];
const NOTICE_WAITS = [1, 5];
/* How many times an account email of this kind is tried by itself. */
export const noticeTries = (kind) => (RETRIED.includes(kind) ? NOTICE_WAITS.length + 1 : 1);

const isDevelopment = () => process.env.NODE_ENV === "development";
/* A developer's computer sharing the live database retries only what it made itself. */
const ours = () => ({ fromDevelopment: isDevelopment() ? true : { $ne: true } });
const STUCK_MS = 10 * 60_000;

const envelope = () => ({ from: kidsMailFrom(), ...(kidsSupportEmail() ? { replyTo: kidsSupportEmail() } : {}) });

/* One try at one account email, written down. Throws when it fails. */
const tryNotice = async ({ ref, kind, to }, { subject, text, html }, send) => {
  const n = await startTry(ref);
  try {
    const info = await (send ? send() : deliverKidsMail(to, subject, text, html, envelope()));
    await endTry(ref, n, { provider: info?.provider, messageId: info?.messageId }, { status: "sent" });
  } catch (error) {
    const wait = RETRIED.includes(kind) && n ? NOTICE_WAITS[n - 1] : undefined;
    await endTry(ref, n, { error }, wait ? { status: "retrying", nextAttemptAt: new Date(Date.now() + wait * 60_000) } : { status: "failed", nextAttemptAt: null });
    throw error;
  }
};

export const sendKidsMail = async (to, message, devNote = "") => {
  const { subject, text, html, kind = "other", secret = false } = message;
  // Local development only: print instead of sending.
  const printOnly = process.env.NODE_ENV !== "production" && process.env.KIDS_DEV_LOG_OTP === "true";
  const sender = kidsMailFrom();
  const entry = { ref: `acc-${crypto.randomUUID()}`, kind, to };
  await openEmail(entry.ref, {
    category: "account", kind, to, subject, secret, from: `${sender.name} <${sender.address}>`, replyTo: kidsSupportEmail(),
    ...(secret ? {} : { text, html }),
    fromDevelopment: isDevelopment(),
  });
  // Codes are sent directly, never through the background queue.
  await tryNotice(entry, message, printOnly ? () => {
    console.log(`[kids dev mail] to=${to} subject="${subject}" ${devNote}`);
    return { provider: "terminal (development)" };
  } : undefined);
};

/* An account email taken from its record and sent again: by the retry check, or by an admin. */
export const resendNotice = async (log) => {
  if (log.secret || !log.html) throw new Error("This email can't be sent again.");
  await tryNotice(log, log);
};

/* The retry check for account notices. One server takes each, by moving it to "sending". */
export const sendWaitingNotices = async () => {
  // One cut off by a restart would say "sending" for ever.
  const lost = "The server stopped while sending. It may or may not have gone.";
  await KidsEmailLog.updateMany(
    { category: "account", status: "sending", ...ours(), updatedAt: { $lt: new Date(Date.now() - STUCK_MS) } },
    { $set: { status: "failed", lastError: lost, "attempts.$[open].outcome": "interrupted", "attempts.$[open].error": lost } },
    { arrayFilters: [{ "open.outcome": "sending" }] }
  );
  for (let i = 0; i < 20; i += 1) {
    const due = await KidsEmailLog.findOneAndUpdate(
      { category: "account", status: "retrying", nextAttemptAt: { $lte: new Date() }, ...ours() },
      { $set: { status: "sending", nextAttemptAt: null } },
      { new: true }
    );
    if (!due) return;
    await resendNotice(due).catch((error) => console.error("[kids] notice retry failed:", error.message));
  }
};

/* Notices the person doesn't wait for. A mail problem must never undo what they just did. */
const notify = (user, message) => {
  sendKidsMail(user.email, message({ name: user.name })).catch((error) => console.error("[kids] notice email failed:", error.message));
};
export const sendWelcome = (user) => notify(user, welcomeMessage);
export const sendPasswordChanged = (user) => notify(user, passwordChangedMessage);
