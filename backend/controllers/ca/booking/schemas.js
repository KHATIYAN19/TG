import { z } from "zod";

import {
  BOOKING_STATUS, MAX_QUESTIONS_LENGTH, PREPARATION_STAGES, PREPARING_FOR, REFUND_STATES,
} from "../../../config/ca/booking.js";
import { DEFAULT_DIAL, digitsOf, isKnownDial, mobileProblem } from "../../../utils/phone.js";
import { emailField, nameField } from "../schemas.js";

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Invalid identifier");
const clean = (v) => v.replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
const questions = z.string().max(MAX_QUESTIONS_LENGTH * 2).transform(clean)
  .pipe(z.string().max(MAX_QUESTIONS_LENGTH, `Keep your questions under ${MAX_QUESTIONS_LENGTH} characters`));
const key = z.string().regex(/^[a-f0-9]{48}$/, "Invalid booking key");

export const createBookingSchema = z
  .strictObject({
    sessionId: objectId,
    name: nameField,
    email: emailField,
    countryCode: z.string().trim().default(DEFAULT_DIAL).refine(isKnownDial, "Choose a valid country code"),
    mobile: z.string({ error: "Enter your mobile number" }).max(20).transform(digitsOf),
    preparingFor: z.enum(Object.keys(PREPARING_FOR), { error: "Choose what you are preparing for" }),
    stage: z.enum(Object.keys(PREPARATION_STAGES), { error: "Choose where you are right now" }),
    questions: questions.default(""),
    // What the page showed. It is only compared: the charge always comes from the database.
    priceInr: z.number().int().min(0),
    acceptTerms: z.literal(true, { error: "Please accept the terms to continue" }),
  })
  .superRefine((v, ctx) => {
    const problem = v.mobile ? mobileProblem(v.countryCode, v.mobile) : "Enter your mobile number";
    if (problem) ctx.addIssue({ code: "custom", path: ["mobile"], message: problem });
  });

export const keySchema = z.object({ key });
export const verifySchema = z.object({
  key,
  proof: z.object({
    razorpay_payment_id: z.string().max(100),
    razorpay_order_id: z.string().max(100).optional(),
    razorpay_signature: z.string().max(200),
  }).optional(),
});

export const questionsSchema = z.object({ questions });
export const studentCancelSchema = z.object({
  reason: z.string().trim().max(500).default(""),
  expectedRefundPaise: z.number({ error: "Open the cancel window again" }).int().min(0),
});

/* ---------- admin ---------- */
const page = z.coerce.number().int().min(1).max(100000).default(1);
export const listSchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(Object.values(BOOKING_STATUS)).optional(),
  refundState: z.enum(REFUND_STATES).optional(),
  sessionId: objectId.optional(),
  hostId: objectId.optional(),
  page,
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const reason = z.string({ error: "Give a reason" }).trim().min(3, "Give a reason (at least 3 characters)").max(500);
const rupees = z.number({ error: "Enter the amount" }).positive("Enter an amount above 0").max(1000000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "Use at most 2 decimals");

export const adminCancelSchema = z
  .object({ reason, refund: z.enum(["full", "policy", "none", "custom"]), amountInr: rupees.optional() })
  .refine((v) => v.refund !== "custom" || v.amountInr !== undefined, { path: ["amountInr"], message: "Enter the amount" });

export const refundSchema = z.object({ amountInr: rupees, reason, gatewayOrderId: z.string().max(100).optional() });
export const manualRefundSchema = z.object({ amountInr: rupees, note: reason, gatewayOrderId: z.string().max(100).optional() });
export const markRefundSchema = z.object({ status: z.enum(["processed", "failed"]), note: reason });

const between = (min, max) => z.number().int().min(min).max(max);
export const bookingSettingsSchema = z
  .strictObject({
    bookingEnabled: z.boolean(),
    holdMinutes: between(5, 120),
    closeMinutesBefore: between(0, 10080),
    cancellationEnabled: z.boolean(),
    cancelCutoffHours: between(0, 720),
    cancelFeeType: z.enum(["percent", "flat"]),
    cancelFeeValue: z.number().min(0).max(100000),
    autoRefund: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");
