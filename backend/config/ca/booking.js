/* BOOKING: the choices a student makes, and the rules admins can change. */
const options = (entries) => Object.freeze(Object.fromEntries(entries));

/* "What are you preparing for?" */
export const PREPARING_FOR = options([
  ["foundation", "CA Foundation"],
  ["intermediate", "CA Intermediate"],
  ["final", "CA Final"],
  ["articleship", "Articleship"],
  ["exploring", "Not started yet / exploring CA"],
]);

/* "Where are you right now?" */
export const PREPARATION_STAGES = options([
  ["not_started", "Planning to start"],
  ["just_started", "Just started"],
  ["preparing", "In the middle of preparation"],
  ["revising", "Revising before the exam"],
  ["reattempt", "Preparing for a re-attempt"],
  ["completed", "Cleared this level, deciding what is next"],
]);

export const BOOKING_STATUS = Object.freeze({
  PENDING: "pending_payment", // holds a seat for a few minutes
  CONFIRMED: "confirmed",
  CANCELLED: "cancelled",
  EXPIRED: "expired", // not paid in time; the seat is free again
});

/* none = nothing to give back; due = owed, not started; processing; refunded; failed (needs an admin) */
export const REFUND_STATES = Object.freeze(["none", "due", "processing", "refunded", "failed"]);

export const MAX_QUESTIONS_LENGTH = 2000;

/* Starting values. Admins change them with PUT /api/ca/admin/booking-settings. */
export const DEFAULT_BOOKING_SETTINGS = Object.freeze({
  bookingEnabled: true,
  holdMinutes: 15,
  closeMinutesBefore: 30, // booking closes this long before the start
  cancellationEnabled: false, // off until an admin turns it on
  cancelCutoffHours: 24, // students cannot cancel closer to the start than this
  cancelFeeType: "percent", // "percent" of the amount paid, or "flat" rupees
  cancelFeeValue: 0,
  autoRefund: false, // true = the refund is sent to the gateway as soon as a booking is cancelled
});

export const BOOKING_PAYMENT_PRODUCT = "CA"; // CA_PAYMENT_GATEWAY overrides PAYMENT_GATEWAY
