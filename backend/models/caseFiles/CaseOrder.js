import mongoose from "mongoose";

const caseOrderSchema = new mongoose.Schema(
  {
    orderId: { type: String, required: true, unique: true },
    // What was bought, as it was named and priced then. One order can hold several cases.
    items: [{ _id: false, caseId: { type: mongoose.Schema.Types.ObjectId, ref: "CaseFile" }, title: String, slug: String, caseNumber: String, pricePaise: Number }],
    subtotalPaise: Number,
    discountPaise: { type: Number, default: 0 },
    // Orders made before carts held one case here. Read through itemsOf().
    caseId: { type: mongoose.Schema.Types.ObjectId, ref: "CaseFile", index: true },
    caseSnapshot: { title: String, slug: String, caseNumber: String },
    buyer: { name: String, email: { type: String, index: true }, phone: String },
    amountPaise: { type: Number, required: true },
    currency: { type: String, default: "INR" },

    gateway: { type: String, required: true }, // fixed at creation: always checked on this gateway ("manual" = given free by an admin)
    mode: { type: String, default: "" }, // "test" | "live" | "manual"
    gatewayOrderId: { type: String, default: "", index: true },
    // What the browser needs to reopen THIS gateway order for a retry (public key / session id, never a secret).
    checkout: mongoose.Schema.Types.Mixed,
    paymentId: { type: String, default: "" },
    method: { type: String, default: "" },

    status: { type: String, enum: ["PENDING", "PAID", "FAILED"], default: "PENDING", index: true },
    failureReason: { type: String, default: "" },
    paidAt: Date,
    lastCheckedAt: Date,

    accessNonce: { type: String, required: true }, // the buyer's private link is derived from this
    blocked: { type: Boolean, default: false }, // set by an admin, e.g. after a refund
    downloadCount: { type: Number, default: 0 },
    lastDownloadAt: Date,

    emailSentAt: Date, // set only when an email provider has accepted the message
    emailProvider: { type: String, default: "" },
    emailMessageId: { type: String, default: "" }, // to look it up in the provider's logs
    emailNextTryAt: Date,
    emailAttempts: { type: Number, default: 0 },
    emailClaimedAt: Date,
    emailError: { type: String, default: "" },
    // Every send, newest last, so an admin can see what was mailed, to whom, with what, and why a try failed. Kept to the last 25.
    emailLog: [{ _id: false, at: Date, kind: { type: String, default: "auto" }, ok: Boolean, to: String, provider: String, messageId: String, error: String, cases: [String], attached: [String], by: String }],

    // Ad attribution saved at checkout (utils/attribution.js): platform "meta" | "google" | "organic", aff, utm_*, campaign / ad ids.
    attribution: mongoose.Schema.Types.Mixed,
    // Browser details saved at checkout, so the server can report the sale to Meta later (the webhook has none of this).
    ipAddress: { type: String, default: "" },
    userAgent: { type: String, default: "" },
    // set once the server has reported this sale to Meta (services/caseFiles/metaPurchase.js)
    metaPurchaseSentAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "case_file_orders" }
);

caseOrderSchema.index({ status: 1, createdAt: -1 });
caseOrderSchema.index({ "items.caseId": 1 });
caseOrderSchema.index({ "attribution.platform": 1, status: 1 });

export const itemsOf = (order) => (order.items?.length ? order.items : [{ ...order.caseSnapshot, caseId: order.caseId, pricePaise: order.amountPaise }]);
/** Query for the orders that include a case. */
export const containingCase = (caseId) => ({ $or: [{ "items.caseId": caseId }, { caseId }] });

export default mongoose.models.CaseOrder || mongoose.model("CaseOrder", caseOrderSchema);
