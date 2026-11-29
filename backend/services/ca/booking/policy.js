/* CANCELLATION AND REFUND ARITHMETIC. Pure functions: no database, no network. All money in paise. */
import { BOOKING_STATUS } from "../../../config/ca/booking.js";

const HOUR_MS = 3600000;

export const termsFrom = (settings) => ({
  cancellationEnabled: settings.cancellationEnabled,
  cancelCutoffHours: settings.cancelCutoffHours,
  cancelFeeType: settings.cancelFeeType,
  cancelFeeValue: settings.cancelFeeValue,
});

export const feeFor = (paidPaise, { cancelFeeType, cancelFeeValue }) => {
  const raw = cancelFeeType === "flat" ? Math.round(cancelFeeValue * 100) : Math.round((paidPaise * cancelFeeValue) / 100);
  return Math.max(0, Math.min(paidPaise, raw));
};

/*
  WHICH TERMS APPLY: the ones shown when the student booked, if they allowed cancelling. Later changes can
  never make them worse. If cancelling was off then and an admin turned it on since, today's terms apply.
*/
export const applicableTerms = (booking, settings) => {
  if (booking.terms?.cancellationEnabled) return booking.terms;
  return settings.cancellationEnabled ? termsFrom(settings) : null;
};

/* Money already returned or on its way for the main payment. */
export const reservedPaise = (booking, gatewayOrderId = booking.payment.gatewayOrderId) =>
  booking.refunds
    .filter((r) => r.status !== "failed" && r.gatewayOrderId === gatewayOrderId)
    .reduce((sum, r) => sum + r.amountPaise, 0);

/*
  Can the student cancel right now, and what would they get back?
  `session` is the live session (its time may have changed since booking).
*/
export const cancellationQuote = ({ booking, session, settings, now = new Date() }) => {
  const startsAt = session?.startsAt || booking.sessionInfo.startsAt;
  const paidPaise = booking.payment.paidPaise || 0;
  const no = (code, message) => ({ canCancel: false, code, message, paidPaise, feePaise: 0, refundPaise: 0 });

  if (booking.status !== BOOKING_STATUS.CONFIRMED) return no("NOT_CONFIRMED", "Only a confirmed booking can be cancelled.");
  if (startsAt <= now) return no("SESSION_STARTED", "This session has already started.");

  const already = reservedPaise(booking);
  const yes = (feePaise, extra) => ({
    canCancel: true, paidPaise, feePaise, alreadyRefundedPaise: already,
    refundPaise: Math.max(0, paidPaise - feePaise - already), ...extra,
  });

  // The time was moved after they booked: they may leave with everything.
  if (booking.rescheduledAt) {
    return yes(0, { rescheduled: true, message: "The time of this session changed after you booked, so you can cancel for a full refund." });
  }

  const terms = applicableTerms(booking, settings);
  if (!terms) return no("CANCELLATION_DISABLED", "Cancellation is not available for this booking.");

  const deadline = new Date(startsAt.getTime() - terms.cancelCutoffHours * HOUR_MS);
  if (now > deadline) {
    return no("CANCELLATION_CLOSED", `Cancellation closed ${terms.cancelCutoffHours} hours before the session.`);
  }

  return yes(feeFor(paidPaise, terms), {
    rescheduled: false,
    deadline,
    feeType: terms.cancelFeeType,
    feeValue: terms.cancelFeeValue,
    cutoffHours: terms.cancelCutoffHours,
  });
};

/* The one place refundState is decided. */
export const refundStateOf = (booking) => {
  const live = booking.refunds.filter((r) => r.status !== "failed");
  const main = reservedPaise(booking);
  const owed = (booking.cancellation?.at ? booking.cancellation.refundablePaise : 0) - main;
  const lastFailed = booking.refunds.at(-1)?.status === "failed";

  if (live.some((r) => r.status !== "processed")) return "processing";
  if (owed > 0) return lastFailed ? "failed" : "due";
  const unpaidDuplicate = booking.duplicatePayments.some((d) => reservedPaise(booking, d.gatewayOrderId) < d.amountPaise);
  if (unpaidDuplicate) return lastFailed ? "failed" : "due";
  if (live.length) return "refunded";
  return lastFailed ? "failed" : "none";
};
