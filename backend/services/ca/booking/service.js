/*
  BOOKINGS. Three rules:
    1. The price comes from the database, never from the browser.
    2. A booking is confirmed only after the gateway itself confirms the money AND the amount.
    3. Seats are counted under a per-session lock, so the last seat can only be sold once.
*/
import crypto from "node:crypto";
import mongoose from "mongoose";

import { BOOKING_STATUS as B } from "../../../config/ca/booking.js";
import { GUIDANCE_STATUS as G } from "../../../config/ca/guidance.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { hashToken, secureEqual } from "../../../utils/authUtils.js";
import CaUser from "../../../models/ca/CaUser.js";
import { bookingKey } from "./key.js";
import { CaError } from "../errors.js";
import { withLock } from "../guidance/lock.js";
import { publicPipeline } from "../guidance/queries.js";
import { getBookingSettings } from "./settings.js";
import { termsFrom, cancellationQuote } from "./policy.js";
import { startPayment, askGateway, asCaError } from "./gateway.js";
import { refundWhatIsOwed, syncRefundState, load } from "./refunds.js";
import { sendConfirmation, sendCancellation, sendSessionChanged, tellHost } from "./mail.js";

const MAX_PENDING_PER_EMAIL = 3;
const MAX_ATTEMPTS = 6;
const MIN_PAYABLE_PAISE = 100;

const withSessionLock = (sessionId, work) => withLock(`booking:${sessionId}`, work, { seconds: 30, waitMs: 4000 });

/* Seats in use: confirmed, plus unpaid ones whose hold has not run out. */
export const seatFilter = (now = new Date()) => ({
  $or: [{ status: B.CONFIRMED }, { status: B.PENDING, holdExpiresAt: { $gt: now } }],
});

export const seatsTakenBySession = async (sessionIds) => {
  const rows = await CaBooking.aggregate([
    { $match: { session: { $in: sessionIds.map((id) => new mongoose.Types.ObjectId(String(id))) }, ...seatFilter() } },
    { $group: { _id: "$session", n: { $sum: 1 } } },
  ]);
  return new Map(rows.map((r) => [String(r._id), r.n]));
};

const countSeats = (sessionId, except) =>
  CaBooking.countDocuments({ session: sessionId, ...seatFilter(), ...(except ? { _id: { $ne: except } } : {}) });

export const countConfirmed = (sessionId) => CaBooking.countDocuments({ session: sessionId, status: B.CONFIRMED });

/* May a NEW booking be made? One slot is for one student. */
export const bookingState = (session, taken, settings, now = new Date()) => {
  let reason = null;
  if (taken) reason = "This slot is already booked.";
  else if (!settings.bookingEnabled) reason = "Booking is paused right now.";
  else if (session.startsAt.getTime() - settings.closeMinutesBefore * 60000 <= now.getTime()) reason = "Booking for this slot has closed.";
  return { taken: Boolean(taken), bookable: !reason, closedReason: reason };
};

/* Is the session still going to happen for people who already booked it? */
export const sessionIsOn = (session) =>
  Boolean(session && !session.deletedAt && ![G.CANCELLED, G.REMOVED, G.REJECTED].includes(session.status));

const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // no 0/O, 1/I/L
const newReference = () => `CAB${[...crypto.randomBytes(8)].map((n) => ALPHABET[n % ALPHABET.length]).join("")}`;
const newOrderRef = (booking) => `${booking.reference}_${booking.payment.attempts.length + 1}_${crypto.randomBytes(3).toString("hex")}`;

const holdUntil = (settings, startsAt) => new Date(Math.min(Date.now() + settings.holdMinutes * 60000, startsAt.getTime()));

/* ---------- guest access ---------- */
export const findByKey = async (reference, key) => {
  const booking = await CaBooking.findOne({ reference: String(reference) }).select("+accessHash");
  if (!booking || !key || !secureEqual(booking.accessHash, hashToken(String(key)))) {
    throw new CaError(404, "BOOKING_NOT_FOUND", "We couldn't find that booking.");
  }
  return booking;
};

/* ---------- start a payment ---------- */
const openCheckout = async (booking) => {
  const orderRef = newOrderRef(booking);
  let started;
  try {
    started = await startPayment(booking, { orderRef });
  } catch (error) {
    // Free the seat at once: they could not even reach the payment window.
    await CaBooking.updateOne(
      { _id: booking._id, status: B.PENDING },
      { $set: { status: B.EXPIRED, holdExpiresAt: new Date(), "payment.failureReason": error.code || "CREATE_FAILED" } }
    );
    throw asCaError(error);
  }
  await CaBooking.updateOne(
    { _id: booking._id },
    {
      $set: { "payment.gateway": started.gateway, "payment.mode": started.mode, "payment.gatewayOrderId": started.gatewayOrderId, "payment.failureReason": null },
      $push: { "payment.attempts": { gateway: started.gateway, mode: started.mode, orderRef, gatewayOrderId: started.gatewayOrderId, createdAt: new Date() } },
    }
  );
  return started.checkout;
};

/* ---------- confirm (the only way to "confirmed") ---------- */
const afterConfirmed = async (booking, session) => {
  await sendConfirmation(booking, session);
  await tellHost(booking, "booked");
};

/* Cancel in the database, then refund if the admin chose automatic refunds, then email. */
const finishCancellation = async (bookingId, { notifyHost = false } = {}) => {
  const settings = await getBookingSettings();
  await syncRefundState(bookingId);
  let booking = await load(bookingId);
  let autoRefundStarted = false;
  if (settings.autoRefund && booking.cancellation.refundablePaise > 0) {
    const { refund } = await refundWhatIsOwed(bookingId, { auto: true, reason: "Automatic refund after cancellation" })
      .catch((error) => { console.error("[ca booking] automatic refund:", booking.reference, error.message); return {}; });
    autoRefundStarted = Boolean(refund && ["pending", "processed"].includes(refund.status));
    booking = await load(bookingId);
  }
  await sendCancellation(booking, { autoRefundStarted });
  if (notifyHost) await tellHost(booking, "cancelled");
  return booking;
};

const cancelDoc = ({ by, byUser = null, reason, paidPaise, feePaise, refundablePaise }) =>
  ({ at: new Date(), by, byUser, reason, paidPaise, feePaise, refundablePaise });

/* The gateway says this attempt was paid. Safe to call any number of times. */
export const settle = async (bookingId, attempt, result, confirmedBy) => {
  const first = await load(bookingId);
  const outcome = await withSessionLock(first.session, async () => {
    const booking = await load(bookingId);

    if (booking.payment.paidAt) {
      const known = booking.payment.gatewayOrderId === attempt.gatewayOrderId ||
        booking.duplicatePayments.some((d) => d.gatewayOrderId === attempt.gatewayOrderId);
      if (!known) {
        console.error(`[ca booking] ${booking.reference} was paid TWICE (${attempt.gatewayOrderId}): refund one`);
        await CaBooking.updateOne({ _id: booking._id, "duplicatePayments.gatewayOrderId": { $ne: attempt.gatewayOrderId } }, {
          $push: { duplicatePayments: { gateway: attempt.gateway, mode: attempt.mode, gatewayOrderId: attempt.gatewayOrderId, paymentId: result.paymentId, amountPaise: result.amountPaise, at: new Date() } },
        });
        await syncRefundState(booking._id);
      }
      return { kind: "already" };
    }

    const session = await CaGuidanceSession.findById(booking.session);
    const paid = {
      "payment.gateway": attempt.gateway, "payment.mode": attempt.mode, "payment.gatewayOrderId": attempt.gatewayOrderId,
      "payment.paymentId": result.paymentId || null, "payment.method": result.method || null,
      "payment.paidPaise": booking.amountPaise, "payment.paidAt": new Date(), "payment.confirmedBy": confirmedBy,
      "payment.failureReason": null, holdExpiresAt: null,
    };

    // The money may arrive late: after the hold ran out, or after the session was cancelled.
    const stillWanted = booking.status !== B.CANCELLED && sessionIsOn(session) && session.startsAt > new Date();
    const seatFree = stillWanted && (await countSeats(booking.session, booking._id)) === 0;

    if (seatFree) {
      const done = await CaBooking.updateOne(
        { _id: booking._id, "payment.paidAt": null },
        { $set: { ...paid, status: B.CONFIRMED, confirmedAt: new Date() } }
      );
      return { kind: done.modifiedCount ? "confirmed" : "already", session };
    }

    const reason = !stillWanted ? "The session was no longer available when the payment arrived."
      : "This slot was booked by someone else before the payment arrived.";
    const done = await CaBooking.updateOne(
      { _id: booking._id, "payment.paidAt": null },
      { $set: { ...paid, status: B.CANCELLED, cancellation: cancelDoc({ by: "system", reason, paidPaise: booking.amountPaise, feePaise: 0, refundablePaise: booking.amountPaise }) } }
    );
    return { kind: done.modifiedCount ? "refund" : "already" };
  });

  // Emails and refunds happen outside the lock.
  if (outcome.kind === "confirmed") await afterConfirmed(await load(bookingId), outcome.session);
  if (outcome.kind === "refund") await finishCancellation(bookingId);
  return load(bookingId);
};

/*
  Ask the gateway about a booking's payment attempts (newest first).
  Returns { booking, progress }: progress "processing" = money may be on its way.
*/
export const checkPayment = async (booking, { proof, confirmedBy }) => {
  let current = booking;
  let progress = "none";
  const attempts = [...booking.payment.attempts].reverse();

  for (const [i, attempt] of attempts.entries()) {
    if (current.payment.paidAt && current.payment.gatewayOrderId === attempt.gatewayOrderId) continue;
    let result;
    try {
      result = await askGateway(current, attempt, i === 0 ? proof : undefined);
    } catch (error) {
      progress = "unknown";
      console.error("[ca booking] payment check:", current.reference, error.message);
      continue;
    }
    if (result.status === "paid") {
      if (result.currency && result.currency !== current.currency) {
        console.error(`[ca booking] ${current.reference}: paid in ${result.currency}, expected ${current.currency}`);
        continue;
      }
      current = await settle(current._id, attempt, result, confirmedBy);
    } else if (result.reason === "AMOUNT_MISMATCH") {
      console.error(`[ca booking] ${current.reference}: amount mismatch, needs a person to look`);
      await CaBooking.updateOne({ _id: current._id }, { $set: { "payment.failureReason": "AMOUNT_MISMATCH" } });
    } else if (result.progress === "processing" || progress === "unknown") {
      progress = result.progress || progress;
    }
  }
  await CaBooking.updateOne({ _id: current._id }, { $set: { "payment.lastCheckedAt": new Date() }, $inc: { "payment.checks": 1 } });
  return { booking: await load(current._id), progress };
};

/* ---------- create ---------- */
export const createBooking = async ({ data, user }) => {
  const settings = await getBookingSettings();
  if (!settings.bookingEnabled) throw new CaError(403, "BOOKING_PAUSED", "Booking is paused right now.");
  if (!mongoose.isValidObjectId(data.sessionId)) throw new CaError(404, "SESSION_NOT_FOUND", "This session is not available.");

  const reference = newReference();
  const key = bookingKey(reference);
  const booking = await withSessionLock(data.sessionId, async () => {
    const [found] = await CaGuidanceSession.aggregate([...publicPipeline([{ _id: new mongoose.Types.ObjectId(data.sessionId) }]), { $limit: 1 }]);
    if (!found) throw new CaError(404, "SESSION_NOT_FOUND", "This session is not available.");

    const amountPaise = found.priceInr * 100;
    if (data.priceInr !== found.priceInr) {
      throw new CaError(409, "PRICE_CHANGED", "The price of this session changed. Please check it and try again.", { priceInr: found.priceInr });
    }
    if (amountPaise > 0 && amountPaise < MIN_PAYABLE_PAISE) throw new CaError(409, "NOT_BOOKABLE", "This session cannot be paid for.");

    if (await CaBooking.exists({ session: found._id, email: data.email, status: B.CONFIRMED })) {
      throw new CaError(409, "ALREADY_BOOKED", "This email already has a booking for this session. Check your email or My bookings.");
    }
    const state = bookingState(found, await countSeats(found._id), settings);
    if (!state.bookable) throw new CaError(409, state.taken ? "SLOT_TAKEN" : "BOOKING_CLOSED", state.closedReason);

    const pending = await CaBooking.countDocuments({ email: data.email, status: B.PENDING, holdExpiresAt: { $gt: new Date() } });
    if (pending >= MAX_PENDING_PER_EMAIL) {
      throw new CaError(429, "TOO_MANY_PENDING", "You have several unpaid bookings. Finish or wait for them to expire first.");
    }

    const { sessionId, priceInr, acceptTerms, ...person } = data;
    return CaBooking.create({
      ...person,
      reference,
      accessHash: hashToken(key),
      session: found._id,
      host: found.host._id,
      user: user?._id || null,
      // The guide's name is kept for ADMIN records only; students are never sent it.
      sessionInfo: {
        title: found.title, startsAt: found.startsAt, endsAt: found.endsAt, durationMinutes: found.durationMinutes,
        hostName: (await CaUser.findById(found.host._id).select("name"))?.name || "",
      },
      amountPaise,
      status: amountPaise ? B.PENDING : B.CONFIRMED,
      holdExpiresAt: amountPaise ? holdUntil(settings, found.startsAt) : null,
      confirmedAt: amountPaise ? null : new Date(),
      terms: termsFrom(settings),
      payment: amountPaise ? {} : { gateway: "free" },
    });
  });

  if (!booking.amountPaise) {
    await afterConfirmed(booking, await CaGuidanceSession.findById(booking.session));
    return { booking: await load(booking._id), key, checkout: null };
  }
  const checkout = await openCheckout(booking);
  return { booking: await load(booking._id), key, checkout };
};

/* ---------- pay again / give up ---------- */
export const payAgain = async (reference, key) => {
  let booking = await findByKey(reference, key);
  if (booking.status === B.CONFIRMED) return { booking, checkout: null };
  if (booking.status === B.CANCELLED) throw new CaError(409, "INVALID_STATE", "This booking was cancelled.");

  // First make sure the earlier attempt did not already succeed.
  const checked = await checkPayment(booking, { confirmedBy: "retry" });
  booking = checked.booking;
  if (booking.payment.paidAt) return { booking, checkout: null };
  if (checked.progress !== "none") {
    throw new CaError(409, "PAYMENT_IN_PROGRESS", "Your earlier payment is still being confirmed. Please wait a few minutes before paying again.");
  }
  if (booking.payment.attempts.length >= MAX_ATTEMPTS) throw new CaError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Please make a new booking later.");

  await withSessionLock(booking.session, async () => {
    const settings = await getBookingSettings();
    const [session] = await CaGuidanceSession.aggregate([...publicPipeline([{ _id: booking.session }]), { $limit: 1 }]);
    if (!session) throw new CaError(404, "SESSION_NOT_FOUND", "This session is no longer available.");
    if (session.priceInr * 100 !== booking.amountPaise) throw new CaError(409, "PRICE_CHANGED", "The price changed. Please make a new booking.");
    const state = bookingState(session, await countSeats(session._id, booking._id), settings);
    if (!state.bookable) throw new CaError(409, state.taken ? "SLOT_TAKEN" : "BOOKING_CLOSED", state.closedReason);
    await CaBooking.updateOne({ _id: booking._id, "payment.paidAt": null }, { $set: { status: B.PENDING, holdExpiresAt: holdUntil(settings, session.startsAt) } });
  });
  const checkout = await openCheckout(await load(booking._id));
  return { booking: await load(booking._id), checkout };
};

/* The student closed the window and wants the seat freed. */
export const releaseHold = async (reference, key) => {
  const booking = await findByKey(reference, key);
  const { booking: checked, progress } = await checkPayment(booking, { confirmedBy: "release" });
  if (checked.status === B.PENDING && progress === "none") {
    await CaBooking.updateOne({ _id: checked._id, status: B.PENDING, "payment.paidAt": null }, { $set: { status: B.EXPIRED, holdExpiresAt: new Date() } });
  }
  return load(checked._id);
};

/* ---------- cancel ---------- */

/* By the student. `expectedRefundPaise` is what the screen showed: if it changed, they must look again. */
export const cancelByStudent = async (bookingId, { user, reason, expectedRefundPaise }) => {
  const first = await load(bookingId);
  await withSessionLock(first.session, async () => {
    const booking = await load(bookingId);
    const [settings, session] = await Promise.all([getBookingSettings(), CaGuidanceSession.findById(booking.session)]);
    const quote = cancellationQuote({ booking, session, settings });
    if (!quote.canCancel) throw new CaError(409, quote.code, quote.message);
    if (quote.refundPaise !== expectedRefundPaise) {
      throw new CaError(409, "QUOTE_CHANGED", "The refund amount changed. Please check it again.", { quote });
    }
    const done = await CaBooking.updateOne({ _id: booking._id, status: B.CONFIRMED, refundVersion: booking.refundVersion }, {
      $set: {
        status: B.CANCELLED,
        cancellation: cancelDoc({
          by: "student", byUser: user._id, reason, paidPaise: quote.paidPaise, feePaise: quote.feePaise,
          refundablePaise: quote.refundPaise + (quote.alreadyRefundedPaise || 0),
        }),
      },
    });
    if (!done.modifiedCount) throw new CaError(409, "CONFLICT", "This booking just changed. Please reload.");
  });
  return finishCancellation(bookingId, { notifyHost: true });
};

/* By an admin. `refundPaise` = how much of the amount paid should come back in total. */
export const cancelByAdmin = async (bookingId, { admin, reason, refundPaise }) => {
  const first = await load(bookingId);
  await withSessionLock(first.session, async () => {
    const booking = await load(bookingId);
    if (![B.CONFIRMED, B.PENDING].includes(booking.status)) throw new CaError(409, "INVALID_STATE", "This booking is not active.");
    const paid = booking.payment.paidPaise;
    const total = Math.min(paid, refundPaise);
    const done = await CaBooking.updateOne({ _id: booking._id, status: booking.status }, {
      $set: { status: B.CANCELLED, holdExpiresAt: null, cancellation: cancelDoc({ by: "admin", byUser: admin._id, reason, paidPaise: paid, feePaise: paid - total, refundablePaise: total }) },
    });
    if (!done.modifiedCount) throw new CaError(409, "CONFLICT", "This booking just changed. Please reload.");
  });
  return finishCancellation(bookingId, { notifyHost: true });
};

/* ---------- when the SESSION changes (called by services/ca/guidance/lifecycle.js) ---------- */

/* The session will not happen: every booking is cancelled with a FULL refund. Never throws. */
export const cancelBookingsForSession = async (sessionId, reason) => {
  try {
    const ids = await withSessionLock(sessionId, async () => {
      const open = await CaBooking.find({ session: sessionId, status: { $in: [B.CONFIRMED, B.PENDING] } });
      const cancelled = [];
      for (const booking of open) {
        const paid = booking.payment.paidPaise;
        const done = await CaBooking.updateOne({ _id: booking._id, status: booking.status }, {
          $set: { status: B.CANCELLED, holdExpiresAt: null, cancellation: cancelDoc({ by: "system", reason, paidPaise: paid, feePaise: 0, refundablePaise: paid }) },
        });
        // Unpaid holds are closed quietly.
        if (done.modifiedCount && booking.status === B.CONFIRMED) cancelled.push(booking._id);
      }
      return cancelled;
    });
    for (const id of ids) await finishCancellation(id);
    return ids.length;
  } catch (error) {
    console.error(`[ca booking] could not cancel bookings of session ${sessionId}:`, error.message);
    return 0;
  }
};

/* Time or meeting link changed: tell everyone booked. A new time also allows a free cancellation. */
export const bookingsSessionChanged = async (session, { timeChanged }) => {
  try {
    const booked = await CaBooking.find({ session: session._id, status: B.CONFIRMED });
    for (const booking of booked) {
      await CaBooking.updateOne({ _id: booking._id }, {
        $set: {
          "sessionInfo.title": session.title, "sessionInfo.startsAt": session.startsAt, "sessionInfo.endsAt": session.endsAt,
          "sessionInfo.durationMinutes": session.durationMinutes, ...(timeChanged ? { rescheduledAt: new Date() } : {}),
        },
      });
      await sendSessionChanged(booking, session, { timeChanged });
    }
  } catch (error) {
    console.error(`[ca booking] could not tell students about session ${session._id}:`, error.message);
  }
};
