/*
  EMAILING A PURCHASE
  -------------------
  A paid order is marked "pending" and sent straight away by the server that took the payment, so the buyer
  has it in moments. The order remembers whether it went out: a check every 20 seconds retries anything
  that failed or was cut off, and a claim on the order means two servers can't send it at the same time.

  KIDS_MAIL_USE_QUEUE=true puts a tiny job { kind: "kids_order_mail", orderId } on the SQS email queue
  instead. The queue is shared with the rest of the platform: whoever takes the job loads the files from S3
  while sending, and a server running older code throws away job types it doesn't know. The same check sends
  anything the queue hasn't after KIDS_MAIL_QUEUE_WAIT_SECONDS.
*/
import crypto from "node:crypto";

import { kidsPurchaseMailFrom, kidsSupportEmail } from "../../../config/kids.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { endTry, hidePrivate, openEmail, replaceUnsent, startTry, updateEmail } from "../emails/log.js";
import { deliverKidsMail } from "../mail.js";
import { klog } from "../logger.js";
import { envInt } from "../../../utils/limits.js";
import { isMailQueueEnabled } from "../../mail/mailQueue.js";
import { sendMessage } from "../../mail/sqs.js";
import { getObjectBuffer } from "../storage/index.js";
import { openFiles } from "./downloads.js";
import { purchaseEmail } from "./mailTemplate.js";

/*
  A developer's computer often shares the live database. It must never email a real buyer: its links point
  to localhost and its code may be unfinished. So with NODE_ENV=development, live orders are left alone.
*/
export const mailIsOurs = () => (process.env.NODE_ENV === "development" ? { "payment.mode": { $ne: "live" } } : {});

export const MAIL_JOB = "kids_order_mail";
export const MAX_MAIL_TRIES = 6;
const LOCK_MS = 10 * 60_000;
const MB = 1024 * 1024;
const queueWaitMs = () => envInt("KIDS_MAIL_QUEUE_WAIT_SECONDS", 180) * 1000;
const retryWaitMs = () => Math.min(envInt("KIDS_MAIL_RETRY_SECONDS", 60) * 1000, queueWaitMs());
const useQueue = () => process.env.KIDS_MAIL_USE_QUEUE === "true" && isMailQueueEnabled();

const setEmail = (id, fields, filter = {}) =>
  KidsOrder.updateOne(
    { _id: id, ...filter },
    { $set: Object.fromEntries(Object.entries({ ...fields, changedAt: new Date() }).map(([k, v]) => [`email.${k}`, v])) }
  );

/*
  Which files travel with the email: as many as fit in the limit, smallest first so the most get in.
  The rest are one tap away on the download page. Their order is kept.
*/
export const planAttachments = (files, maxBytes) => {
  let room = maxBytes;
  const chosen = new Set();
  for (const file of [...files].sort((a, b) => a.size - b.size)) {
    if (file.size > 0 && file.size <= room) { chosen.add(file); room -= file.size; }
  }
  return { attached: files.filter((f) => chosen.has(f)), linked: files.filter((f) => !chosen.has(f)) };
};

/* After this many tries, send without files: the buttons in the email matter more than the copies. */
const TRIES_WITH_FILES = 3;
const isTooBig = (error) => Number(error?.statusCode) === 413 || /too (large|big)|size (limit|exceed)|exceeds? .*(size|length|limit)|maximum .*size/i.test(String(error?.message || ""));

/* What this email is about, as the admin's list names it. */
export const topicOf = (order, about = "") => {
  if (about.startsWith("return:")) return "return_update";
  if (about.startsWith("parcel:")) return "parcel_update";
  if (about === "refund") return "refund_update";
  if (about === "items_cancelled") return "items_cancelled";
  if (order.cancellation?.at || order.delivery?.status === "cancelled") return "cancelled";
  if (order.kind !== "physical") return "purchase";
  return { awaiting_address: "order_paid", shipped: "shipped", delivered: "delivered" }[order.delivery?.status] || "order_placed";
};

/* The record of an order's current email. Orders from before the record get one on their next try. */
export const logRef = (order) => order.email?.requestId || `order-${order.orderId}`;
export const logFields = (order, extra = {}) => ({
  category: "order", orderId: order.orderId, to: order.customer.email, name: order.customer.name,
  about: order.email?.about || "", attachFiles: Boolean(order.email?.attachFiles), kind: topicOf(order, order.email?.about || ""), ...extra,
});

const loadAttachments = async (files, maxBytes) => {
  const attachments = [];
  for (const file of files) {
    attachments.push({ filename: file.name, content: await getObjectBuffer(file.key, maxBytes), contentType: file.contentType });
  }
  return attachments;
};

/*
  Sends the email for one order: always ONE email, naming every file. Returns "sent" | "skipped".
  Throws on a temporary failure so the queue tries again.
*/
export const sendOrderEmail = async (orderId) => {
  const order = await KidsOrder.findOneAndUpdate(
    {
      orderId,
      status: "paid",
      ...mailIsOurs(),
      "email.attempts": { $lt: MAX_MAIL_TRIES },
      $or: [
        { "email.status": { $in: ["pending", "queued"] } },
        { "email.status": "sending", "email.lockedUntil": { $lt: new Date() } },
      ],
    },
    { $set: { "email.status": "sending", "email.lockedUntil": new Date(Date.now() + LOCK_MS), "email.changedAt": new Date() }, $inc: { "email.attempts": 1 } },
    { new: true }
  );
  if (!order) return "skipped"; // already sent, being sent, switched off, or not paid
  const thisRequest = { "email.requestId": order.email.requestId ?? null };
  const startedAt = Date.now();
  const took = () => `${((Date.now() - startedAt) / 1000).toFixed(1)}s`;

  const ref = logRef(order);
  await openEmail(ref, logFields(order));
  const n = await startTry(ref);
  let went = {};
  try {
    // Already gone, and only noting it failed: never send it again.
    if (!order.email.mailsSent) {
      const settings = await getStoreSettings();
      const supportEmail = settings.email.supportEmail || kidsSupportEmail();
      const maxBytes = settings.email.maxAttachmentMb * MB;
      const files = openFiles(order);
      const wanted = order.email.attachFiles && order.email.attempts <= TRIES_WITH_FILES ? planAttachments(files, maxBytes).attached : [];

      // Said on the order, so nobody has to guess why a copy didn't travel with the email.
      let note = order.email.attachFiles && order.email.attempts > TRIES_WITH_FILES && files.length
        ? `Sent without attachments after ${TRIES_WITH_FILES} failed tries.`
        : "";

      const send = async (attached) => {
        const attachments = await loadAttachments(attached, maxBytes);
        const ids = new Set(attached.map((f) => f.fileId));
        const message = purchaseEmail({ order, supportEmail, settings, files: files.map((f) => ({ ...f, attached: ids.has(f.fileId) })) });
        const sender = kidsPurchaseMailFrom();
        await updateEmail(ref, {
          ...logFields(order), subject: message.subject, text: hidePrivate(message.text), html: hidePrivate(message.html),
          from: `${sender.name} <${sender.address}>`, replyTo: supportEmail || "",
          files: files.map((f) => ({ name: f.name, size: f.size, attached: ids.has(f.fileId) })),
        });
        const info = await deliverKidsMail(order.customer.email, message.subject, message.text, message.html, {
          from: sender,
          log: { kind: "purchase", ref, orderId: order.orderId, category: "order", attempt: order.email.attempts },
          ...(supportEmail ? { replyTo: supportEmail } : {}),
          ...(attachments.length ? { attachments } : {}),
        });
        went = {
          provider: info?.provider, messageId: info?.messageId,
          attached: attached.length, attachedBytes: attached.reduce((total, f) => total + f.size, 0),
        };
        return [...ids];
      };

      let sentIds;
      try {
        sentIds = await send(wanted);
      } catch (error) {
        if (!wanted.length || !isTooBig(error)) throw error;
        klog.warn("order_mail_too_big", { orderId: order.orderId, error: error.message });
        console.warn("[kids mail] too big for the mail provider, sending links only:", order.orderId, error.message);
        note = "The mail provider refused the size, so this was sent without attachments.";
        sentIds = await send([]);
      }
      await KidsOrder.updateOne({ _id: order._id, ...thisRequest }, { $set: { "email.sentFileIds": sentIds, "email.mailsSent": 1, "email.note": note } });
      await endTry(ref, n, { ...went, note }, { status: "sent" });
      klog.info("order_mail_done", { orderId: order.orderId, to: order.customer.email, attempt: order.email.attempts, files: files.length, attached: sentIds.length, took: took(), note: note || undefined });
      console.log(`[kids mail] ${order.orderId} sent in ${took()} on try ${order.email.attempts} with ${sentIds.length} of ${files.length} files attached.${note ? ` ${note}` : ""}`);
    }

    await setEmail(order._id, { status: "sent", sentAt: new Date(), error: "", lockedUntil: null }, thisRequest);
    // Gone on an earlier try that couldn't be written down at the time.
    if (order.email.mailsSent) await endTry(ref, n, { note: "Already sent earlier. Nothing was sent again." }, { status: "sent" });
    return "sent";
  } catch (error) {
    const final = order.email.attempts >= MAX_MAIL_TRIES;
    const reason = String(error.message).slice(0, 300);
    klog[final ? "error" : "warn"](final ? "order_mail_gave_up" : "order_mail_retry", { orderId: order.orderId, to: order.customer.email, attempt: order.email.attempts, of: MAX_MAIL_TRIES, took: took(), error: reason });
    console.error(`[kids mail] ${order.orderId} try ${order.email.attempts} of ${MAX_MAIL_TRIES} failed after ${took()}: ${reason}`);
    // lastFailure stays after a later try succeeds.
    await setEmail(order._id, { status: final ? "failed" : "pending", error: reason, lastFailure: `Try ${order.email.attempts}: ${reason}`, lockedUntil: null }, thisRequest);
    await endTry(ref, n, { error }, final ? { status: "failed", nextAttemptAt: null } : { status: "retrying", nextAttemptAt: new Date(Date.now() + retryWaitMs()) });
    throw error;
  }
};

const sendInBackground = (orderId) => {
  setImmediate(() => sendOrderEmail(orderId).catch(() => {})); // already logged and kept on the order
};

/* Sends now; with the queue switched on, puts the job there (and sends directly if it can't be reached). */
export const dispatchOrderEmail = async (order) => {
  if (!useQueue()) return sendInBackground(order.orderId);
  // Marked first: the worker may pick the job up before sendMessage even returns.
  await setEmail(order._id, { status: "queued" }, { "email.status": "pending" });
  try {
    await sendMessage(JSON.stringify({ v: 1, kind: MAIL_JOB, orderId: order.orderId }));
  } catch (error) {
    klog.error("mail_queue_unavailable", { orderId: order.orderId, error: error.message });
    console.error("[kids mail] queue unavailable, sending directly:", error.message);
    sendInBackground(order.orderId);
  }
};

/* Mark a paid order for mailing (attachFiles is fixed now, so a retry behaves the same) and send it off. */
export const requestOrderEmail = async (order, { attachFiles, about, by, resendOf }) => {
  /*
    A newer email replaces one still waiting. If that one carried the printable books (say the address was
    added within seconds of paying), the new one carries them instead.
  */
  const waiting = await KidsOrder.exists({ _id: order._id, "email.attachFiles": true, "email.mailsSent": 0, "email.status": { $in: ["pending", "queued"] } });
  const requestId = crypto.randomUUID();
  const files = attachFiles || (!about && Boolean(waiting));
  // The order as it was just before, which says which earlier email this one replaces.
  const before = await KidsOrder.findOneAndUpdate(
    { _id: order._id },
    { $set: { email: { status: "pending", requestId, attachFiles: files, attempts: 0, sentFileIds: [], mailsSent: 0, changedAt: new Date(), error: "", ...(about ? { about } : {}) } } },
    { new: false }
  );
  if (!before) return;
  await replaceUnsent(before.email?.requestId);
  const fresh = await KidsOrder.findById(order._id);
  await openEmail(requestId, logFields(fresh, { requestedBy: by || "", ...(by ? { nextBy: by } : {}), ...(resendOf ? { resendOf } : {}) }));
  await dispatchOrderEmail(order);
};

/* Cut off on its very last try: nothing would ever pick it up, so it is marked failed for an admin. */
const closeAbandoned = async () => {
  const stuck = await KidsOrder.find({ status: "paid", ...mailIsOurs(), "email.status": "sending", "email.attempts": { $gte: MAX_MAIL_TRIES }, "email.lockedUntil": { $lt: new Date() } }).limit(20);
  for (const order of stuck) {
    const reason = "The server stopped while sending. It may or may not have gone.";
    await setEmail(order._id, { status: "failed", error: reason, lockedUntil: null }, { "email.status": "sending" });
    await updateEmail(logRef(order), { status: "failed", lastError: reason, nextAttemptAt: null });
  }
};

/* The safety net described at the top. */
export const sendWaitingEmails = async () => {
  await closeAbandoned();
  const waiting = await KidsOrder.find({
    status: "paid",
    ...mailIsOurs(),
    "email.attempts": { $lt: MAX_MAIL_TRIES },
    $or: [
      { "email.status": "pending", "email.changedAt": { $lt: new Date(Date.now() - retryWaitMs()) } },
      { "email.status": "queued", "email.changedAt": { $lt: new Date(Date.now() - queueWaitMs()) } },
      { "email.status": "sending", "email.lockedUntil": { $lt: new Date() } },
    ],
  }).select("orderId").limit(20);

  for (const { orderId } of waiting) {
    await sendOrderEmail(orderId).catch(() => {});
  }
  return waiting.length;
};
