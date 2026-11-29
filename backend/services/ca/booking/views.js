/* What each audience sees of a booking. Gateway ids and internal errors are for admins only. */
import { BOOKING_STATUS as B, PREPARATION_STAGES, PREPARING_FOR } from "../../../config/ca/booking.js";
import { cancellationQuote, reservedPaise } from "./policy.js";
import { publicGuide } from "../guide.js";

const sessionPart = (booking, session) => ({
  id: booking.session ? String(booking.session) : null,
  slug: session?.slug || null,
  title: session?.title || booking.sessionInfo.title,
  startsAt: session?.startsAt || booking.sessionInfo.startsAt,
  endsAt: session?.endsAt || booking.sessionInfo.endsAt,
  durationMinutes: session?.durationMinutes || booking.sessionInfo.durationMinutes,
});

/* The meeting is shown only to someone holding a CONFIRMED booking, while the session is still on. */
const meetingPart = (booking, session) =>
  booking.status === B.CONFIRMED && session && !session.deletedAt && !["cancelled", "removed", "rejected"].includes(session.status) && session.endsAt > new Date()
    ? { url: session.meeting?.url || "", passcode: session.meeting?.passcode || "", instructions: session.meeting?.instructions || "" }
    : null;

export const customerView = (booking, session, guideProfile = null) => ({
  guide: publicGuide(guideProfile), // their CA record, never their name
  reference: booking.reference,
  status: booking.status,
  holdExpiresAt: booking.status === B.PENDING ? booking.holdExpiresAt : null,
  createdAt: booking.createdAt,
  confirmedAt: booking.confirmedAt,
  name: booking.name,
  email: booking.email,
  phone: `${booking.countryCode} ${booking.mobile}`,
  preparingFor: booking.preparingFor,
  preparingForLabel: PREPARING_FOR[booking.preparingFor],
  stage: booking.stage,
  stageLabel: PREPARATION_STAGES[booking.stage],
  questions: booking.questions,
  session: sessionPart(booking, session),
  meeting: meetingPart(booking, session),
  amountPaise: booking.amountPaise,
  paidPaise: booking.payment.paidPaise,
  paidAt: booking.payment.paidAt,
  cancellation: booking.cancellation?.at
    ? {
        at: booking.cancellation.at, by: booking.cancellation.by, reason: booking.cancellation.reason,
        paidPaise: booking.cancellation.paidPaise, feePaise: booking.cancellation.feePaise,
        refundablePaise: booking.cancellation.refundablePaise,
      }
    : null,
  refundState: booking.refundState,
  refunds: booking.refunds.filter((r) => r.status !== "failed").map((r) => ({
    amountPaise: r.amountPaise,
    status: r.status === "processed" ? "completed" : "in_progress",
    at: r.updatedAt,
  })),
});

/* The signed-in owner also gets the id and whether they can cancel. */
export const myView = (booking, session, settings, guideProfile) => {
  const upcoming = (session?.endsAt || booking.sessionInfo.endsAt) > new Date();
  return {
    id: String(booking._id),
    ...customerView(booking, session, guideProfile),
    upcoming,
    canEditQuestions: booking.status === B.CONFIRMED && (session?.startsAt || booking.sessionInfo.startsAt) > new Date(),
    cancel: cancellationQuote({ booking, session, settings }),
  };
};

export const adminBookingView = (booking, session) => ({
  id: String(booking._id),
  ...customerView(booking, session),
  guideName: booking.sessionInfo.hostName,
  hostId: booking.host ? String(booking.host) : null,
  userId: booking.user ? String(booking.user) : null,
  meetingSentAt: booking.confirmationEmailAt,
  terms: booking.terms,
  rescheduledAt: booking.rescheduledAt,
  payment: {
    gateway: booking.payment.gateway, mode: booking.payment.mode, gatewayOrderId: booking.payment.gatewayOrderId,
    paymentId: booking.payment.paymentId, method: booking.payment.method, paidPaise: booking.payment.paidPaise,
    paidAt: booking.payment.paidAt, confirmedBy: booking.payment.confirmedBy, failureReason: booking.payment.failureReason,
    attempts: booking.payment.attempts.length,
  },
  duplicatePayments: booking.duplicatePayments.map((d) => ({
    gatewayOrderId: d.gatewayOrderId, paymentId: d.paymentId, gateway: d.gateway, amountPaise: d.amountPaise, at: d.at,
    refundedPaise: reservedPaise(booking, d.gatewayOrderId),
  })),
  refundablePaise: Math.max(0, booking.payment.paidPaise - reservedPaise(booking)),
  refunds: booking.refunds.map((r) => ({
    refundId: r.refundId, gatewayRefundId: r.gatewayRefundId, gateway: r.gateway, gatewayOrderId: r.gatewayOrderId,
    amountPaise: r.amountPaise, status: r.status, manual: r.manual, auto: r.auto, reason: r.reason, error: r.error,
    createdAt: r.createdAt, updatedAt: r.updatedAt,
  })),
});
