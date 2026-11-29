/* Booking emails. Sending never blocks or undoes the booking action itself. */
import { CA_PRODUCT } from "../../../config/ca/product.js";
import { PREPARATION_STAGES, PREPARING_FOR } from "../../../config/ca/booking.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import CaUser from "../../../models/ca/CaUser.js";
import { greeting, notice, sendCaMail, whenIst } from "../mail.js";
import { siteUrl } from "./urls.js";
import { bookingKey } from "./key.js";

export const money = (paise) => `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: paise % 100 ? 2 : 0 })}`;

const send = (to, message, label) =>
  sendCaMail(to, message).then(() => true).catch((error) => {
    console.error(`[ca booking] ${label} email failed:`, error.message);
    return false;
  });

const meetingLines = (meeting) => [
  `Meeting link: ${meeting.url}`,
  ...(meeting.passcode ? [`Passcode: ${meeting.passcode}`] : []),
  ...(meeting.instructions ? [`How to join: ${meeting.instructions}`] : []),
];

/* The private link opens the booking without signing in. The key sits after "#", which browsers never
   send to a server, so it stays out of web logs. Cancelling still needs a sign-in. */
const manageLines = (booking) => [
  `View your booking any time (no login needed): ${siteUrl()}/booking/status?ref=${booking.reference}#k=${bookingKey(booking.reference)}`,
  `To change your questions or cancel, sign in to ${CA_PRODUCT.name} with this email address and open My bookings: ${siteUrl()}/my-bookings`,
  "Please don't forward this email: the link shows your meeting details.",
];

/* The confirmation with the meeting details. Retried by the background job until it goes out. */
export const sendConfirmation = async (booking, session) => {
  await CaBooking.updateOne({ _id: booking._id }, { $inc: { confirmationEmailTries: 1 } });
  const s = booking.sessionInfo;
  const ok = await send(
    booking.email,
    notice("Your guidance session is booked", [
      greeting(booking.name),
      `Your booking ${booking.reference} is confirmed.`,
      `Session: ${s.title}`,
      `When: ${whenIst(session?.startsAt || s.startsAt)} (${s.durationMinutes} minutes)`,
      ...(session?.meeting?.url ? meetingLines(session.meeting) : ["The meeting link will be sent to you before the session."]),
      booking.amountPaise ? `Paid: ${money(booking.amountPaise)}` : "This session is free.",
      booking.questions ? `Your questions: ${booking.questions}` : "Tip: add your questions in My bookings so your guide can prepare.",
      ...manageLines(booking),
    ]),
    "confirmation"
  );
  if (ok) await CaBooking.updateOne({ _id: booking._id }, { $set: { confirmationEmailAt: new Date() } });
  return ok;
};

/* The host learns who is coming and what they want to ask. Their email and phone are not shared. */
export const tellHost = async (booking, event) => {
  const host = await CaUser.findById(booking.host).select("email name");
  if (!host) return;
  const title = event === "booked" ? "New booking for your session" : "A booking was cancelled";
  await send(host.email, notice(title, [
    greeting(host.name),
    `${booking.name} ${event === "booked" ? "booked" : "cancelled their booking for"} "${booking.sessionInfo.title}" on ${whenIst(booking.sessionInfo.startsAt)}.`,
    ...(event === "booked" ? [
      `Preparing for: ${PREPARING_FOR[booking.preparingFor]}`,
      `Where they are: ${PREPARATION_STAGES[booking.stage]}`,
      `Their questions: ${booking.questions || "(none yet)"}`,
    ] : []),
  ]), "host");
};

export const sendCancellation = (booking, { autoRefundStarted }) => {
  const c = booking.cancellation;
  const byWhom = c.by === "student" ? "You cancelled your booking." : "Your booking was cancelled.";
  const refund = c.refundablePaise > 0
    ? `Refund: ${money(c.refundablePaise)} to your original payment method. ${autoRefundStarted ? "It has been started and usually arrives in 5 to 7 working days." : "Our team will process it and email you."}`
    : c.paidPaise ? "No refund is due for this cancellation." : "Nothing was charged.";
  return send(booking.email, notice("Your booking is cancelled", [
    greeting(booking.name),
    `${byWhom} Reference ${booking.reference}: "${booking.sessionInfo.title}" on ${whenIst(booking.sessionInfo.startsAt)}.`,
    ...(c.by !== "student" && c.reason ? [`Reason: ${c.reason}`] : []),
    ...(c.paidPaise ? [`Paid: ${money(c.paidPaise)}`, `Cancellation fee: ${money(c.feePaise)}`] : []),
    refund,
  ]), "cancellation");
};

export const sendRefundUpdate = (booking, refund) =>
  send(booking.email, notice(refund.status === "processed" ? "Your refund is complete" : "Your refund is on its way", [
    greeting(booking.name),
    `A refund of ${money(refund.amountPaise)} for booking ${booking.reference} ${refund.status === "processed" ? "has been completed" : "has been started"}.`,
    "It goes back to the payment method you used. Banks usually take 5 to 7 working days to show it.",
  ]), "refund");

export const sendSessionChanged = (booking, session, { timeChanged }) =>
  send(booking.email, notice(timeChanged ? "Your session has a new time" : "Your meeting details changed", [
    greeting(booking.name),
    `The details of "${session.title}" (booking ${booking.reference}) have changed.`,
    `When: ${whenIst(session.startsAt)} (${session.durationMinutes} minutes)`,
    ...(session.meeting?.url ? meetingLines(session.meeting) : []),
    ...(timeChanged ? ["If the new time does not suit you, you can cancel for a full refund from My bookings."] : []),
    ...manageLines(booking),
  ]), "change");
