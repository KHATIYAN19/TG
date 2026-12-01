/*
  WRITING THE EMAIL RECORD. Every function here is safe to call while sending: if the record can't be
  written, the problem is printed and the email still goes.
*/
import KidsEmailLog from "../../../models/kids/KidsEmailLog.js";

const UNSENT = ["waiting", "retrying"];
const MAX_ERROR = 600;

const safely = async (what, work) => {
  try {
    return await work();
  } catch (error) {
    console.error(`[kids email log] ${what}:`, error.message);
    return null;
  }
};

/* A private order link opens the order without signing in, so it is never kept readable. */
export const hidePrivate = (text) => String(text || "").replace(/#key=[A-Za-z0-9_-]+/g, "#key=hidden");

/* Creates the record, or leaves the one already there as it is. */
export const openEmail = (ref, fields) =>
  safely("open", () => KidsEmailLog.findOneAndUpdate({ ref }, { $setOnInsert: { ref, status: "waiting", ...fields } }, { upsert: true, new: true }));

export const updateEmail = (ref, set, filter = {}) => safely("update", () => KidsEmailLog.updateOne({ ref, ...filter }, { $set: set }));

/*
  A try begins. It is written down before anything is sent, so one cut off by a restart is still seen:
  the next try finds it open and marks it "interrupted". Returns the try's number.
*/
export const startTry = (ref) =>
  safely("start", async () => {
    const entry = await KidsEmailLog.findOne({ ref }).select("attempts attemptCount nextBy");
    if (!entry) return null;
    await KidsEmailLog.updateOne(
      { _id: entry._id },
      { $set: { "attempts.$[open].outcome": "interrupted", "attempts.$[open].error": "The server stopped while sending. It may or may not have gone." } },
      { arrayFilters: [{ "open.outcome": "sending" }] }
    );
    const n = entry.attemptCount + 1;
    await KidsEmailLog.updateOne(
      { _id: entry._id },
      {
        $set: { status: "sending", attemptCount: n, nextAttemptAt: null, nextBy: null },
        $push: { attempts: { $each: [{ n, at: new Date(), outcome: "sending", trigger: entry.nextBy ? "admin" : "auto", ...(entry.nextBy ? { by: entry.nextBy } : {}) }], $slice: -40 } },
      }
    );
    return n;
  });

/* A try ends. `set` is what becomes of the email as a whole. */
export const endTry = (ref, n, { error, provider, messageId, attached = 0, attachedBytes = 0, note = "" }, set) =>
  safely("end", async () => {
    if (!n) return;
    const entry = await KidsEmailLog.findOne({ ref }).select("attempts");
    const started = entry?.attempts.find((a) => a.n === n)?.at;
    const done = {
      outcome: error ? "failed" : "sent", endedAt: new Date(), durationMs: started ? Date.now() - started.getTime() : null,
      provider: provider || "", messageId: messageId || "", attached, attachedBytes, note,
      error: error ? String(error.message || error).slice(0, MAX_ERROR) : "", errorCode: error?.code ? String(error.code).slice(0, 80) : "",
    };
    await KidsEmailLog.updateOne(
      { ref },
      {
        $set: {
          ...set,
          lastError: done.error,
          // Sent at last: a failure an admin had to look at is over.
          ...(error ? {} : { sentAt: new Date(), handledAt: null }),
          ...Object.fromEntries(Object.entries(done).map(([k, v]) => [`attempts.$[this].${k}`, v])),
        },
      },
      { arrayFilters: [{ "this.n": n }] }
    );
    // Repeating an email that had failed settles the old one too.
    if (!error) {
      const sent = await KidsEmailLog.findOne({ ref }).select("resendOf");
      if (sent?.resendOf) {
        await KidsEmailLog.updateOne({ ref: sent.resendOf, status: { $in: ["failed", "stopped"] }, handledAt: null }, { $set: { handledAt: new Date(), handledBy: "Sent again successfully" } });
      }
    }
  });

/* A newer email about the same order takes the place of one not yet sent. */
export const replaceUnsent = (ref) => (ref ? updateEmail(ref, { status: "replaced", nextAttemptAt: null }, { status: { $in: UNSENT } }) : null);

export const forgetOrderEmails = (orderId) => safely("forget", () => KidsEmailLog.deleteMany({ orderId }));

/* ---------------- what went wrong, in words an admin can act on ---------------- */

/* Order matters: the first that matches wins. */
const PROBLEMS = [
  ["interrupted", /server stopped while sending/i, "Server stopped while sending", "It may have reached them. Ask, or check the mail service, before sending again."],
  ["stopped", /stopped by an admin/i, "Stopped by an admin", "Retry when you want it sent."],
  ["not_setup", /is missing|not configured|unknown mail provider|sending is disabled/i, "The mail service isn't set up", "Add the missing settings on the server (for Amazon SES: the AWS keys and region), then restart it and retry."],
  ["permission", /not authorized|accessdenied|access denied/i, "Amazon refused permission to send", "In AWS IAM, allow ses:SendEmail for the server's user (and for the configuration set, if one is named)."],
  ["unverified", /not verified|identity.*(verif|exist)|sandbox/i, "Sender or recipient isn't verified", "Verify thedoodle.in in Amazon SES in the server's region. While SES is in sandbox mode, ask AWS for production access."],
  ["paused", /sending (is )?paused|account.*(suspended|paused)|AccountSuspended|SendingPaused/i, "Sending is paused on the mail account", "Open the Amazon SES console: AWS has paused sending. Follow its instructions, then retry."],
  ["limit", /throttl|rate exceed|too many requests|maximum sending rate|daily.*(quota|limit)|quota exceeded|\b429\b/i, "Sending limit reached", "Wait a while, then retry. If it happens often, ask AWS for a higher SES limit."],
  ["file", /nosuchkey|specified key does not exist|file is too large to process|\bnotfound\b/i, "A file couldn't be read from storage", "Retry without attachments, so the buyer gets the download page. Then check the book's file in the catalogue."],
  ["size", /too (large|big)|size (limit|exceed)|exceeds? .*(size|length|limit)|\b413\b/i, "The email was too big", "Retry without attachments. If it happens often, lower the attachment limit in Settings → Email."],
  ["address", /invalid.*(address|recipient|destination)|illegal address|missing final|local address contains|domain.*invalid/i, "The email address was refused", "Check the address for a typing mistake. For an order, correct the buyer's email on the order page, then retry."],
  ["keys", /security token|signature|invalid.*(api key|token|credential)|api key is invalid|unrecognizedclient|unauthori[sz]ed|\b401\b|\b403\b/i, "The mail service rejected our keys", "Check the access keys on the server, and its clock. Then restart the server and retry."],
  ["slow", /timed out|timeout|etimedout|aborted/i, "The mail service didn't answer in time", "Usually a slow connection. Retry. For a large email that keeps timing out, retry without attachments."],
  ["network", /fetch failed|econnreset|econnrefused|enotfound|eai_again|socket|network/i, "Couldn't reach the mail service", "Check the server's internet connection, then retry."],
];

export const explain = (error, code = "") => {
  if (!error) return null;
  const text = `${code} ${error}`;
  const found = PROBLEMS.find(([, pattern]) => pattern.test(text));
  return found
    ? { type: found[0], title: found[2], fix: found[3] }
    : { type: "other", title: "The mail service couldn't send it", fix: "Retry. If it fails again, read the exact message below." };
};
