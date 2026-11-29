import { api } from "../api/client.js";
import { useFetch } from "../hooks/useFetch.js";
import { formatMoney } from "../lib/format.js";

export const useBookingOptions = () => useFetch(() => api("/bookings/options", { method: "GET" }), "booking-options");

/* The cancellation rules in one sentence, shown before anyone pays. */
export const policyText = (c, amountPaise) => {
  if (!amountPaise) return c?.enabled ? `You can cancel up to ${c.cutoffHours} hours before the session.` : "Cancellation is not available for this booking.";
  if (!c?.enabled) return "This booking cannot be cancelled or refunded. If the session is cancelled by us or the guide, you get a full refund.";
  const fee = c.feeType === "flat" ? Math.min(amountPaise, c.feeValue * 100) : Math.round((amountPaise * c.feeValue) / 100);
  return `You can cancel up to ${c.cutoffHours} hours before the session. ${fee ? `A fee of ${formatMoney(fee)} is kept and ${formatMoney(amountPaise - fee)} is refunded.` : "You get a full refund."} If we or the guide cancel, you always get everything back.`;
};

/* The private key of a booking made in this browser, so its status can be shown without logging in. */
const KEY = (reference) => `ca.booking.${reference}`;
export const saveBookingKey = (reference, key) => {
  try { localStorage.setItem(KEY(reference), key); } catch { /* storage blocked: the email still has everything */ }
};
export const readBookingKey = (reference) => {
  try { return localStorage.getItem(KEY(reference)); } catch { return null; }
};
