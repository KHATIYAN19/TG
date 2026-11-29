/*
  Background care, for students who paid and closed the page (and local development, where webhooks cannot
  reach the computer): confirms paid bookings, expires unpaid holds, follows refunds, resends confirmations.
*/
import { BOOKING_STATUS as B } from "../../../config/ca/booking.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { checkPayment } from "./service.js";
import { checkRefund } from "./refunds.js";
import { sendConfirmation } from "./mail.js";

const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;

const safely = async (label, work) => {
  try { await work(); } catch (error) { console.error(`[ca booking job] ${label}:`, error.message); }
};

export const checkOpenPayments = async ({ now = Date.now() } = {}) => {
  const open = await CaBooking.find({
    status: { $in: [B.PENDING, B.EXPIRED] }, "payment.paidAt": null, "payment.attempts.0": { $exists: true },
    createdAt: { $gt: new Date(now - DAY), $lt: new Date(now - MINUTE) },
  }).sort({ "payment.lastCheckedAt": 1 }).limit(25);

  for (const booking of open) {
    // The older it gets, the less often it is asked about (1, 2, 4 ... 60 minutes).
    const wait = Math.min(60, 2 ** Math.min(booking.payment.checks, 6)) * MINUTE;
    const holdOver = booking.status === B.PENDING && booking.holdExpiresAt <= new Date(now);
    if (!holdOver && now - (booking.payment.lastCheckedAt?.getTime() || 0) < wait) continue;
    await safely(booking.reference, async () => {
      const { booking: after } = await checkPayment(booking, { confirmedBy: "background" });
      if (!after.payment.paidAt && after.status === B.PENDING && after.holdExpiresAt <= new Date()) {
        await CaBooking.updateOne({ _id: after._id, status: B.PENDING, "payment.paidAt": null }, { $set: { status: B.EXPIRED } });
      }
    });
  }
};

export const checkOpenRefunds = async () => {
  const waiting = await CaBooking.find({ refundState: "processing" }).sort({ updatedAt: 1 }).limit(25);
  for (const booking of waiting) {
    for (const refund of booking.refunds.filter((r) => ["pending", "initiating", "unknown"].includes(r.status))) {
      if (Date.now() - new Date(refund.updatedAt).getTime() < 5 * MINUTE) continue;
      await safely(refund.refundId, () => checkRefund(booking._id, refund.refundId));
    }
  }
};

export const resendMissedConfirmations = async () => {
  const missed = await CaBooking.find({
    status: B.CONFIRMED, confirmationEmailAt: null, confirmationEmailTries: { $lt: 5 },
    confirmedAt: { $lt: new Date(Date.now() - 2 * MINUTE), $gt: new Date(Date.now() - DAY) },
  }).limit(20);
  for (const booking of missed) {
    await safely(booking.reference, async () => sendConfirmation(booking, await CaGuidanceSession.findById(booking.session)));
  }
};

export const startCaBookingJobs = () => {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    await safely("payments", checkOpenPayments);
    await safely("refunds", checkOpenRefunds);
    await safely("emails", resendMissedConfirmations);
    running = false;
  };
  const timer = setInterval(run, 2 * MINUTE);
  timer.unref();
  return timer;
};
