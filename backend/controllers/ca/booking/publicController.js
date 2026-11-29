/* Booking without logging in. After creation, only the holder of the private key can see or change it. */
import { MAX_QUESTIONS_LENGTH, PREPARATION_STAGES, PREPARING_FOR } from "../../../config/ca/booking.js";
import CaGuidanceSession from "../../../models/ca/CaGuidanceSession.js";
import CaUser from "../../../models/ca/CaUser.js";
import { handle } from "../../../services/ca/errors.js";
import { getBookingSettings } from "../../../services/ca/booking/settings.js";
import { createBooking, findByKey, payAgain, releaseHold, checkPayment } from "../../../services/ca/booking/service.js";
import { customerView } from "../../../services/ca/booking/views.js";
import { createBookingSchema, keySchema, verifySchema } from "./schemas.js";

const asList = (object) => Object.entries(object).map(([k, label]) => ({ key: k, label }));
const sessionOf = (booking) => CaGuidanceSession.findById(booking.session);
const view = async (booking) => {
  const [session, guide] = await Promise.all([sessionOf(booking), CaUser.findById(booking.host).select("guideProfile")]);
  return customerView(booking, session, guide?.guideProfile);
};

export const getBookingOptions = handle(async (req, res) => {
  const s = await getBookingSettings();
  res.json({
    success: true,
    preparingFor: asList(PREPARING_FOR),
    stages: asList(PREPARATION_STAGES),
    maxQuestionsLength: MAX_QUESTIONS_LENGTH,
    bookingEnabled: s.bookingEnabled,
    holdMinutes: s.holdMinutes,
    cancellation: s.cancellationEnabled
      ? { enabled: true, cutoffHours: s.cancelCutoffHours, feeType: s.cancelFeeType, feeValue: s.cancelFeeValue }
      : { enabled: false },
  });
});

export const create = handle(async (req, res) => {
  const data = createBookingSchema.parse(req.body || {});
  const { booking, key, checkout } = await createBooking({ data, user: req.caUser });
  res.status(201).json({ success: true, booking: await view(booking), key, checkout });
});

/* Where is my booking? Also asks the gateway, so a paid booking confirms even if every webhook is lost.
   POST, so the private key never appears in a web address or server log. */
export const status = handle(async (req, res) => {
  const { key, proof } = verifySchema.parse(req.body || {});
  let booking = await findByKey(req.params.reference, key);
  let progress = "none";
  const recently = Date.now() - (booking.payment.lastCheckedAt?.getTime() || 0) < 4000;
  if (!booking.payment.paidAt && booking.payment.attempts.length && (proof || !recently)) {
    ({ booking, progress } = await checkPayment(booking, { proof, confirmedBy: proof ? "browser" : "status" }));
  }
  res.json({ success: true, booking: await view(booking), paymentProgress: progress });
});

export const pay = handle(async (req, res) => {
  const { key } = keySchema.parse(req.body || {});
  const { booking, checkout } = await payAgain(req.params.reference, key);
  res.json({ success: true, booking: await view(booking), checkout });
});

export const release = handle(async (req, res) => {
  const { key } = keySchema.parse(req.body || {});
  res.json({ success: true, booking: await view(await releaseHold(req.params.reference, key)) });
});
