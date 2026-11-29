/* Admin: every booking, cancellation, refunds and the booking rules. */
import mongoose from "mongoose";

import { BOOKING_STATUS as B, REFUND_STATES } from "../../../config/ca/booking.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { AUDIT, recordAudit, toAuditView } from "../../../services/ca/admin/audit.js";
import CaAuditLog from "../../../models/ca/CaAuditLog.js";
import { can, CA_PERMISSIONS } from "../../../config/ca/roles.js";
import { getBookingSettings, saveBookingSettings } from "../../../services/ca/booking/settings.js";
import { applicableTerms, feeFor, cancellationQuote } from "../../../services/ca/booking/policy.js";
import { cancelByAdmin, checkPayment } from "../../../services/ca/booking/service.js";
import { initiateRefund, recordManualRefund, checkRefund, retryRefund, markRefund, load } from "../../../services/ca/booking/refunds.js";
import { sendConfirmation } from "../../../services/ca/booking/mail.js";
import { adminBookingView } from "../../../services/ca/booking/views.js";
import { paymentStatus } from "../../../services/payments/index.js";
import { fieldError } from "../../../services/ca/guidance/rules.js";
import {
  listSchema, adminCancelSchema, refundSchema, manualRefundSchema, markRefundSchema, bookingSettingsSchema,
} from "./schemas.js";

const find = async (id) => {
  if (!mongoose.isValidObjectId(id)) throw new CaError(400, "INVALID_ID", "Invalid identifier");
  return load(id);
};
const view = async (booking) => adminBookingView(booking, await CaGuidanceSession.findById(booking.session));
const reply = async (res, booking, extra = {}) => res.json({ success: true, booking: await view(booking), ...extra });

const log = (req, action, booking, changes = {}, reason = "") =>
  recordAudit({ req, action, session: booking.session, reason, changes: { booking: booking.reference, ...changes } });

const toPaise = (rupees) => Math.round(rupees * 100);

export const getStats = handle(async (req, res) => {
  const statuses = Object.values(B);
  const [byStatus, byRefund, money] = await Promise.all([
    Promise.all(statuses.map((status) => CaBooking.countDocuments({ status }))),
    Promise.all(REFUND_STATES.map((refundState) => CaBooking.countDocuments({ refundState }))),
    CaBooking.aggregate([
      { $project: {
        paid: "$payment.paidPaise",
        refunded: { $sum: { $map: { input: { $filter: { input: "$refunds", cond: { $eq: ["$$this.status", "processed"] } } }, in: "$$this.amountPaise" } } },
      } },
      { $group: { _id: null, paid: { $sum: "$paid" }, refunded: { $sum: "$refunded" } } },
    ]),
  ]);
  res.json({
    success: true,
    stats: {
      byStatus: Object.fromEntries(statuses.map((s, i) => [s, byStatus[i]])),
      byRefundState: Object.fromEntries(REFUND_STATES.map((s, i) => [s, byRefund[i]])),
      collectedPaise: money[0]?.paid || 0,
      refundedPaise: money[0]?.refunded || 0,
    },
  });
});

export const list = handle(async (req, res) => {
  const { search, status, refundState, sessionId, hostId, page, limit } = listSchema.parse(req.query);
  const filter = {};
  if (status) filter.status = status;
  if (refundState) filter.refundState = refundState;
  if (sessionId) filter.session = sessionId;
  if (hostId) filter.host = hostId;
  if (search) {
    const pattern = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    filter.$or = [{ reference: pattern }, { email: pattern }, { name: pattern }, { mobile: pattern }, { "sessionInfo.title": pattern }];
  }
  const [bookings, total] = await Promise.all([
    CaBooking.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    CaBooking.countDocuments(filter),
  ]);
  const sessions = await CaGuidanceSession.find({ _id: { $in: bookings.map((b) => b.session) } });
  const byId = new Map(sessions.map((s) => [String(s._id), s]));
  res.json({
    success: true,
    bookings: bookings.map((b) => adminBookingView(b, byId.get(String(b.session)))),
    total, page, limit, pages: Math.max(1, Math.ceil(total / limit)),
  });
});

export const getOne = handle(async (req, res) => {
  const booking = await find(req.params.id);
  const [session, settings, logs] = await Promise.all([
    CaGuidanceSession.findById(booking.session),
    getBookingSettings(),
    can(req.caUser, CA_PERMISSIONS.AUDIT_READ)
      ? CaAuditLog.find({ "changes.booking": booking.reference }).sort({ createdAt: -1 }).limit(30)
      : null,
  ]);
  const terms = applicableTerms(booking, settings);
  const paid = booking.payment.paidPaise;
  res.json({
    success: true,
    booking: adminBookingView(booking, session),
    // What each choice in "cancel" would give back, so the screen can show it before confirming.
    cancelOptions: { fullPaise: paid, policyPaise: terms ? paid - feeFor(paid, terms) : paid, policyAvailable: Boolean(terms) },
    studentQuote: cancellationQuote({ booking, session, settings }),
    autoRefund: settings.autoRefund,
    activity: logs ? logs.map(toAuditView) : null,
  });
});

export const cancel = handle(async (req, res) => {
  const booking = await find(req.params.id);
  const body = adminCancelSchema.parse(req.body || {});
  const paid = booking.payment.paidPaise;
  let refundPaise = 0;
  if (body.refund === "full") refundPaise = paid;
  if (body.refund === "custom") {
    refundPaise = toPaise(body.amountInr);
    if (refundPaise > paid) throw fieldError("amountInr", `The student paid ₹${paid / 100}.`, "REFUND_TOO_HIGH", 409);
  }
  if (body.refund === "policy") {
    const terms = applicableTerms(booking, await getBookingSettings());
    refundPaise = terms ? paid - feeFor(paid, terms) : paid;
  }
  // Giving money back, or deciding to keep it, is a money decision.
  if (paid && !can(req.caUser, CA_PERMISSIONS.BOOKINGS_REFUND)) {
    throw new CaError(403, "FORBIDDEN", "Cancelling a paid booking needs the refund permission.");
  }
  const updated = await cancelByAdmin(booking._id, { admin: req.caUser, reason: body.reason, refundPaise });
  await log(req, AUDIT.BOOKING_CANCELLED, updated, { refundPaise, choice: body.refund }, body.reason);
  await reply(res, updated);
});

export const refund = handle(async (req, res) => {
  const found = await find(req.params.id);
  const body = refundSchema.parse(req.body || {});
  const { booking, refund: made } = await initiateRefund(found._id, {
    amountPaise: toPaise(body.amountInr), reason: body.reason, by: req.caUser._id, gatewayOrderId: body.gatewayOrderId,
  });
  await log(req, AUDIT.BOOKING_REFUND_STARTED, booking, { refundId: made.refundId, amountPaise: made.amountPaise, status: made.status }, body.reason);
  await reply(res, booking, { refund: { refundId: made.refundId, status: made.status, error: made.error } });
});

export const manualRefund = handle(async (req, res) => {
  const found = await find(req.params.id);
  const body = manualRefundSchema.parse(req.body || {});
  const { booking, refund: made } = await recordManualRefund(found._id, {
    amountPaise: toPaise(body.amountInr), note: body.note, by: req.caUser._id, gatewayOrderId: body.gatewayOrderId,
  });
  await log(req, AUDIT.BOOKING_REFUND_RECORDED, booking, { refundId: made.refundId, amountPaise: made.amountPaise }, body.note);
  await reply(res, booking);
});

const onRefund = (run) =>
  handle(async (req, res) => {
    const found = await find(req.params.id);
    const { booking, refund: after, answer } = await run(found._id, req.params.refundId, req);
    await log(req, AUDIT.BOOKING_REFUND_UPDATED, booking, { refundId: after.refundId, status: after.status });
    await reply(res, booking, { refund: { refundId: after.refundId, status: after.status, error: after.error }, gatewayAnswer: answer });
  });

export const checkRefundStatus = onRefund((id, refundId) => checkRefund(id, refundId));
export const retry = onRefund((id, refundId) => retryRefund(id, refundId));
export const mark = onRefund((id, refundId, req) => markRefund(id, refundId, markRefundSchema.parse(req.body || {})));

/* Ask the gateway about the payment now (for "I paid but got nothing"). */
export const checkPaymentNow = handle(async (req, res) => {
  const found = await find(req.params.id);
  if (!found.payment.attempts.length) throw new CaError(409, "INVALID_STATE", "No payment was started for this booking.");
  const { booking, progress } = await checkPayment(found, { confirmedBy: "admin" });
  await log(req, AUDIT.BOOKING_PAYMENT_CHECKED, booking, { paid: Boolean(booking.payment.paidAt) });
  await reply(res, booking, { paymentProgress: progress });
});

export const resendEmail = handle(async (req, res) => {
  const booking = await find(req.params.id);
  if (booking.status !== B.CONFIRMED) throw new CaError(409, "INVALID_STATE", "Only a confirmed booking has a confirmation email.");
  const sent = await sendConfirmation(booking, await CaGuidanceSession.findById(booking.session));
  if (!sent) throw new CaError(503, "MAIL_FAILED", "We could not send the email. Please try again.");
  await log(req, AUDIT.BOOKING_EMAIL_RESENT, booking);
  await reply(res, await load(booking._id));
});

/* ---------- rules ---------- */
const gatewayInfo = () => {
  const s = paymentStatus("CA");
  return { current: s.gateway, mode: s.mode, ready: s.ready, configured: s.gateways.filter((g) => g.configured).map((g) => g.id) };
};

export const getSettings = handle(async (req, res) => {
  res.json({ success: true, settings: await getBookingSettings(), payments: gatewayInfo() });
});

export const updateSettings = handle(async (req, res) => {
  const changes = bookingSettingsSchema.parse(req.body || {});
  // Automatic refunds spend money without anyone clicking, so only someone allowed to refund may set money rules.
  if (!can(req.caUser, CA_PERMISSIONS.BOOKINGS_REFUND)) throw new CaError(403, "FORBIDDEN", "You need the refund permission to change these rules.");
  const before = await getBookingSettings();
  const next = { ...before, ...changes };
  if (next.cancelFeeType === "percent" && next.cancelFeeValue > 100) {
    throw fieldError("cancelFeeValue", "A percentage cannot be more than 100.");
  }
  const settings = await saveBookingSettings(changes, req.caUser._id);
  const diff = Object.fromEntries(Object.keys(changes).map((k) => [k, { from: before[k], to: settings[k] }]));
  await recordAudit({ req, action: AUDIT.BOOKING_SETTINGS_UPDATED, changes: diff });
  res.json({ success: true, settings });
});

/* For the host's own sessions (host API): who booked and what they want to ask. No email or phone. */
export const hostBookingsOf = async (sessionId) =>
  (await CaBooking.find({ session: sessionId, status: B.CONFIRMED }).sort({ createdAt: 1 })).map((b) => ({
    reference: b.reference, name: b.name, preparingFor: b.preparingFor, stage: b.stage, questions: b.questions, bookedAt: b.confirmedAt,
  }));
