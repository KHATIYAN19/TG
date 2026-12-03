import { STORAGE_PROVIDERS } from "../../../models/kids/KidsFileLocation.js";
import { MAIL_CHOICES } from "../../../models/kids/KidsSettings.js";
import { z } from "zod";

import { KIDS_GATEWAYS } from "../../../config/kids.js";
import { packageSchema } from "./fulfilmentSchemas.js";
import { buyerMobileProblem } from "../../../config/kidsDialCodes.js";
import { INDIAN_STATES } from "../../../config/kidsStates.js";
import { LIMITS, RETURN_REASONS, RETURN_TYPES } from "../../../config/kidsCatalog.js";
import { DELIVERY_STATUSES, EMAIL_STATUSES, ORDER_KINDS, ORDER_STATUSES, REFUND_STATUSES } from "../../../models/kids/KidsOrder.js";

const text = (max) => z.string().trim().max(max);
// The visitor's ad touch from the browser. Sanitised again by utils/attribution.js; a bad one is dropped, never a failed checkout.
const attributionIn = z.record(z.string().max(40), z.union([z.string().max(300), z.number(), z.boolean(), z.null()])).optional().catch(undefined);

export const createOrderSchema = z.strictObject({
  slug: text(90).toLowerCase().min(1),
  gateway: z.enum(KIDS_GATEWAYS).optional().catch(undefined), // only a preference
  phone: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number").optional(),
  attribution: attributionIn,
});

const slug = text(90).toLowerCase().min(1);
const couponCode = z.string().trim().toUpperCase().max(30).regex(/^[A-Z0-9_-]*$/, "This coupon code isn't valid.").optional().transform((v) => v || undefined);
const buyerEmail = z.string().trim().toLowerCase().max(120).pipe(z.email("Enter a valid email address"));
// Letters, spaces and . ' - only. The name is written into an email, so it can't carry a link.
const buyerName = z.string().transform((v) => v.trim().replace(/\s+/g, " ")).pipe(
  z.string().min(2, "Enter your name").max(60, "That name is too long")
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'’-]*$/u, "Use letters only for your name")
    .refine((v) => !/\.[\p{L}]{2,}/u.test(v), "Use letters only for your name")
);
const productType = z.enum(["book", "bundle"]).default("book");

const what = { type: productType, slug, format: z.enum(ORDER_KINDS).default("digital"), quantity: z.number().int().min(1, "Choose at least one copy").max(1000).default(1), couponCode };
const onlyBooksArePrinted = (v, ctx) => {
  if (v.format === "physical" && v.type === "bundle") ctx.addIssue({ code: "custom", path: ["format"], message: "Printed bundles can't be ordered yet" });
};

export const quoteSchema = z.strictObject({ ...what, email: buyerEmail.optional().catch(undefined) }).superRefine(onlyBooksArePrinted);

export const checkoutSchema = z.strictObject({
  ...what,
  attribution: attributionIn,
  name: buyerName,
  email: buyerEmail,
  countryCode: z.string().trim().regex(/^\+\d{1,4}$/, "Choose a valid country code"),
  mobile: z.string().trim().max(20),
  gateway: z.enum(KIDS_GATEWAYS).optional().catch(undefined),
}).superRefine((v, ctx) => {
  onlyBooksArePrinted(v, ctx);
  const problem = buyerMobileProblem(v.countryCode, v.mobile);
  if (problem) ctx.addIssue({ code: "custom", path: [problem.includes("country code") ? "countryCode" : "mobile"], message: problem });
});

/* ---- the cart: only what and how many. Prices are never accepted from the browser. ---- */
const cartLine = z.strictObject({ kind: z.enum(["book", "printable", "product", "bundle"]), slug, quantity: z.number().int().min(1, "Choose at least one").max(1000) });
const cartItemsList = z.array(cartLine).max(LIMITS.maxCartLines, `A cart can hold ${LIMITS.maxCartLines} different items`);

export const cartQuoteSchema = z.strictObject({ items: cartItemsList, couponCode, email: buyerEmail.optional().catch(undefined) });

export const cartOrderSchema = z.strictObject({
  items: cartItemsList.min(1, "Your cart is empty"),
  couponCode,
  name: buyerName,
  email: buyerEmail,
  countryCode: z.string().trim().regex(/^\+\d{1,4}$/, "Choose a valid country code"),
  mobile: z.string().trim().max(20),
  gateway: z.enum(KIDS_GATEWAYS).optional().catch(undefined),
  expectedTotalPaise: z.number("Check the total first").int().min(0),
  attribution: attributionIn,
}).superRefine((v, ctx) => {
  const problem = buyerMobileProblem(v.countryCode, v.mobile);
  if (problem) ctx.addIssue({ code: "custom", path: [problem.includes("country code") ? "countryCode" : "mobile"], message: problem });
});

/* ---- delivery address (India) ---- */

// One line each: no line breaks or control characters, and no web links (the address is written into emails).
const line = (min, max, message) =>
  z.string(message).transform((v) => v.replace(/[\p{Cc}\s]+/gu, " ").trim()).pipe(
    z.string().min(min, message).max(max, `Keep this under ${max} characters`)
      .refine((v) => !/https?:|www\.|[<>]/i.test(v), "Please remove links and < > signs")
  );
const indianMobile = /^[6-9]\d{9}$/;

export const addressSchema = z.strictObject({
  fullName: buyerName,
  phone: z.string("Enter a mobile number").trim().regex(indianMobile, "Enter a valid 10-digit Indian mobile number"),
  altPhone: z.union([z.literal(""), z.string().trim().regex(indianMobile, "Enter a valid 10-digit Indian mobile number")]).default(""),
  line1: line(3, 120, "Enter your house or flat number and building"),
  line2: line(3, 120, "Enter your street, area or village"),
  landmark: line(0, 80, "Check the landmark").default(""),
  pincode: z.string("Enter your PIN code").trim().regex(/^[1-9]\d{5}$/, "Enter a valid 6-digit PIN code"),
  city: line(2, 60, "Enter your city or district"),
  state: z.enum(INDIAN_STATES, "Choose your state"),
});

export const resumeSchema = z.strictObject({ gateway: z.enum(KIDS_GATEWAYS).optional().catch(undefined) });

/* Cart orders: which units to cancel. Left out = everything that can be. */
const cancelLines = z.array(z.strictObject({ lineId: z.string().max(10), quantity: z.number().int().min(1).max(1000) })).min(1, "Choose what to cancel").max(LIMITS.maxCartLines).optional();
export const cancelQuoteSchema = z.strictObject({ lines: cancelLines });

export const cancelSchema = z.strictObject({
  lines: cancelLines,
  expectedRefundPaise: z.number("Check the refund amount first").int().min(0),
  reason: text(300).default(""),
});

export const deliveryUpdateSchema = z.strictObject({
  status: z.enum(["packed", "shipped", "delivered", "cancelled"]),
  courier: text(60).optional(),
  trackingNumber: text(60).optional(),
  trackingUrl: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use a link that starts with https://" }).max(300)]).optional(),
  note: text(200).optional(),
  chargeFee: z.boolean().optional(), // store cancellation: keep the book's cancellation fee
}).superRefine((v, ctx) => {
  const need = (field, ok, message) => { if (!ok) ctx.addIssue({ code: "custom", path: [field], message }); };
  if (v.status === "shipped") {
    need("courier", (v.courier || "").length >= 2, "Enter the courier's name");
    need("trackingNumber", (v.trackingNumber || "").length >= 3, "Enter the tracking number");
  }
  if (v.status === "cancelled") need("note", (v.note || "").length >= 3, "Say why the order is cancelled");
});

export const reviewSchema = z.strictObject({
  slug,
  kind: z.enum(["book", "product"]).default("book"),
  rating: z.number("Choose a star rating").int().min(1, "Choose a star rating").max(5),
  comment: z.string().trim().max(1000, "Keep your comment under 1000 characters").default(""),
});

const proofValue = z.string().max(200);
export const verifyOrderSchema = z.strictObject({
  payload: z.strictObject({
    razorpay_payment_id: proofValue, razorpay_order_id: proofValue, razorpay_signature: proofValue,
  }).optional(),
});

export const downloadParams = z.object({ orderId: z.string().max(40), fileId: z.string().regex(/^[a-f\d]{24}$/i, "Invalid file") });
export const ownedSchema = z.strictObject({ slug: text(90).toLowerCase().min(1) });

export const listOrdersSchema = z.strictObject({
  status: z.enum(ORDER_STATUSES).optional(),
  email: z.enum(EMAIL_STATUSES).optional(),
  kind: z.enum(ORDER_KINDS).optional(),
  delivery: z.enum(DELIVERY_STATUSES).optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date").optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date").optional(),
  refund: z.enum(["due", ...REFUND_STATUSES]).optional(),
  search: text(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export const adminEditSchema = z.strictObject({
  customer: z.strictObject({
    name: buyerName, email: buyerEmail,
    countryCode: z.string().trim().regex(/^\+\d{1,4}$/, "Choose a valid country code"),
    phone: z.string().trim().regex(/^(\d{6,15})?$/, "Use digits only"),
  }).partial().optional(),
  address: z.lazy(() => addressSchema).optional(),
  stage: z.enum(["awaiting_address", "placed", "packed", "shipped", "delivered"]).optional(),
  courier: text(60).optional(),
  trackingNumber: text(60).optional(),
  trackingUrl: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use a link that starts with https://" }).max(300)]).optional(),
  adminNote: text(2000).optional(),
  notifyBuyer: z.boolean().optional(),
});

export const deleteOrderSchema = z.strictObject({
  confirm: z.string().max(60),
  acknowledgeRefundOwed: z.boolean().default(false),
});
export const bulkDeleteSchema = z.strictObject({
  orderIds: z.array(z.string().max(40)).min(1).max(50),
  confirm: z.literal("DELETE", { error: "Type DELETE to confirm" }),
  acknowledgeRefundOwed: z.boolean().default(false),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date");
export const listPaymentsSchema = z.strictObject({
  state: z.enum(["paid", "pending", "failed", "refund_due", "refunded"]).optional(),
  gateway: z.enum(["razorpay", "cashfree", "free"]).optional(),
  mode: z.enum(["live", "test"]).optional(),
  from: day.optional(),
  to: day.optional(),
  search: text(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export const accessSchema = z.strictObject({ action: z.enum(["revoke", "restore"]), reason: text(200).optional() })
  .refine((v) => v.action !== "revoke" || (v.reason || "").length >= 3, { path: ["reason"], message: "Say why access is being removed" });

/* ---- refunds and replacements after delivery ---- */
const returnLines = z.array(z.strictObject({ lineId: z.string().max(10), quantity: z.number().int().min(1).max(1000) })).min(1, "Choose the items").max(LIMITS.maxCartLines);
export const returnRequestSchema = z.strictObject({
  type: z.enum(RETURN_TYPES),
  lines: returnLines,
  reason: z.enum(RETURN_REASONS, "Choose a reason"),
  comment: text(600).default(""),
});
export const returnParams = z.object({ orderId: z.string().max(40), returnId: z.string().regex(/^R\d{1,3}$/, "Invalid request") });

export const adminReturnSchema = z.strictObject({
  message: text(500).optional(),
  chargeFee: z.boolean().optional(),
  restock: z.boolean().optional(),
  courier: text(60).optional(),
  trackingNumber: text(60).optional(),
  trackingUrl: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "Use a link that starts with https://" }).max(300)]).optional(),
  expectedRefundPaise: z.number().int().min(0).optional(),
});
export const listReturnsSchema = z.strictObject({
  view: z.enum(["review", "open", "done", "all"]).default("review"),
  search: text(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});

/* Admin: cancel some units of a cart order. */
export const adminCancelItemsSchema = z.strictObject({
  lines: cancelLines,
  chargeFee: z.boolean().default(false), // the buyer asked for it, so the order's fee rules apply
  note: text(200).default(""),
  preview: z.boolean().default(false),
  customFeePaise: z.number().int().min(0).max(LIMITS.maxPaise).optional(), // staff set the fee themselves
  expectedRefundPaise: z.number().int().min(0).optional(),
}).refine((v) => v.preview || v.note.length >= 3, { path: ["note"], message: "Say why these are cancelled" });

const paiseAmount = z.number().int().min(0).max(LIMITS.maxPaise);

export const mailTestSchema = z.strictObject({ service: z.enum(["ses", "resend", "mailtrap"]), to: z.email("Enter a valid email").transform((v) => v.toLowerCase()) });

export const settingsSchema = z.strictObject({
  shop: z.strictObject({ cartEnabled: z.boolean(), minOrderPaise: paiseAmount }).partial().optional(),
  delivery: z.strictObject({ chargePaise: paiseAmount, freeAbovePaise: paiseAmount }).partial().optional(),
  cancellation: z.strictObject({
    buyerCanCancel: z.boolean(),
    allowPartial: z.boolean(),
    allowAfterShipping: z.boolean(),
    feeType: z.enum(["none", "flat", "percent"]),
    feeValue: paiseAmount,
    shippedFeePaise: paiseAmount,
    refundDeliveryOnFullCancel: z.boolean(),
    recoverDeliveryBelowFree: z.boolean(),
    reclaimCouponBelowMinimum: z.boolean(),
    allowAfterPacking: z.boolean(),
    freeCancelHours: z.number().int().min(0).max(720),
    maxCancellations: z.number().int().min(0).max(100),
    feeCapPaise: paiseAmount,
    requireReason: z.boolean(),
    restoreCouponOnFullCancel: z.boolean(),
    policyText: text(1000),
  }).partial().optional(),
  returns: z.strictObject({
    enabled: z.boolean(),
    faultReportDays: z.number().int().min(0).max(90),
    waiveFeeForFault: z.boolean(),
    reclaimCouponBelowMinimum: z.boolean(),
    refundDeliveryOnFaultReturn: z.boolean(),
    policyText: text(1000),
  }).partial().optional(),
  fulfilment: z.strictObject({
    emailBuyer: z.boolean(),
    defaultPartner: text(60).min(2, "Enter a name"),
    hiddenWords: z.array(text(40).min(3, "Use at least 3 letters")).max(40),
    pickupLocation: text(80),
    package: packageSchema,
  }).partial().optional(),
  digitalSalesEnabled: z.boolean().optional(),
  physicalSalesEnabled: z.boolean().optional(),
  storage: z.strictObject({ provider: z.enum(STORAGE_PROVIDERS) }).partial().optional(),
  email: z.strictObject({
    sendAfterPurchase: z.boolean(),
    attachFiles: z.boolean(),
    maxAttachmentMb: z.number().int().min(1).max(20),
    supportEmail: z.union([z.literal(""), z.email("Enter a valid email")]),
    provider: z.enum(MAIL_CHOICES),
    fallback: z.boolean(),
  }).partial().optional(),
});
