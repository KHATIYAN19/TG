/* A signed-in person's own bookings. */
import mongoose from "mongoose";

import { BOOKING_STATUS as B } from "../../../config/ca/booking.js";
import CaBooking from "../../../models/ca/CaBooking.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaUser from "../../../models/ca/CaUser.js";
import { CaError, handle } from "../../../services/ca/errors.js";
import { getBookingSettings } from "../../../services/ca/booking/settings.js";
import { cancellationQuote } from "../../../services/ca/booking/policy.js";
import { cancelByStudent } from "../../../services/ca/booking/service.js";
import { myView } from "../../../services/ca/booking/views.js";
import { questionsSchema, studentCancelSchema } from "./schemas.js";

/*
  "Mine" = booked while signed in to this account, or booked with this account's email address,
  counted only once that address is verified (so nobody can claim bookings by typing an email).
*/
const mine = (user) => ({
  $or: [{ user: user._id }, ...(user.emailVerifiedAt ? [{ email: user.email }] : [])],
});

const findMine = async (user, id) => {
  const booking = mongoose.isValidObjectId(id) ? await CaBooking.findOne({ _id: id, ...mine(user) }) : null;
  if (!booking) throw new CaError(404, "BOOKING_NOT_FOUND", "Booking not found.");
  return booking;
};

const reply = async (res, booking) => {
  const [session, settings, guide] = await Promise.all([
    CaGuidanceSession.findById(booking.session), getBookingSettings(), CaUser.findById(booking.host).select("guideProfile"),
  ]);
  res.json({ success: true, booking: myView(booking, session, settings, guide?.guideProfile) });
};

export const listMine = handle(async (req, res) => {
  const now = new Date();
  // Unpaid, abandoned attempts are not bookings.
  const bookings = await CaBooking.find({
    $and: [mine(req.caUser), { $or: [{ status: { $in: [B.CONFIRMED, B.CANCELLED] } }, { status: B.PENDING, holdExpiresAt: { $gt: now } }] }],
  }).sort({ "sessionInfo.startsAt": -1 }).limit(200);

  const [sessions, settings, guides] = await Promise.all([
    CaGuidanceSession.find({ _id: { $in: bookings.map((b) => b.session) } }),
    getBookingSettings(),
    CaUser.find({ _id: { $in: bookings.map((b) => b.host) } }).select("guideProfile"),
  ]);
  const guideById = new Map(guides.map((g) => [String(g._id), g.guideProfile]));
  const byId = new Map(sessions.map((s) => [String(s._id), s]));
  res.json({ success: true, bookings: bookings.map((b) => myView(b, byId.get(String(b.session)), settings, guideById.get(String(b.host)))) });
});

export const getMine = handle(async (req, res) => reply(res, await findMine(req.caUser, req.params.id)));

/* What would cancelling give back, right now? */
export const getQuote = handle(async (req, res) => {
  const booking = await findMine(req.caUser, req.params.id);
  const [session, settings] = await Promise.all([CaGuidanceSession.findById(booking.session), getBookingSettings()]);
  res.json({ success: true, quote: cancellationQuote({ booking, session, settings }), autoRefund: settings.autoRefund });
});

export const cancelMine = handle(async (req, res) => {
  const body = studentCancelSchema.parse(req.body || {});
  const booking = await findMine(req.caUser, req.params.id);
  await reply(res, await cancelByStudent(booking._id, { user: req.caUser, ...body }));
});

export const updateQuestions = handle(async (req, res) => {
  const { questions } = questionsSchema.parse(req.body || {});
  const booking = await findMine(req.caUser, req.params.id);
  const session = await CaGuidanceSession.findById(booking.session);
  if (booking.status !== B.CONFIRMED || (session?.startsAt || booking.sessionInfo.startsAt) <= new Date()) {
    throw new CaError(409, "INVALID_STATE", "Questions can be changed only for an upcoming, confirmed booking.");
  }
  booking.questions = questions;
  await CaBooking.updateOne({ _id: booking._id }, { $set: { questions } });
  await reply(res, booking);
});
