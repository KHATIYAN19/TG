/*
  Sending the store's emails. How account emails look: emails/account.js and emails/kit.js.
  Every email is written to the email record (emails/log.js), which the admin's Email page shows.
*/
import crypto from "node:crypto";

import { kidsMailFrom, kidsMailProvider, kidsSupportEmail } from "../../config/kids.js";
import KidsEmailLog from "../../models/kids/KidsEmailLog.js";
import { getStoreSettings } from "../../models/kids/KidsSettings.js";
import { deliverMail, getMailProviderStatus } from "../../utils/MailSender.js";
import { passwordChangedMessage, welcomeMessage } from "./emails/account.js";
import { endTry, explain, openEmail, startTry } from "./emails/log.js";
import { errorFields, klog } from "./logger.js";

export { otpMessage, alreadyRegisteredMessage } from "./emails/account.js";

const MAIL_NAMES = { ses: "Amazon SES", resend: "Resend", mailtrap: "Mailtrap" };
const CHOICE_MS = 10_000;
let choice = null; // { value, at }

/* The admin's choice (Settings > Email), kept for a few seconds so sending never waits on the database. */
export const forgetMailChoice = () => { choice = null; };
const mailChoice = async () => {
  if (!choice || Date.now() - choice.at >= CHOICE_MS) {
    let value = { picked: "default", fallback: false };
    try {
      const { email } = await getStoreSettings();
      value = { picked: email?.provider || "default", fallback: Boolean(email?.fallback) };
    } catch (error) {
      // The setting can't be read: the server's own choice still sends.
      klog.warn("mail_settings_unreadable", errorFields(error));
    }
    choice = { value, at: Date.now() };
  }
  const { picked, fallback } = choice.value;
  // "default" follows the server's environment, read every time.
  return picked === "default" ? { provider: kidsMailProvider(), fallback } : { provider: picked === "platform" ? null : picked, fallback };
};

/* The services that have their keys on this server, for the admin's list. */
export const mailServiceOptions = () => {
  const { providers } = getMailProviderStatus();
  return Object.keys(MAIL_NAMES).map((id) => ({
    id, label: MAIL_NAMES[id], configured: Boolean(providers[id]?.configured), missing: providers[id]?.missing || [], from: providers[id]?.from || "",
  }));
};

/*
  Every kids email leaves through here, so the service is chosen, tried and logged in one place.
  options.log = { kind, ref, orderId }: what the email is, for the log. It is not passed on.
*/
export const deliverKidsMail = async (to, subject, text, html, options = {}) => {
  const { log: about = {}, ...rest } = options;
  const { provider, fallback } = await mailChoice();
  const configured = mailServiceOptions().filter((o) => o.configured).map((o) => o.id);
  const order = provider ? [provider, ...(fallback ? configured.filter((id) => id !== provider) : [])] : [null];
  const attachments = rest.attachments?.length || 0;
  let failure = null;

  for (const [i, service] of order.entries()) {
    const started = Date.now();
    try {
      const info = await deliverMail(to, subject, text, html, { ...rest, ...(service ? { provider: service } : {}) });
      klog.info("mail_sent", {
        ...about, to, subject, provider: info?.provider || service || "platform", messageId: info?.messageId, ms: Date.now() - started, attachments,
        ...(i ? { fellBackFrom: order[0], afterError: failure?.message } : {}),
      });
      return { ...info, provider: info?.provider || service || "platform" };
    } catch (error) {
      failure ||= error;
      const problem = explain(error.message, error.code);
      klog.error("mail_failed", {
        ...about, to, subject, provider: service || "platform", ms: Date.now() - started, attachments,
        ...errorFields(error), problem: problem?.type, willTry: order[i + 1] || undefined,
      });
    }
  }
  throw failure;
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
    const info = await (send ? send() : deliverKidsMail(to, subject, text, html, { ...envelope(), log: { kind, ref, category: "account" } }));
    await endTry(ref, n, { provider: info?.provider, messageId: info?.messageId }, { status: "sent" });
  } catch (error) {
    const wait = RETRIED.includes(kind) && n ? NOTICE_WAITS[n - 1] : undefined;
    await endTry(ref, n, { error }, wait ? { status: "retrying", nextAttemptAt: new Date(Date.now() + wait * 60_000) } : { status: "failed", nextAttemptAt: null });
    // The detail of the failure is in mail_failed. This says what happens next.
    if (wait) klog.warn("mail_retry_scheduled", { kind, ref, to, attempt: n, inMinutes: wait });
    else klog.error("mail_gave_up", { kind, ref, to, attempt: n });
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
    klog.info("mail_printed", { kind, ref: entry.ref, to });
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
