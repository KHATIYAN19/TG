import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { BOOKING_STATUS, PREPARATION_STAGES, PREPARING_FOR, REFUND_STATES, MAX_QUESTIONS_LENGTH } from "../../config/ca/booking.js";

const { Schema } = mongoose;
const ref = (model) => ({ type: Schema.Types.ObjectId, ref: model, default: null });

const attemptSchema = new Schema(
  { gateway: String, mode: String, orderRef: String, gatewayOrderId: String, createdAt: Date },
  { _id: false }
);

const refundSchema = new Schema(
  {
    refundId: { type: String, required: true }, // ours; sent to the gateway so a retry cannot pay twice
    amountPaise: { type: Number, required: true },
    // initiating -> pending -> processed | failed;  unknown = the gateway never answered
    status: { type: String, enum: ["initiating", "pending", "processed", "failed", "unknown"], required: true },
    gateway: String,
    mode: String,
    gatewayOrderId: String,
    paymentId: String,
    gatewayRefundId: { type: String, default: null },
    manual: { type: Boolean, default: false }, // done outside the API and recorded by an admin
    auto: { type: Boolean, default: false },
    reason: { type: String, default: "" },
    error: { type: String, default: "" }, // for admins only
    initiatedBy: ref("CaUser"),
    createdAt: Date,
    updatedAt: Date,
  },
  { _id: false }
);

/* A financial record: never deleted. Session details are copied in, so it stays readable forever. */
const caBookingSchema = new Schema(
  {
    reference: { type: String, required: true }, // shown to people, e.g. CAB7K2M9QXH
    accessHash: { type: String, required: true, select: false }, // hash of the guest's private key
    session: ref("CaGuidanceSession"),
    host: ref("CaUser"),
    user: ref("CaUser"), // set when booked while logged in

    name: { type: String, required: true, trim: true, maxlength: 80 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 120 },
    countryCode: { type: String, required: true },
    mobile: { type: String, required: true },
    preparingFor: { type: String, enum: Object.keys(PREPARING_FOR), required: true },
    stage: { type: String, enum: Object.keys(PREPARATION_STAGES), required: true },
    questions: { type: String, default: "", maxlength: MAX_QUESTIONS_LENGTH },

    sessionInfo: {
      title: String, startsAt: Date, endsAt: Date, durationMinutes: Number, hostName: String,
    },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },

    status: { type: String, enum: Object.values(BOOKING_STATUS), required: true },
    holdExpiresAt: { type: Date, default: null },
    confirmedAt: { type: Date, default: null },
    rescheduledAt: { type: Date, default: null }, // the time changed after booking: free cancellation

    /* The cancellation terms shown when this was booked. */
    terms: {
      cancellationEnabled: Boolean, cancelCutoffHours: Number, cancelFeeType: String, cancelFeeValue: Number,
    },

    payment: {
      gateway: { type: String, default: null },
      mode: { type: String, default: null },
      gatewayOrderId: { type: String, default: null },
      paymentId: { type: String, default: null },
      method: { type: String, default: null },
      paidPaise: { type: Number, default: 0 },
      paidAt: { type: Date, default: null },
      confirmedBy: { type: String, default: null },
      failureReason: { type: String, default: null },
      lastCheckedAt: { type: Date, default: null },
      checks: { type: Number, default: 0 },
      attempts: { type: [attemptSchema], default: [] },
    },
    // A second successful payment for the same booking: an admin must refund it.
    duplicatePayments: {
      type: [{ _id: false, gateway: String, mode: String, gatewayOrderId: String, paymentId: String, amountPaise: Number, at: Date }],
      default: [],
    },

    cancellation: {
      at: { type: Date, default: null },
      by: { type: String, default: null }, // "student" | "admin" | "system"
      byUser: ref("CaUser"),
      reason: { type: String, default: "" },
      paidPaise: { type: Number, default: 0 },
      feePaise: { type: Number, default: 0 },
      refundablePaise: { type: Number, default: 0 },
    },

    refunds: { type: [refundSchema], default: [] },
    refundState: { type: String, enum: REFUND_STATES, default: "none" },
    refundVersion: { type: Number, default: 0 }, // guards the refund list against two writers

    confirmationEmailAt: { type: Date, default: null },
    confirmationEmailTries: { type: Number, default: 0 },
  },
  { timestamps: true, collection: `${CA_PRODUCT.slug}_bookings` }
);

caBookingSchema.index({ reference: 1 }, { unique: true });
caBookingSchema.index({ session: 1, status: 1 });
caBookingSchema.index({ email: 1, createdAt: -1 });
caBookingSchema.index({ user: 1, createdAt: -1 });
caBookingSchema.index({ host: 1, status: 1 });
caBookingSchema.index({ status: 1, holdExpiresAt: 1 });
caBookingSchema.index({ refundState: 1, createdAt: -1 });
caBookingSchema.index({ "payment.attempts.gatewayOrderId": 1 });

export default mongoose.models.CaBooking || mongoose.model("CaBooking", caBookingSchema);
