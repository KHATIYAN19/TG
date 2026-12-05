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
    // Home delivery. Absent on older orders and on digital ones. See services/caseFiles/delivery.js.
    delivery: {
      type: { type: String, enum: ["digital", "physical"], default: "digital" },
      shippingPaise: { type: Number, default: 0 }, // already inside amountPaise
      includePdf: { type: Boolean, default: true },
      stage: { type: String, default: "" }, // worked out from the shipments (recompute)
      hold: { type: Boolean, default: false },
      holdReason: { type: String, default: "" },
      address: { name: String, phone: String, line1: String, line2: String, landmark: String, city: String, state: String, pincode: String },
      addressAt: Date,
      confirmedAt: Date,
      reminders: { type: Number, default: 0 },
      remindedAt: Date,
      mailedAt: { type: mongoose.Schema.Types.Mixed, default: {} }, // "<kind>" or "<kind>_<shipmentId>" -> when; stops a repeat mail
      shipments: [{
        _id: false,
        id: String, // S1, S2 ...
        kind: { type: String, enum: ["original", "replacement"], default: "original" },
        reason: { type: String, default: "" },
        source: { type: String, enum: ["shiprocket", "own"], default: "shiprocket" },
        status: { type: String, default: "pending" },
        pickupLocation: { type: String, default: "" },
        package: { weightKg: Number, lengthCm: Number, breadthCm: Number, heightCm: Number },
        courierName: { type: String, default: "" },
        awb: { type: String, default: "" },
        trackingUrl: { type: String, default: "" },
        etd: Date,
        shippedAt: Date,
        deliveredAt: Date,
        createdAt: Date,
        updatedAt: Date,
        sr: { orderId: String, shipmentId: String, ref: String, attempt: { type: Number, default: 0 }, courierId: String, labelUrl: String, pickupAt: String, rawStatus: String, statusAt: Date, checkedAt: Date, error: String, lockedUntil: Date },
      }],
      events: [{ _id: false, at: Date, shipmentId: String, status: String, text: String, location: String, source: String, key: String, by: String }],
      notes: [{ _id: false, at: Date, by: String, text: String }],
    },
    // set once the server has reported this sale to Meta (services/caseFiles/metaPurchase.js)
    metaPurchaseSentAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "case_file_orders" }
);

caseOrderSchema.index({ status: 1, createdAt: -1 });
caseOrderSchema.index({ "items.caseId": 1 });
caseOrderSchema.index({ "attribution.platform": 1, status: 1 });
// the shipping page: physical orders by stage, newest first; and the background jobs' look-ups
caseOrderSchema.index({ "delivery.type": 1, "delivery.stage": 1, paidAt: -1 });
caseOrderSchema.index({ "delivery.shipments.awb": 1 }, { sparse: true });
caseOrderSchema.index({ "delivery.shipments.sr.orderId": 1 }, { sparse: true });
caseOrderSchema.index({ "delivery.shipments.sr.ref": 1 }, { sparse: true });
caseOrderSchema.index({ "buyer.phone": 1 });

export const isPhysical = (order) => order?.delivery?.type === "physical";
export const itemsOf = (order) => (order.items?.length ? order.items : [{ ...order.caseSnapshot, caseId: order.caseId, pricePaise: order.amountPaise }]);
/** Query for the orders that include a case. */
export const containingCase = (caseId) => ({ $or: [{ "items.caseId": caseId }, { caseId }] });

export default mongoose.models.CaseOrder || mongoose.model("CaseOrder", caseOrderSchema);
