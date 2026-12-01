/*
  WHAT AN ADMIN CAN DO WITH AN EMAIL. An order email is always written again from the order as it is now,
  and goes to the order's current address, so correcting the buyer's email and then retrying works.
*/
import KidsEmailLog from "../../../models/kids/KidsEmailLog.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { KidsError } from "../errors.js";
import { resendNotice } from "../mail.js";
import { dispatchOrderEmail, logRef, mailIsOurs, requestOrderEmail, sendOrderEmail } from "../orders/orderMail.js";
import { updateEmail } from "./log.js";

const refuse = (message, code = "INVALID_STATE") => new KidsError(409, code, message);
const UNSENT = ["waiting", "retrying"];
const OPEN = ["failed", "stopped", "retrying", "waiting"];

/* A try cut off long ago (the server stopped) no longer blocks anything. */
const STALE_SENDING_MS = 10 * 60_000;
const busy = (log) => log.status === "sending" && Date.now() - log.updatedAt.getTime() < STALE_SENDING_MS;

/* Which buttons make sense for this email, and why not when none does. */
export const actionsFor = (log, order) => {
  const none = (why) => ({ retry: false, again: false, withFiles: false, stop: false, why });
  const handle = ["failed", "stopped"].includes(log.status);
  if (busy(log)) return { ...none("It is being sent right now."), handle };

  if (log.category === "account") {
    if (log.secret) return { ...none("It carried a one-time code, which is never saved. The person can ask for a new code on the website."), handle };
    if (!log.html) return { ...none("No copy of this email was kept."), handle };
    return { retry: OPEN.includes(log.status), again: log.status === "sent", withFiles: false, stop: log.status === "retrying", handle };
  }

  if (!order) return { ...none("Its order no longer exists."), handle };
  if (order.status !== "paid") return { ...none("The order isn't paid."), handle };
  // The order follows one email at a time: its current one. Older ones can only be sent again as new.
  const current = log.ref === logRef(order);
  return {
    retry: current && OPEN.includes(log.status),
    again: !current || !OPEN.includes(log.status),
    // Only emails that hand over printable books can carry files.
    withFiles: order.items.some((i) => i.files?.length),
    stop: current && UNSENT.includes(log.status),
    handle,
  };
};

const orderOf = (log) => (log.orderId ? KidsOrder.findOne({ orderId: log.orderId }) : null);

/* "same" = as before, "attach" = with the files, "links" = the download button only. */
const choose = (choice, before) => (choice === "attach" ? true : choice === "links" ? false : Boolean(before));

/*
  Gets an email ready to go again and returns a function that sends it. Preparing is quick and refuses
  what can't be done; sending is left to the caller, so a bulk retry can send one at a time.
*/
export const prepareRetry = async (log, { admin, files = "same" }) => {
  const order = await orderOf(log);
  const can = actionsFor(log, order);
  if (!can.retry && !can.again) throw refuse(can.why || "This email can't be sent again right now.");

  if (log.category === "account") {
    // Taken in one step, so two clicks send one email.
    const claimed = await KidsEmailLog.findOneAndUpdate(
      { _id: log._id, status: log.status, attemptCount: log.attemptCount },
      { $set: { status: "sending", nextAttemptAt: null, nextBy: admin.name, handledAt: null } },
      { new: true }
    );
    if (!claimed) throw refuse("This email just changed. Reload and try again.", "VERSION_CONFLICT");
    return { ref: log.ref, send: () => resendNotice(claimed) };
  }

  if (Object.keys(mailIsOurs()).length && order.payment.mode === "live") {
    throw refuse("This is a development server, so it doesn't email real buyers. Retry it on the live site.");
  }
  if (order.email.status === "sending" && order.email.lockedUntil > new Date()) throw refuse("An email for this order is being sent right now.");

  if (can.retry) {
    const ready = await KidsOrder.findOneAndUpdate(
      { _id: order._id, status: "paid", $or: [{ "email.status": { $ne: "sending" } }, { "email.lockedUntil": { $lt: new Date() } }] },
      {
        $set: {
          "email.status": "pending", "email.attempts": 0, "email.mailsSent": 0, "email.sentFileIds": [], "email.error": "",
          "email.lockedUntil": null, "email.changedAt": new Date(), "email.attachFiles": choose(files, log.attachFiles),
          ...(order.email.requestId ? {} : { "email.requestId": log.ref }),
        },
      },
      { new: true }
    );
    if (!ready) throw refuse("This email just changed. Reload and try again.", "VERSION_CONFLICT");
    await updateEmail(log.ref, { status: "waiting", nextBy: admin.name, nextAttemptAt: null, handledAt: null, attachFiles: ready.email.attachFiles, to: ready.customer.email });
    return { ref: log.ref, send: () => sendOrderEmail(order.orderId) };
  }

  // A newer email still to be sent would be lost by asking for this older one again.
  if (["pending", "queued"].includes(order.email.status) && order.email.requestId !== log.ref) {
    throw refuse("A newer email for this order is still waiting to go. Open that one and retry or stop it first.");
  }
  await requestOrderEmail(order, { attachFiles: choose(files, log.attachFiles), about: log.about || undefined, by: admin.name, resendOf: log.ref });
  const next = await KidsOrder.findById(order._id).select("email.requestId");
  return { ref: next.email.requestId, send: null }; // already on its way
};

/* Ends the automatic retries. */
export const stopEmail = async (log, { admin }) => {
  const order = await orderOf(log);
  if (!actionsFor(log, order).stop) throw refuse("There are no retries to stop.");
  const reason = `Stopped by an admin (${admin.name}).`;
  if (log.category === "order") {
    const stopped = await KidsOrder.updateOne(
      { _id: order._id, "email.requestId": order.email.requestId ?? null, "email.status": { $in: ["pending", "queued"] } },
      { $set: { "email.status": "failed", "email.error": reason, "email.changedAt": new Date() } }
    );
    if (!stopped.modifiedCount) throw refuse("It is being sent right now.", "VERSION_CONFLICT");
  }
  const done = await KidsEmailLog.updateOne({ _id: log._id, status: { $in: UNSENT } }, { $set: { status: "stopped", nextAttemptAt: null, nextBy: null, lastError: reason } });
  if (!done.modifiedCount) throw refuse("It is being sent right now.", "VERSION_CONFLICT");
};

/* A failure the admin has dealt with some other way leaves the "needs attention" list. */
export const markHandled = (log, { admin, handled }) => {
  if (!["failed", "stopped"].includes(log.status)) throw refuse("Only a failed or stopped email can be marked as handled.");
  return KidsEmailLog.updateOne({ _id: log._id }, { $set: handled ? { handledAt: new Date(), handledBy: admin.name } : { handledAt: null, handledBy: "" } });
};
