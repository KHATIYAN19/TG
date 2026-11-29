/*
  REFUNDS. Money moves here, so:
    - the amount is RESERVED on the booking before the gateway is called, so two clicks, two admins or
      the automatic job can never refund more than was paid;
    - if the gateway never answers, the refund is "unknown" and stays reserved. It is only freed after the
      gateway (or an admin who checked) says it did not happen;
    - a retry reuses the same refund id.
*/
import crypto from "node:crypto";

import CaBooking from "../../../models/ca/CaBooking.js";
import { PaymentError } from "../../payments/index.js";
import { CaError } from "../errors.js";
import { refundStateOf, reservedPaise } from "./policy.js";
import { sendRefund, askRefund } from "./gateway.js";
import { sendRefundUpdate, money } from "./mail.js";

/* Errors after which we KNOW no money moved. Anything else might have gone through. */
const DEFINITE = new Set(["REFUND_UNSUPPORTED", "NOT_REFUNDABLE", "GATEWAY_NOT_CONFIGURED", "INVALID_AMOUNT"]);
const definitelyRefused = (error) => error instanceof PaymentError && (error.status === 400 || DEFINITE.has(error.code));

export const load = async (id) => {
  const booking = await CaBooking.findById(id);
  if (!booking) throw new CaError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  return booking;
};

/*
  Read, change, write back only if nobody else changed the refund list meanwhile.
  `change(booking)` edits the document and may throw.
*/
export const editRefunds = async (id, change) => {
  for (let i = 0; i < 5; i += 1) {
    const booking = await load(id);
    const version = booking.refundVersion;
    const result = await change(booking);
    booking.refundState = refundStateOf(booking);
    const saved = await CaBooking.updateOne(
      { _id: booking._id, refundVersion: version },
      { $set: { refunds: booking.refunds.map((r) => r.toObject?.() || r), refundState: booking.refundState }, $inc: { refundVersion: 1 } }
    );
    if (saved.modifiedCount) return { booking: await load(id), result };
  }
  throw new CaError(409, "CONFLICT", "This booking is being changed. Please try again.");
};

export const syncRefundState = (id) => editRefunds(id, () => {});

const findRefund = (booking, refundId) => {
  const refund = booking.refunds.find((r) => r.refundId === refundId);
  if (!refund) throw new CaError(404, "REFUND_NOT_FOUND", "Refund not found.");
  return refund;
};

/* Write down what we learned. Emails the student the first time it is processing / done. */
const record = async (bookingId, refundId, patch) => {
  const { booking, result } = await editRefunds(bookingId, (b) => {
    const refund = findRefund(b, refundId);
    // A final answer is never overwritten by a late, weaker one.
    if (["processed", "failed"].includes(refund.status)) return { changed: false };
    const before = refund.status;
    Object.assign(refund, patch, { updatedAt: new Date() });
    return { changed: before !== refund.status, before };
  });
  const refund = findRefund(booking, refundId);
  if (result.changed && (refund.status === "processed" || (refund.status === "pending" && result.before === "initiating"))) {
    await sendRefundUpdate(booking, refund);
  }
  return { booking, refund };
};

const callGateway = async (bookingId, refund) => {
  try {
    const answer = await sendRefund(refund, refund.reason || "Booking refund");
    return await record(bookingId, refund.refundId, {
      status: answer.status === "processed" ? "processed" : answer.status === "failed" ? "failed" : "pending",
      gatewayRefundId: answer.refundId, error: "",
    });
  } catch (error) {
    const detail = String(error?.detail || error?.message || "unknown error").slice(0, 300);
    const refused = definitelyRefused(error);
    console.error(`[ca refund] ${refund.refundId} ${refused ? "refused" : "OUTCOME UNKNOWN"}: ${detail}`);
    return record(bookingId, refund.refundId, { status: refused ? "failed" : "unknown", error: detail });
  }
};

/* The payment to give money back from: the booking's own, or a duplicate one. */
const paymentTarget = (booking, gatewayOrderId) => {
  if (!gatewayOrderId || gatewayOrderId === booking.payment.gatewayOrderId) {
    const p = booking.payment;
    return { gateway: p.gateway, mode: p.mode, gatewayOrderId: p.gatewayOrderId, paymentId: p.paymentId, paidPaise: p.paidPaise };
  }
  const duplicate = booking.duplicatePayments.find((d) => d.gatewayOrderId === gatewayOrderId);
  if (!duplicate) throw new CaError(404, "PAYMENT_NOT_FOUND", "That payment is not part of this booking.");
  return { gateway: duplicate.gateway, mode: duplicate.mode, gatewayOrderId, paymentId: duplicate.paymentId, paidPaise: duplicate.amountPaise };
};

const newRefund = (booking, target, extra) => ({
  // <= 23 characters, the shortest limit among the gateways (PayU).
  refundId: `RF${booking.reference.slice(3)}${booking.refunds.length + 1}${crypto.randomBytes(3).toString("hex")}`.slice(0, 23),
  gateway: target.gateway, mode: target.mode, gatewayOrderId: target.gatewayOrderId, paymentId: target.paymentId,
  gatewayRefundId: null, error: "", createdAt: new Date(), updatedAt: new Date(), ...extra,
});

const assertRoom = (booking, target, amountPaise) => {
  if (!target.paidPaise) throw new CaError(409, "NOTHING_PAID", "No payment was received for this booking.");
  const left = target.paidPaise - reservedPaise(booking, target.gatewayOrderId);
  if (amountPaise > left) {
    throw new CaError(409, "REFUND_TOO_HIGH", left > 0 ? `Only ${money(left)} can still be refunded.` : "This payment is already fully refunded.");
  }
};

export const initiateRefund = async (bookingId, { amountPaise, reason = "", by = null, auto = false, gatewayOrderId }) => {
  if (!Number.isInteger(amountPaise) || amountPaise < 100) throw new CaError(400, "INVALID_AMOUNT", "The smallest refund is ₹1.");

  const { result: refund } = await editRefunds(bookingId, (booking) => {
    const target = paymentTarget(booking, gatewayOrderId);
    assertRoom(booking, target, amountPaise);
    const next = newRefund(booking, target, { amountPaise, status: "initiating", reason, initiatedBy: by, auto });
    booking.refunds.push(next);
    return next;
  });
  return callGateway(bookingId, refund);
};

/* Whatever is still owed after a cancellation. Used by "refund automatically". */
export const refundWhatIsOwed = async (bookingId, options) => {
  const booking = await load(bookingId);
  const owed = (booking.cancellation?.refundablePaise || 0) - reservedPaise(booking);
  return owed >= 100 ? initiateRefund(bookingId, { amountPaise: owed, ...options }) : { booking, refund: null };
};

/* A refund made outside the API (for example in the gateway's dashboard). */
export const recordManualRefund = async (bookingId, { amountPaise, note, by, gatewayOrderId }) => {
  const { booking, result } = await editRefunds(bookingId, (b) => {
    const target = paymentTarget(b, gatewayOrderId);
    assertRoom(b, target, amountPaise);
    const next = newRefund(b, target, { amountPaise, status: "processed", manual: true, reason: note, initiatedBy: by });
    b.refunds.push(next);
    return next;
  });
  await sendRefundUpdate(booking, result);
  return { booking, refund: result };
};

/* Ask the gateway how a refund is doing. */
export const checkRefund = async (bookingId, refundId) => {
  const refund = findRefund(await load(bookingId), refundId);
  if (["processed", "failed"].includes(refund.status)) return { booking: await load(bookingId), refund, answer: refund.status };

  let answer;
  try {
    answer = await askRefund(refund);
  } catch (error) {
    throw new CaError(502, "GATEWAY_ERROR", `Could not check with the gateway: ${error.detail || error.message}`);
  }
  // A refund being sent right now may not be listed yet: do not free its money too early.
  const young = Date.now() - new Date(refund.createdAt).getTime() < 2 * 60000;
  if (answer.status === "not_found" && !young) {
    return { ...(await record(bookingId, refundId, { status: "failed", error: "The gateway has no record of this refund." })), answer: "not_found" };
  }
  if (["processed", "pending", "failed"].includes(answer.status)) {
    return { ...(await record(bookingId, refundId, { status: answer.status, ...(answer.gatewayRefundId ? { gatewayRefundId: answer.gatewayRefundId } : {}) })), answer: answer.status };
  }
  return { booking: await load(bookingId), refund, answer: answer.status };
};

/* Send an "unknown" refund again, with the SAME id, after checking it did not already happen. */
export const retryRefund = async (bookingId, refundId) => {
  const before = findRefund(await load(bookingId), refundId);
  if (before.status !== "unknown") throw new CaError(409, "INVALID_STATE", "Only a refund with an unknown outcome can be sent again. For a failed one, start a new refund.");

  const checked = await checkRefund(bookingId, refundId);
  if (checked.refund.status !== "unknown") return checked;
  return callGateway(bookingId, checked.refund);
};

/* An admin confirmed in the gateway's dashboard what happened to a stuck refund. */
export const markRefund = async (bookingId, refundId, { status, note }) => {
  const refund = findRefund(await load(bookingId), refundId);
  if (!["unknown", "pending", "initiating"].includes(refund.status)) throw new CaError(409, "INVALID_STATE", "This refund is already final.");
  return record(bookingId, refundId, { status, error: `Marked by admin: ${note}`.slice(0, 300) });
};
