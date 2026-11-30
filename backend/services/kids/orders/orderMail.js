/*
  EMAILING A PURCHASE
  -------------------
  When it is switched on, a paid order is marked "pending" and a tiny job  { kind: "kids_order_mail", orderId }
  goes on the SQS email queue. The queue never carries files: whoever takes the job loads them from S3
  and attaches them while sending. Without SQS the same function is simply run directly.

  Safety net: the queue is shared with the rest of the platform, and a server running older code throws
  away job types it doesn't know. So the order itself remembers whether the mail went out, and a
  background check sends anything still waiting after a few minutes. A claim on the order means
  it can never be sent twice.
*/
import crypto from "node:crypto";

import { kidsMailFrom, kidsSupportEmail } from "../../../config/kids.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { deliverMail } from "../../../utils/MailSender.js";
import { envInt } from "../../../utils/limits.js";
import { isMailQueueEnabled } from "../../mail/mailQueue.js";
import { sendMessage } from "../../mail/sqs.js";
import { getObjectBuffer } from "../../storage/s3.js";
import { purchaseEmail } from "./mailTemplate.js";

export const MAIL_JOB = "kids_order_mail";
export const MAX_MAIL_TRIES = 6;
const LOCK_MS = 10 * 60_000;
const MB = 1024 * 1024;
const queueWaitMs = () => envInt("KIDS_MAIL_QUEUE_WAIT_SECONDS", 180) * 1000;

const setEmail = (id, fields, filter = {}) =>
  KidsOrder.updateOne(
    { _id: id, ...filter },
    { $set: Object.fromEntries(Object.entries({ ...fields, changedAt: new Date() }).map(([k, v]) => [`email.${k}`, v])) }
  );

/* Files grouped into as few emails as fit; ones too big for any email are left for the website. */
export const planAttachments = (files, maxBytes) => {
  const groups = [];
  const tooBig = [];
  let size = 0;
  for (const file of files) {
    if (!(file.size > 0) || file.size > maxBytes) { tooBig.push(file); continue; }
    if (!groups.length || size + file.size > maxBytes) { groups.push([]); size = 0; }
    groups.at(-1).push(file);
    size += file.size;
  }
  return { groups, tooBig };
};

const nameOf = (file) => file.fileName || file.title || "book";

/*
  Sends (or finishes sending) the email for one order. Returns "sent" | "skipped".
  Throws on a temporary failure so the queue tries again.
*/
export const sendOrderEmail = async (orderId) => {
  const order = await KidsOrder.findOneAndUpdate(
    {
      orderId,
      status: "paid",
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

  try {
    const settings = await getStoreSettings();
    const supportEmail = settings.email.supportEmail || kidsSupportEmail();
    const maxBytes = settings.email.maxAttachmentMb * MB;
    const files = order.email.attachFiles ? order.items.flatMap((i) => i.files) : [];
    const { groups, tooBig } = planAttachments(files, maxBytes);

    const done = new Set(order.email.sentFileIds);
    const remaining = groups.map((g) => g.filter((f) => !done.has(f.fileId))).filter((g) => g.length);
    // Nothing to attach: one receipt, unless it has already gone.
    const mails = remaining.length ? remaining : order.email.mailsSent ? [] : [[]];
    const total = order.email.mailsSent + mails.length;

    for (const [index, group] of mails.entries()) {
      const attachments = [];
      for (const file of group) {
        attachments.push({ filename: nameOf(file), content: await getObjectBuffer(file.key, maxBytes), contentType: file.contentType });
      }
      const message = purchaseEmail({
        order, supportEmail, settings,
        attached: group.map(nameOf),
        later: index === mails.length - 1 ? tooBig.map(nameOf) : [],
        part: order.email.mailsSent + index + 1,
        parts: total,
      });
      await deliverMail(order.customer.email, message.subject, message.text, message.html, {
        from: kidsMailFrom(),
        ...(supportEmail ? { replyTo: supportEmail } : {}),
        ...(attachments.length ? { attachments } : {}),
      });
      await KidsOrder.updateOne(
        { _id: order._id, ...thisRequest },
        { $push: { "email.sentFileIds": { $each: group.map((f) => f.fileId) } }, $inc: { "email.mailsSent": 1 }, $set: { "email.lockedUntil": new Date(Date.now() + LOCK_MS) } }
      );
    }

    await setEmail(order._id, { status: "sent", sentAt: new Date(), error: "", lockedUntil: null }, thisRequest);
    return "sent";
  } catch (error) {
    const final = order.email.attempts >= MAX_MAIL_TRIES;
    await setEmail(order._id, { status: final ? "failed" : "pending", error: String(error.message).slice(0, 300), lockedUntil: null }, thisRequest);
    throw error;
  }
};

const sendInBackground = (orderId) => {
  setImmediate(() => sendOrderEmail(orderId).catch((error) => console.error("[kids mail]", orderId, error.message)));
};

/* Puts the job on SQS; sends directly when there is no queue or it can't be reached. */
export const dispatchOrderEmail = async (order) => {
  if (!isMailQueueEnabled()) return sendInBackground(order.orderId);
  // Marked first: the worker may pick the job up before sendMessage even returns.
  await setEmail(order._id, { status: "queued" }, { "email.status": "pending" });
  try {
    await sendMessage(JSON.stringify({ v: 1, kind: MAIL_JOB, orderId: order.orderId }));
  } catch (error) {
    console.error("[kids mail] queue unavailable, sending directly:", error.message);
    sendInBackground(order.orderId);
  }
};

/* Mark a paid order for mailing (attachFiles is fixed now, so a retry behaves the same) and send it off. */
export const requestOrderEmail = async (order, { attachFiles, about }) => {
  await KidsOrder.updateOne(
    { _id: order._id },
    { $set: { email: { status: "pending", requestId: crypto.randomUUID(), attachFiles, attempts: 0, sentFileIds: [], mailsSent: 0, changedAt: new Date(), error: "", ...(about ? { about } : {}) } } }
  );
  await dispatchOrderEmail(order);
};

/* The safety net described at the top. */
export const sendWaitingEmails = async () => {
  const waited = new Date(Date.now() - queueWaitMs());
  const waiting = await KidsOrder.find({
    status: "paid",
    "email.attempts": { $lt: MAX_MAIL_TRIES },
    $or: [
      { "email.status": { $in: ["pending", "queued"] }, "email.changedAt": { $lt: waited } },
      { "email.status": "sending", "email.lockedUntil": { $lt: new Date() } },
    ],
  }).select("orderId").limit(20);

  for (const { orderId } of waiting) {
    await sendOrderEmail(orderId).catch((error) => console.error("[kids mail] retry", orderId, error.message));
  }
  return waiting.length;
};
