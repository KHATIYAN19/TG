import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { PARCEL_SOURCES, PARCEL_STATUSES } from "../../config/kidsFulfilment.js";

const { Schema } = mongoose;

export const ORDER_STATUSES = ["created", "paid", "failed"];
export const ORDER_KINDS = ["digital", "physical"];
/* A printed order after payment. It counts as "placed" only once we know where to send it. */
export const DELIVERY_STATUSES = ["awaiting_address", "placed", "packed", "shipped", "delivered", "cancelled"];
/*
  Money owed back after a cancellation.
  requested (an admin must start it) ─▶ initiating ─▶ processing ─▶ refunded
  failed = the gateway refused it. unconfirmed = we don't know if the gateway got it. Both can be started again safely.
*/
export const REFUND_STATUSES = ["requested", "initiating", "unconfirmed", "processing", "refunded", "failed", "not_required"];
export const EMAIL_STATUSES = ["off", "pending", "queued", "sending", "sent", "failed"];

/* What was bought, copied onto the order so later catalogue edits don't change a receipt. */
const itemSchema = new Schema(
  {
    // Exactly one of book, product or bundle says what was bought.
    // A printed bundle is one line: a "unit" is one whole set, and it is cancelled or returned only as a set.
    bundle: { type: Schema.Types.ObjectId, ref: "KidsBundle", default: undefined },
    parts: { type: [{ _id: false, book: { type: Schema.Types.ObjectId, ref: "KidsBook" }, title: String, stockTaken: { type: Number, default: 0 } }], default: undefined }, // the books in each set, as ordered
    book: { type: Schema.Types.ObjectId, ref: "KidsBook", default: undefined },
    product: { type: Schema.Types.ObjectId, ref: "KidsProduct", default: undefined },
    /* Cart orders: each line can be cancelled on its own, wholly or partly. */
    lineId: String,
    cancelledQuantity: { type: Number, default: 0, min: 0 },
    discountPaise: { type: Number, default: 0 }, // this line's share of the coupon, as ordered
    freeShipping: Boolean,
    cancellable: Boolean,
    feeRule: { type: { type: String, enum: ["none", "flat", "percent"] }, value: Number },
    short: Boolean, // paid after the last unit went
    /* What may be done after delivery, as it was when ordered. */
    returnPolicy: { returnDays: Number, replacementDays: Number, returnFeeType: String, returnFeeValue: Number, replacementFeePaise: Number },
    returnedQuantity: { type: Number, default: 0, min: 0 }, // units whose money was given back after delivery
    format: { type: String, enum: ORDER_KINDS, required: true },
    quantity: { type: Number, default: 1, min: 1 },
    sku: String,
    cancellationFeePaise: { type: Number, default: 0 }, // per copy, as shown when ordering
    stockTaken: { type: Number, default: 0 }, // printed copies removed from stock, so cancelling can put them back
    title: { type: String, required: true },
    slug: String,
    pricePaise: { type: Number, required: true },
    mrpPaise: Number,
    // The files this buyer gets. Taken again at the moment of payment, then never changed.
    files: [{ fileId: String, key: String, fileName: String, title: String, contentType: String, size: Number }],
    accessDays: { type: Number, default: 0 }, // 0 = for ever
    maxDownloads: { type: Number, default: 0 }, // per file, 0 = unlimited
    expiresAt: { type: Date, default: null }, // this book's own end date, set when paid
  },
  { _id: false }
);

const addressSchema = new Schema(
  { fullName: String, phone: String, altPhone: String, line1: String, line2: String, landmark: String, city: String, state: String, pincode: String, country: { type: String, default: "India" } },
  { _id: false }
);

const deliverySchema = new Schema(
  {
    status: { type: String, enum: DELIVERY_STATUSES, required: true },
    address: { type: addressSchema, default: undefined },
    placedAt: Date, // when the address was first given
    addressUpdatedAt: Date,
    courier: String,
    trackingNumber: String,
    trackingUrl: String,
    shippedAt: Date,
    deliveredAt: Date,
    cancelledAt: Date,
    note: String, // why it was cancelled (shown to admins only)
    stockShort: { type: Boolean, default: false }, // paid after the last copy went: restock or refund
    addressChangedAfterPacking: { type: Boolean, default: false }, // older orders only: the parcel needs a new label
    unassigned: Number, // orders sent in parcels: units not in any parcel yet
  },
  { _id: false }
);

/*
  One parcel of an order (see config/kidsFulfilment.js). Only services/kids/fulfilment changes these.
  Everything under `supplier`, `sr` and `adminNote` is for staff: buyers get fulfilment/buyerParcels.js.
*/
const parcelSchema = new Schema(
  {
    id: { type: String, required: true },
    source: { type: String, enum: PARCEL_SOURCES, required: true },
    status: { type: String, enum: PARCEL_STATUSES, required: true },
    void: { type: Boolean, default: false }, // its items were cancelled from the order
    lines: [{ _id: false, lineId: String, title: String, quantity: Number }],
    supplier: { type: new Schema({ platform: String, name: String, account: String, orderRef: String, productUrl: String, costPaise: Number, orderedAt: Date }, { _id: false }), default: undefined },
    sr: {
      type: new Schema({
        ref: String, attempt: Number, orderId: String, shipmentId: String, awb: String, courierId: String, courierName: String,
        pickupLocation: String, package: { weightKg: Number, lengthCm: Number, breadthCm: Number, heightCm: Number },
        pickupRequestedAt: Date, pickupScheduledFor: String, labelUrl: String, manifestUrl: String, invoiceUrl: String,
        rawStatus: String, statusAt: Date, checkedAt: Date, lockedUntil: Date, cancelledAt: Date, error: String,
      }, { _id: false }),
      default: undefined,
    },
    partner: String, // the delivery company the buyer is told
    trackingNumber: String,
    trackingUrl: String,
    showTracking: { type: Boolean, default: false },
    expectedBy: Date,
    buyerNote: String,
    adminNote: String,
    otp: { type: new Schema({ code: String, visible: Boolean, updatedAt: Date }, { _id: false }), default: undefined },
    autoUpdate: { type: Boolean, default: true }, // off = courier updates don't move it
    todo: { type: new Schema({ type: { type: String }, message: String, at: Date, tries: Number }, { _id: false }), default: undefined },
    events: [{ _id: false, id: String, key: String, at: Date, status: String, text: String, location: String, source: String, visible: Boolean }],
    address: { type: Schema.Types.Mixed }, // where it was going when made or booked
    shippedAt: Date,
    deliveredAt: Date,
    cancelledAt: Date,
    cancelReason: String,
    createdAt: Date,
    updatedAt: Date,
    createdByName: String,
  },
  { _id: false }
);

const cancellationSchema = new Schema(
  {
    at: { type: Date, required: true },
    by: { type: String, enum: ["buyer", "store"], required: true },
    stage: String, // unpaid, or the delivery step it was at
    reason: String,
    feePaise: { type: Number, default: 0 },
    refundPaise: { type: Number, default: 0 },
  },
  { _id: false }
);

/* One cancellation of some or all of a cart order, with the sum behind its refund. */
const partCancellationSchema = new Schema(
  {
    id: { type: String, required: true },
    at: { type: Date, required: true },
    by: { type: String, enum: ["buyer", "store"], required: true },
    stage: String,
    reason: String,
    lines: [{ _id: false, lineId: String, title: String, quantity: Number }],
    itemsPaise: Number, // price of the cancelled units
    couponSharePaise: Number, // their part of the coupon, never paid, so never refunded
    couponTakenBackPaise: Number, // coupon removed from kept items (they fell below its minimum)
    deliveryChargedPaise: Number, // delivery now due because the kept items are no longer free
    deliveryRefundPaise: Number,
    feePaise: { type: Number, default: 0 },
    refundPaise: { type: Number, default: 0 },
  },
  { _id: false }
);

/* A request made after delivery, for money back or a replacement. Staff decide each one. */
export const RETURN_STATUSES = ["requested", "approved", "received", "replacement_shipped", "completed", "rejected", "withdrawn"];
const returnSchema = new Schema(
  {
    id: { type: String, required: true },
    type: { type: String, enum: ["refund", "replacement"], required: true },
    requestedType: String, // set when staff turned a replacement into a refund
    status: { type: String, enum: RETURN_STATUSES, required: true },
    lines: [{ _id: false, lineId: String, title: String, quantity: Number }],
    reason: String,
    fault: Boolean, // the reason says it was the store's mistake
    comment: String,
    at: { type: Date, required: true },
    decidedAt: Date,
    decidedByName: String,
    messageToBuyer: String,
    chargeFee: Boolean, // staff's decision when approving
    receivedAt: Date,
    restocked: Boolean, // the returned units went back on the shelf
    shipment: { courier: String, trackingNumber: String, trackingUrl: String, shippedAt: Date },
    completedAt: Date,
    // The sum behind a refund, fixed when it is recorded.
    result: { type: Schema.Types.Mixed },
    // A replacement fee is paid online, as a payment of its own.
    fee: {
      amountPaise: Number,
      status: { type: String, enum: ["none", "due", "paid", "refund_due", "refunded"] },
      gateway: String, mode: String, gatewayOrderId: String, paymentId: String, checkout: { type: Schema.Types.Mixed },
      startedAt: Date, paidAt: Date, refundId: String, refundedAt: Date, lockedUntil: Date,
    },
  },
  { _id: false, minimize: false }
);

/* What the kept items of a cart order cost now, and the rules the buyer agreed to when ordering. */
const cartSchema = new Schema(
  {
    subtotalPaise: Number,
    discountPaise: Number,
    shippingPaise: Number,
    version: { type: Number, default: 0 }, // goes up with every cancellation, so two can't overlap
    rules: { type: Schema.Types.Mixed },
  },
  { _id: false }
);

const refundSchema = new Schema(
  {
    status: { type: String, enum: REFUND_STATUSES, required: true },
    amountPaise: { type: Number, required: true, min: 0 },
    requestedAt: Date,
    attempt: { type: Number, default: 0 },
    refundId: String, // our id, sent to the gateway. Kept until the gateway says that refund failed.
    gatewayRefundId: String,
    initiatedAt: Date,
    initiatedBy: { type: Schema.Types.ObjectId, ref: "KidsUser" },
    refundedAt: Date,
    checkedAt: Date,
    lockedUntil: Date,
    error: String, // admins only
  },
  { _id: false }
);

/* What this order cost the store, typed by an admin (config/kidsFinance.js). Never shown to buyers. */
const spendSchema = new Schema(
  {
    goodsPaise: Number, packagingPaise: Number, courierPaise: Number, gatewayFeePaise: Number, otherPaise: Number,
    totalPaise: { type: Number, required: true, min: 0 },
    note: String,
    updatedAt: Date,
    updatedByName: String,
  },
  { _id: false }
);

const schema = new Schema(
  {
    orderId: { type: String, required: true }, // our reference, shown to the buyer and sent to the gateway
    user: { type: Schema.Types.ObjectId, ref: "KidsUser", default: null }, // null = bought without an account
    guest: { type: Boolean, default: false }, // stays true even after the buyer's account picks the order up
    customer: { name: String, email: String, countryCode: String, phone: String },
    // Ad attribution saved at checkout (utils/attribution.js), plus the browser details Meta needs to match the sale to the ad click.
    attribution: { type: Schema.Types.Mixed, default: undefined },
    ipAddress: { type: String, default: undefined },
    userAgent: { type: String, default: undefined },
    // set once the server has reported this sale to Meta (services/kids/metaPurchase.js)
    metaPurchaseSentAt: { type: Date, default: null },
    bundle: { id: { type: Schema.Types.ObjectId, ref: "KidsBundle" }, title: String, slug: String },
    // released: the whole order was cancelled and the buyer's use of the code was given back.
    coupon: { code: String, discountPaise: Number, released: Boolean },
    subtotalPaise: Number, // before the coupon
    kind: { type: String, enum: ORDER_KINDS, default: "digital" },
    items: { type: [itemSchema], required: true },
    shippingPaise: { type: Number, default: 0 },
    delivery: { type: deliverySchema, default: undefined }, // printed orders, from the moment they are paid
    shipments: { type: [parcelSchema], default: undefined },
    shipmentVersion: { type: Number, default: 0 }, // goes up with every parcel change, so two can't overlap
    // Printed orders only: what the browser needs to reopen payment, and the newer order if this one was restarted.
    checkout: { type: Schema.Types.Mixed, default: undefined },
    replacedBy: { type: String, default: undefined },
    cancellation: { type: cancellationSchema, default: undefined },
    refund: { type: refundSchema, default: undefined },
    cart: { type: cartSchema, default: undefined }, // set = a cart order
    // Printed single-book orders: the "Buyers can cancel" switch as it was when ordered. A cart keeps it in cart.rules.
    buyerCanCancel: { type: Boolean, default: undefined },
    cancellations: { type: [partCancellationSchema], default: undefined },
    // `refund` is the one being worked on. Finished ones move here; money owed meanwhile waits in refundQueuedPaise.
    refundHistory: { type: [refundSchema], default: undefined },
    refundedBeforePaise: { type: Number, default: 0 },
    refundQueuedPaise: { type: Number, default: 0 },
    returns: { type: [returnSchema], default: undefined },
    returnVersion: { type: Number, default: 0 }, // goes up with every change to a request, so two can't overlap
    returnRules: { type: Schema.Types.Mixed, default: undefined }, // the store's return rules when ordered
    adminNote: String, // only admins see it
    spend: { type: spendSchema, default: undefined }, // missing = not entered yet
    // Changes made by admins, newest last.
    history: { type: [{ _id: false, at: Date, by: { type: Schema.Types.ObjectId, ref: "KidsUser" }, byName: String, changes: [String] }], default: [] },
    amountPaise: { type: Number, required: true, min: 0 },
    currency: { type: String, default: "INR" },
    status: { type: String, enum: ORDER_STATUSES, default: "created" },

    payment: {
      gateway: String, // razorpay | cashfree | free
      mode: String, // test | live
      gatewayOrderId: String,
      paymentId: { type: String, default: undefined },
      method: String,
      failureReason: String,
      paidAt: Date,
      confirmedBy: String, // browser | webhook | background | admin | free
      lastCheckedAt: Date,
      checks: { type: Number, default: 0 },
    },

    access: {
      expiresAt: { type: Date, default: null },
      revokedAt: { type: Date, default: null },
      revokeReason: String,
    },
    downloadCounts: { type: Map, of: Number, default: {} }, // fileId -> times downloaded
    // Set when the buyer paid twice for the same book (two tabs): an admin should refund one.
    duplicateOf: { type: String, default: undefined },

    email: {
      status: { type: String, enum: EMAIL_STATUSES, default: "off" },
      attachFiles: Boolean,
      requestId: String, // a newer request (address added, parcel sent) must not be closed by an older send
      attempts: { type: Number, default: 0 },
      sentFileIds: { type: [String], default: [] }, // so a retry never sends a file twice
      mailsSent: { type: Number, default: 0 },
      changedAt: Date,
      lockedUntil: Date,
      sentAt: Date,
      error: String,
      lastFailure: String, // why the latest failed try failed; kept after a later one works
      note: String, // e.g. sent without attachments, and why
      about: String, // "items_cancelled" for the mail after a partial cancellation
    },
  },
  { timestamps: true, collection: `${KIDS.slug}_orders` }
);

schema.index({ orderId: 1 }, { unique: true });
schema.index({ user: 1, status: 1, createdAt: -1 });
schema.index({ "payment.gateway": 1, "payment.gatewayOrderId": 1 });
schema.index({ "payment.paymentId": 1 }, { unique: true, partialFilterExpression: { "payment.paymentId": { $type: "string" } } });
schema.index({ status: 1, createdAt: -1 });
schema.index({ "email.status": 1, "email.changedAt": 1 });
schema.index({ "items.files.key": 1 });
schema.index({ "customer.email": 1, status: 1 });
schema.index({ "delivery.status": 1, createdAt: -1 });
schema.index({ replacedBy: 1 }, { sparse: true });
schema.index({ "shipments.sr.awb": 1 }, { sparse: true });
schema.index({ "shipments.sr.orderId": 1 }, { sparse: true });
schema.index({ "shipments.sr.ref": 1 }, { sparse: true });
schema.index({ "shipments.supplier.orderRef": 1 }, { sparse: true });
schema.index({ "shipments.todo.type": 1 }, { sparse: true });
schema.index({ "returns.status": 1 }, { sparse: true });
schema.index({ "returns.fee.gatewayOrderId": 1 }, { sparse: true });
schema.index({ "refund.status": 1, createdAt: -1 });
schema.index({ "coupon.code": 1, "customer.email": 1 });

export default mongoose.models.KidsOrder || mongoose.model("KidsOrder", schema);
