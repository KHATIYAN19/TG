import { KIDS, KIDS_GATEWAYS, kidsMailFrom, kidsMailProvider, kidsSupportEmail } from "../../../config/kids.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { publicAsset } from "../../../services/kids/catalog/media.js";
import { checkProvider, storageOptions } from "../../../services/kids/storage/index.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { KidsError, handle } from "../../../services/kids/errors.js";
import { errorFields, klog, lokiStatus } from "../../../services/kids/logger.js";
import { forgetMailChoice, mailServiceOptions } from "../../../services/kids/mail.js";
import { sendMailWith } from "../../../utils/MailSender.js";
import { adminParcels } from "../../../services/kids/fulfilment/adminView.js";
import { hasLiveParcels } from "../../../services/kids/fulfilment/rules.js";
import { escapeRegex } from "../../../services/kids/catalog/common.js";
import { confirmOrder } from "../../../services/kids/orders/checkout.js";
import { requestOrderEmail } from "../../../services/kids/orders/orderMail.js";
import { paymentStatus } from "../../../services/payments/index.js";
import { isMailQueueEnabled } from "../../../services/mail/mailQueue.js";
import { REFUND_CAN_START, REFUNDED_SUM, OWED_SUM, checkRefund, feeFor, initiateRefund, owedPaise, refundedPaise } from "../../../services/kids/orders/cancellation.js";
import { cancelCartItems, quotePartial } from "../../../services/kids/orders/cartCancel.js";
import {
  approveReturn, canPayFee, completeRefund, completeReplacement, receiveReturn, refundPreview, refundReturnFee, rejectReturn, shipReplacement, switchToRefund,
} from "../../../services/kids/orders/returns.js";
import { activeQuantity, itemDocs, itemId, itemsTitle, kindOf } from "../../../services/kids/orders/itemRef.js";
import { NEXT_STEPS, updateDelivery } from "../../../services/kids/orders/delivery.js";
import { EDITABLE_STAGES, canReopen, deleteOrder, editOrder } from "../../../services/kids/orders/adminEdit.js";
import KidsDeletionLog from "../../../models/kids/KidsDeletionLog.js";
import { adminReturnSchema, listReturnsSchema, returnParams, adminCancelItemsSchema, listOrdersSchema, listPaymentsSchema, accessSchema, adminEditSchema, bulkDeleteSchema, deleteOrderSchema, deliveryUpdateSchema, settingsSchema, mailTestSchema } from "./schemas.js";

/* What staff can do next with a request. */
const returnActions = (r) => {
  const open = ["approved", "received"].includes(r.status);
  return [
    r.status === "requested" && "approve",
    ["requested", "approved", "received"].includes(r.status) && "reject",
    r.status === "approved" && "receive",
    open && r.type === "refund" && "complete-refund",
    open && r.type === "replacement" && r.fee?.status !== "due" && "ship",
    open && r.type === "replacement" && "switch-to-refund",
    r.status === "replacement_shipped" && "complete-replacement",
    r.fee?.status === "refund_due" && "refund-fee",
  ].filter(Boolean);
};
const adminReturnView = (doc, downloads = new Set()) => {
  const r = doc.toObject?.() || doc;
  const { fee, ...rest } = r;
  return {
    ...rest,
    fee: fee?.amountPaise ? { amountPaise: fee.amountPaise, status: fee.status, paymentId: fee.paymentId || null, awaiting: canPayFee(r) } : null,
    // Nothing comes back from a download, so there is nothing to "receive".
    actions: returnActions(r).filter((a) => !(a === "receive" && r.lines.every((l) => downloads.has(l.lineId)))),
  };
};

const downloadLines = (items = []) => new Set(items.filter((i) => i.format === "digital").map((i) => i.lineId || "L1"));

const view = (o) => {
  return {
    orderId: o.orderId, status: o.status, createdAt: o.createdAt, updatedAt: o.updatedAt, customer: o.customer, guest: o.guest,
    userId: o.user ? String(o.user) : null,
    subtotalPaise: o.subtotalPaise ?? o.amountPaise, discountPaise: o.coupon?.discountPaise || 0,
    items: o.items.map((i) => ({
      bookId: String(itemId(i)), kind: kindOf(i), includes: i.bundle ? i.parts.map((x) => x.title) : null, lineId: i.lineId || null, title: i.title, format: i.format,
      quantity: i.quantity || 1, cancelledQuantity: i.cancelledQuantity || 0, activeQuantity: activeQuantity(i),
      sku: i.sku || null, unitPricePaise: i.pricePaise, feeRule: i.feeRule?.type ? { type: i.feeRule.type, value: i.feeRule.value } : null,
      cancellable: i.cancellable !== false, short: Boolean(i.short), returnedQuantity: i.returnedQuantity || 0,
    })),
    isCart: Boolean(o.cart),
    cart: o.cart ? { subtotalPaise: o.cart.subtotalPaise, discountPaise: o.cart.discountPaise, shippingPaise: o.cart.shippingPaise } : null,
    cancellations: (o.cancellations || []).map((c) => c.toObject?.() || c),
    canCancelItems: Boolean(o.cart && o.status === "paid" && ["awaiting_address", "placed", "packed", "shipped"].includes(o.delivery?.status)),
    returns: (o.returns || []).map((r) => adminReturnView(r, downloadLines(o.items))),
    refundedPaise: refundedPaise(o),
    refundQueuedPaise: o.refundQueuedPaise || 0,
    pastRefunds: (o.refundHistory || []).map((r) => ({ amountPaise: r.amountPaise, gatewayRefundId: r.gatewayRefundId || null, refundedAt: r.refundedAt || null })),
    adminNote: o.adminNote || "",
    spend: o.spend?.totalPaise === undefined ? null : o.spend.toObject?.() || o.spend,
    // What the store really keeps: the same sum the profit reports use (services/kids/finance/report.js).
    salesPaise: o.status === "paid"
      ? o.amountPaise - refundedPaise(o) - owedPaise(o) + (o.returns || []).reduce((t, r) => t + (r.fee?.status === "paid" ? r.fee.amountPaise : 0), 0)
      : 0,
    title: o.bundle?.title ? `${o.bundle.title} (bundle of ${o.items.length})` : itemsTitle(o),
    kind: o.kind || "digital",
    quantity: o.items.reduce((t, i) => t + (i.quantity || 1), 0),
    sku: o.items[0].sku || null,
    shippingPaise: o.shippingPaise || 0,
    delivery: o.delivery?.status
      ? {
          status: o.delivery.status, address: o.delivery.address || null, placedAt: o.delivery.placedAt || null,
          courier: o.delivery.courier || null, trackingNumber: o.delivery.trackingNumber || null, trackingUrl: o.delivery.trackingUrl || null,
          shippedAt: o.delivery.shippedAt || null, deliveredAt: o.delivery.deliveredAt || null, note: o.delivery.note || null,
          stockShort: Boolean(o.delivery.stockShort), addressChangedAfterPacking: Boolean(o.delivery.addressChangedAfterPacking),
          // With parcels, the step follows them; only cancelling the order is done from here.
          nextSteps: hasLiveParcels(o) ? NEXT_STEPS[o.delivery.status].filter((s) => s === "cancelled") : NEXT_STEPS[o.delivery.status],
        }
      : null,
    feeIfChargedPaise: o.kind === "physical" && o.status === "paid" ? feeFor(o) : 0,
    cancellation: o.cancellation?.at
      ? { at: o.cancellation.at, by: o.cancellation.by, stage: o.cancellation.stage, reason: o.cancellation.reason || null, feePaise: o.cancellation.feePaise, refundPaise: o.cancellation.refundPaise }
      : null,
    refund: o.refund
      ? {
          status: o.refund.status, amountPaise: o.refund.amountPaise, refundId: o.refund.refundId || null, gatewayRefundId: o.refund.gatewayRefundId || null,
          initiatedAt: o.refund.initiatedAt || null, refundedAt: o.refund.refundedAt || null, error: o.refund.error || null,
          canStart: REFUND_CAN_START.includes(o.refund.status),
          canCheck: Boolean(o.refund.refundId) && ["processing", "unconfirmed", "initiating", "failed"].includes(o.refund.status),
        }
      : null,
    fulfilment: adminParcels(o),
    bookId: String(itemId(o.items[0])), amountPaise: o.amountPaise, couponCode: o.coupon?.code || null,
    payment: {
      gateway: o.payment.gateway, mode: o.payment.mode || null, gatewayOrderId: o.payment.gatewayOrderId || null,
      paymentId: o.payment.paymentId || null, method: o.payment.method || null, paidAt: o.payment.paidAt || null,
      confirmedBy: o.payment.confirmedBy || null, failureReason: o.payment.failureReason || null,
    },
    access: { expiresAt: o.access.expiresAt, revokedAt: o.access.revokedAt, revokeReason: o.access.revokeReason || null },
    downloads: o.items.flatMap((item) => item.files.map((f) => ({
      name: `${o.items.length > 1 ? `${item.title}: ` : ""}${f.title || f.fileName}`, used: o.downloadCounts.get(f.fileId) || 0, limit: item.maxDownloads || null,
    }))),
    email: { status: o.email.status, attempts: o.email.attempts, sentAt: o.email.sentAt || null, error: o.email.error || null, attachFiles: o.email.attachFiles ?? null, note: o.email.note || null, lastFailure: o.email.lastFailure || null, attached: o.email.status === "sent" ? o.email.sentFileIds.length : null },
    duplicateOf: o.duplicateOf || null,
  };
};

/* The same views with each item's cover picture, looked up once for the whole page. */
const withCovers = async (views) => {
  const lines = views.flatMap((v) => v.items.map((i) => ({ [i.kind]: i.bookId })));
  const docs = await itemDocs(lines, "media.cover");
  const covers = new Map(await Promise.all([...docs].map(async ([id, d]) => [id, await publicAsset(d.media.cover)])));
  return views.map((v) => ({ ...v, items: v.items.map((i) => ({ ...i, cover: covers.get(i.bookId) || null })) }));
};

const find = async (orderId) => {
  const order = await KidsOrder.findOne({ orderId: String(orderId) });
  if (!order) throw new KidsError(404, "NOT_FOUND", "Order not found.");
  return order;
};

const paidOnly = (order) => {
  if (order.status !== "paid") throw new KidsError(409, "INVALID_STATE", "This order is not paid.");
};

export const listOrders = handle(async (req, res) => {
  const { status, email, kind, delivery, refund, search, from, to, page, limit } = listOrdersSchema.parse(req.query);
  const filter = {
    ...dayRange(from, to),
    ...(status && { status }), ...(email && { "email.status": email }),
    ...(kind && { kind: kind === "physical" ? "physical" : { $ne: "physical" } }), // older orders have no kind
    ...(delivery && { "delivery.status": delivery }),
    ...(refund && { "refund.status": refund === "due" ? { $in: REFUND_CAN_START } : refund }),
  };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    filter.$or = ["orderId", "customer.email", "customer.name", "items.title", "bundle.title", "coupon.code", "payment.paymentId", "payment.gatewayOrderId", "customer.phone", "delivery.address.phone", "delivery.address.pincode", "delivery.trackingNumber", "shipments.trackingNumber", "shipments.supplier.orderRef", "shipments.sr.awb"].map((f) => ({ [f]: pattern }));
  }
  const [orders, total, sales] = await Promise.all([
    KidsOrder.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    KidsOrder.countDocuments(filter),
    // Test-mode payments are not money, so they are reported apart.
    KidsOrder.aggregate([{ $match: { status: "paid" } }, { $group: { _id: { $ifNull: ["$payment.mode", "free"] }, count: { $sum: 1 }, // Money already paid back is not a sale.
      paise: { $sum: { $subtract: ["$amountPaise", REFUNDED_SUM] } } } }]),
  ]);
  const totals = Object.fromEntries(sales.map((s) => [s._id, { count: s.count, paise: s.paise }]));
  res.json({ success: true, orders: await withCovers(orders.map(view)), total, page, pages: Math.ceil(total / limit), totals });
});

export const recheckOrder = handle(async (req, res) => {
  const order = await find(req.params.orderId);
  const result = await confirmOrder(order, { confirmedBy: "admin" });
  res.json({ success: true, state: result.state, order: view(result.order) });
});

export const resendEmail = handle(async (req, res) => {
  const order = await find(req.params.orderId);
  paidOnly(order);
  if (order.email.status === "sending" && order.email.lockedUntil > new Date()) {
    throw new KidsError(409, "INVALID_STATE", "This email is being sent right now.");
  }
  // An admin asked, so it goes even when automatic emails are off. The attachment choice follows the setting.
  const settings = await getStoreSettings();
  await requestOrderEmail(order, { attachFiles: settings.email.attachFiles, by: req.kidsUser.name });
  res.json({ success: true, message: "Email is on its way.", order: view(await find(order.orderId)) });
});

export const setAccess = handle(async (req, res) => {
  const { action, reason } = accessSchema.parse(req.body);
  const order = await find(req.params.orderId);
  paidOnly(order);
  order.access.revokedAt = action === "revoke" ? new Date() : null;
  order.access.revokeReason = action === "revoke" ? reason : "";
  await order.save();
  res.json({ success: true, order: view(order) });
});

export const resetDownloads = handle(async (req, res) => {
  const order = await find(req.params.orderId);
  paidOnly(order);
  order.downloadCounts = new Map();
  await order.save();
  res.json({ success: true, order: view(order) });
});

export const setDelivery = handle(async (req, res) => {
  const body = deliveryUpdateSchema.parse(req.body);
  const order = await updateDelivery(await find(req.params.orderId), body);
  res.json({ success: true, order: view(order) });
});

export const startRefund = handle(async (req, res) => {
  const order = await initiateRefund(await find(req.params.orderId), req.kidsUser._id);
  const message = { refunded: "Refund completed.", processing: "Refund started. The gateway is processing it.", failed: "The gateway could not complete the refund." }[order.refund.status] || "Refund updated.";
  res.json({ success: true, message, order: view(order) });
});

export const refundStatus = handle(async (req, res) => {
  const order = await checkRefund(await find(req.params.orderId));
  res.json({ success: true, order: view(order) });
});

/* Cancel some or all of a cart order for the buyer or the store. "preview" only shows the figures. */
export const cancelItems = handle(async (req, res) => {
  const { lines, chargeFee, customFeePaise, note, preview, expectedRefundPaise } = adminCancelItemsSchema.parse(req.body);
  const order = await find(req.params.orderId);
  if (preview) {
    const { next, ...quote } = quotePartial(order, { lines, by: "store", chargeFee, customFeePaise });
    return res.json({ success: true, quote });
  }
  const updated = await cancelCartItems(order, { lines, by: "store", reason: note, chargeFee, customFeePaise, expectedRefundPaise });
  return res.json({ success: true, message: "Cancelled. Start the refund when you're ready.", order: await detail(updated) });
});

/* ---------------- refunds and replacements after delivery ---------------- */

const RETURN_ACTIONS = {
  approve: [(o, id, body, staff) => approveReturn(o, id, body, staff), "Approved. The buyer is being emailed."],
  reject: [(o, id, body, staff) => rejectReturn(o, id, body, staff), "Rejected. The buyer is being emailed."],
  receive: [(o, id, body) => receiveReturn(o, id, body), "Marked as received."],
  "complete-refund": [(o, id, body) => completeRefund(o, id, body), "Refund recorded. Press “Initiate refund” to send the money."],
  ship: [(o, id, body) => shipReplacement(o, id, body), "Replacement marked as sent."],
  "complete-replacement": [(o, id) => completeReplacement(o, id), "Replacement completed."],
  "switch-to-refund": [(o, id, body) => switchToRefund(o, id, body), "Changed to a refund."],
  "refund-fee": [(o, id) => refundReturnFee(o, id), "Replacement fee sent back."],
};

export const returnAction = handle(async (req, res) => {
  const { orderId, returnId } = returnParams.parse({ orderId: req.params.orderId, returnId: req.params.returnId });
  const body = adminReturnSchema.parse(req.body || {});
  const action = RETURN_ACTIONS[req.params.action];
  if (!action) throw new KidsError(404, "NOT_FOUND", "Unknown action.");
  const [run, message] = action;
  const updated = await run(await find(orderId), returnId, body, req.kidsUser);
  res.json({ success: true, message, order: await detail(updated) });
});

export const returnRefundPreview = handle(async (req, res) => {
  const { orderId, returnId } = returnParams.parse(req.params);
  res.json({ success: true, quote: refundPreview(await find(orderId), returnId) });
});

const RETURN_VIEWS = {
  review: { "returns.status": "requested" },
  open: { "returns.status": { $in: ["approved", "received", "replacement_shipped"] } },
  done: { "returns.status": { $in: ["completed", "rejected", "withdrawn"] } },
  all: {},
};

/* Every request across orders, one row each. Waiting ones show oldest first. */
export const listReturns = handle(async (req, res) => {
  const { view: tab, search, page } = listReturnsSchema.parse(req.query);
  const pattern = search && new RegExp(escapeRegex(search), "i");
  const match = {
    "returns.0": { $exists: true },
    ...(pattern && { $or: ["orderId", "customer.name", "customer.email", "returns.lines.title"].map((f) => ({ [f]: pattern })) }),
  };
  const [found, counts] = await Promise.all([
    KidsOrder.aggregate([
      { $match: match }, { $unwind: "$returns" }, { $match: RETURN_VIEWS[tab] },
      { $sort: { "returns.at": tab === "review" ? 1 : -1, _id: 1 } },
      { $facet: { rows: [{ $skip: (page - 1) * 20 }, { $limit: 20 }, { $project: { orderId: 1, customer: 1, returns: 1, "items.lineId": 1, "items.format": 1 } }], total: [{ $count: "n" }] } },
    ]),
    KidsOrder.aggregate([{ $match: { "returns.0": { $exists: true } } }, { $unwind: "$returns" }, { $group: { _id: "$returns.status", n: { $sum: 1 } } }]),
  ]);
  const total = found[0].total[0]?.n || 0;
  const byStatus = Object.fromEntries(counts.map((c) => [c._id, c.n]));
  res.json({
    success: true,
    returns: found[0].rows.map((row) => ({ orderId: row.orderId, customer: { name: row.customer.name, email: row.customer.email }, request: adminReturnView(row.returns, downloadLines(row.items)) })),
    total, page, pages: Math.ceil(total / 20),
    counts: { review: byStatus.requested || 0, open: (byStatus.approved || 0) + (byStatus.received || 0) + (byStatus.replacement_shipped || 0) },
  });
});

/* One order with everything about it, for its own page. */
export const detail = async (o) => ({
  ...(await withCovers([view(o)]))[0],
  history: [...(o.history || [])].reverse().map((h) => ({ at: h.at, by: h.byName || "Admin", changes: h.changes })),
  edit: {
    stages: o.kind === "physical" && o.status === "paid" && o.delivery?.status ? EDITABLE_STAGES : [],
    canReopen: canReopen(o),
    managedByParcels: hasLiveParcels(o),
  },
});

export const getOrder = handle(async (req, res) => {
  res.json({ success: true, order: await detail(await find(req.params.orderId)) });
});

export const updateOrder = handle(async (req, res) => {
  const body = adminEditSchema.parse(req.body);
  const { order, changes } = await editOrder(await find(req.params.orderId), body, req.kidsUser);
  res.json({ success: true, message: changes.length ? "Order saved." : body.notifyBuyer ? "Email is on its way." : "Nothing to change.", order: await detail(order) });
});

export const removeOrder = handle(async (req, res) => {
  const { confirm, acknowledgeRefundOwed } = deleteOrderSchema.parse(req.body);
  const order = await find(req.params.orderId);
  if (confirm !== order.orderId) throw new KidsError(400, "VALIDATION_ERROR", "Type the order ID exactly to delete it.", { issues: [{ path: "confirm", message: "The order ID doesn't match" }] });
  await deleteOrder(order, { admin: req.kidsUser, acknowledgeRefundOwed });
  res.json({ success: true, message: `Order ${order.orderId} was deleted for good.` });
});

export const removeOrders = handle(async (req, res) => {
  const { orderIds, acknowledgeRefundOwed } = bulkDeleteSchema.parse(req.body);
  const results = [];
  // One at a time: each has its own checks, and one refusal doesn't stop the rest.
  for (const orderId of [...new Set(orderIds)]) {
    try {
      await deleteOrder(await find(orderId), { admin: req.kidsUser, acknowledgeRefundOwed });
      results.push({ orderId, ok: true });
    } catch (error) {
      if (!(error instanceof KidsError)) console.error("[kids orders] delete:", orderId, error.message);
      results.push({ orderId, ok: false, message: error instanceof KidsError ? error.message : "Could not be deleted." });
    }
  }
  const done = results.filter((r) => r.ok).length;
  res.json({ success: true, done, failed: results.length - done, results });
});

/* ---------------- payments: the money side of every order ---------------- */

const PAYMENT_STATE = {
  paid: { status: "paid" },
  pending: { status: "created" },
  failed: { status: "failed" },
  refund_due: { "refund.status": { $in: REFUND_CAN_START } },
  // $and, so it can't replace the search's own $or.
  refunded: { $and: [{ $or: [{ "refund.status": "refunded" }, { refundedBeforePaise: { $gt: 0 } }] }] },
};

/* A day typed by the admin is a day in India. */
export const dayRange = (from, to) => {
  const range = {};
  if (from) range.$gte = new Date(`${from}T00:00:00+05:30`);
  if (to) range.$lte = new Date(`${to}T23:59:59.999+05:30`);
  return from || to ? { createdAt: range } : {};
};

export const listPayments = handle(async (req, res) => {
  const { state, gateway, mode, from, to, search, page, limit } = listPaymentsSchema.parse(req.query);
  const scope = { ...(gateway && { "payment.gateway": gateway }), ...(mode && { "payment.mode": mode }), ...dayRange(from, to) };
  if (search) {
    const pattern = new RegExp(escapeRegex(search), "i");
    scope.$or = ["orderId", "customer.email", "customer.name", "customer.phone", "payment.paymentId", "payment.gatewayOrderId", "refund.refundId", "refund.gatewayRefundId"].map((f) => ({ [f]: pattern }));
  }
  const filter = { ...scope, ...(state && PAYMENT_STATE[state]) };
  const [orders, total, groups, deleted] = await Promise.all([
    KidsOrder.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit),
    KidsOrder.countDocuments(filter),
    // The totals follow the search, gateway, mode and dates, but not the status tab. Test money is kept apart.
    KidsOrder.aggregate([
      { $match: scope },
      { $group: { _id: { status: "$status", mode: { $ifNull: ["$payment.mode", "free"] } }, count: { $sum: 1 }, paise: { $sum: "$amountPaise" }, refunded: { $sum: REFUNDED_SUM }, owed: { $sum: OWED_SUM } } },
    ]),
    KidsDeletionLog.countDocuments(),
  ]);

  const empty = () => ({ collectedPaise: 0, refundedPaise: 0, owedPaise: 0, netPaise: 0, paidCount: 0, pendingCount: 0, failedCount: 0 });
  const totals = { live: empty(), test: empty() };
  for (const g of groups) {
    const t = totals[g._id.mode === "test" ? "test" : "live"];
    if (g._id.status === "paid") {
      t.collectedPaise += g.paise;
      t.paidCount += g.count;
      t.refundedPaise += g.refunded;
      t.owedPaise += g.owed;
      t.netPaise = t.collectedPaise - t.refundedPaise;
    } else t[g._id.status === "failed" ? "failedCount" : "pendingCount"] += g.count;
  }
  res.json({ success: true, payments: orders.map(view), total, page, pages: Math.ceil(total / limit), totals, deletedCount: deleted });
});

/* ---------------- store settings ---------------- */

const group = (doc) => doc.toObject?.() || doc;

const settingsView = (s) => {
  const payments = paymentStatus("KIDS");
  return {
    shop: group(s.shop),
    delivery: group(s.delivery),
    cancellation: group(s.cancellation),
    returns: group(s.returns),
    fulfilment: group(s.fulfilment),
    digitalSalesEnabled: s.digitalSalesEnabled,
    physicalSalesEnabled: s.physicalSalesEnabled,
    storage: { provider: s.storage?.provider || "aws" },
    email: {
      sendAfterPurchase: s.email.sendAfterPurchase, attachFiles: s.email.attachFiles,
      maxAttachmentMb: s.email.maxAttachmentMb, supportEmail: s.email.supportEmail,
      provider: s.email.provider || "default", fallback: Boolean(s.email.fallback),
    },
    // Read-only facts from the server's .env (never the keys).
    server: {
      emailQueue: isMailQueueEnabled(),
      storage: storageOptions(),
      mail: { services: mailServiceOptions(), serverChoice: kidsMailProvider() || "platform" },
      logging: { ...lokiStatus(), level: String(process.env.KIDS_LOG_LEVEL || "info").toLowerCase() },
      gateway: payments.gateway,
      gateways: payments.gateways.filter((g) => KIDS_GATEWAYS.includes(g.id)),
    },
  };
};

export const getSettings = handle(async (req, res) => {
  res.json({ success: true, settings: settingsView(await getStoreSettings()) });
});

export const updateSettings = handle(async (req, res) => {
  const body = settingsSchema.parse(req.body);
  const settings = await getStoreSettings();
  const saved = { storage: settings.storage?.provider || "aws", mail: settings.email.provider || "default", fallback: Boolean(settings.email.fallback) };
  const provider = body.storage?.provider;
  // Only switch to storage that can really take a file now.
  if (provider && provider !== (settings.storage?.provider || "aws")) await checkProvider(provider);
  if (provider) settings.storage.provider = provider;
  const mail = body.email?.provider;
  // Only a service whose keys are on the server can be chosen: a store that can't send codes can't sign anyone up.
  if (mail && !["default", "platform"].includes(mail) && mail !== (settings.email.provider || "default")) {
    const service = mailServiceOptions().find((o) => o.id === mail);
    if (!service?.configured) throw new KidsError(400, "MAIL_NOT_CONFIGURED", `${service?.label || mail} is not set up on this server. Add ${(service?.missing || []).join(", ") || "its keys"} to the server's environment first.`, { issues: [{ path: "email.provider", message: "Not set up on the server" }] });
  }
  if (body.digitalSalesEnabled !== undefined) settings.digitalSalesEnabled = body.digitalSalesEnabled;
  if (body.physicalSalesEnabled !== undefined) settings.physicalSalesEnabled = body.physicalSalesEnabled;
  for (const name of ["email", "shop", "delivery", "cancellation", "returns", "fulfilment"]) {
    for (const [key, value] of Object.entries(body[name] || {})) settings[name][key] = value;
  }
  if (settings.cancellation.feeType === "percent" && settings.cancellation.feeValue > 100) {
    throw new KidsError(400, "VALIDATION_ERROR", "A percentage fee can't be more than 100.", { issues: [{ path: "cancellation.feeValue", message: "100 at most" }] });
  }
  settings.updatedBy = req.kidsUser._id;
  const before = saved;
  await settings.save();
  forgetMailChoice();
  const after = { storage: settings.storage?.provider || "aws", mail: settings.email.provider || "default" };
  if (before.storage !== after.storage || before.mail !== after.mail || saved.fallback !== Boolean(settings.email.fallback)) {
    klog.info("settings_changed", { admin: req.kidsUser._id ? String(req.kidsUser._id) : undefined, storageFrom: before.storage, storageTo: after.storage, mailFrom: before.mail, mailTo: after.mail, mailFallback: Boolean(settings.email.fallback) });
  }
  res.json({ success: true, message: "Settings saved.", settings: settingsView(settings) });
});

/* Settings > Email > "Send a test": one real email through one service, to see its keys work. Nothing is saved. */
export const sendTestEmail = handle(async (req, res) => {
  const { service, to } = mailTestSchema.parse(req.body);
  const option = mailServiceOptions().find((o) => o.id === service);
  if (!option?.configured) throw new KidsError(400, "MAIL_NOT_CONFIGURED", `${option?.label || service} is not set up on this server. Add ${(option?.missing || []).join(", ") || "its keys"} first.`);
  const started = Date.now();
  try {
    const info = await sendMailWith(service, to, `Test email | ${KIDS.name}`, `This is a test from the ${KIDS.name} admin. ${option.label} is working.`,
      `<p>This is a test from the <b>${KIDS.name}</b> admin.</p><p>${option.label} is working.</p>`, { from: kidsMailFrom(), ...(kidsSupportEmail() ? { replyTo: kidsSupportEmail() } : {}) });
    klog.info("mail_test_sent", { provider: service, to, ms: Date.now() - started, messageId: info?.messageId, admin: String(req.kidsUser._id) });
    res.json({ success: true, message: `Test email sent through ${option.label} to ${to}.` });
  } catch (error) {
    klog.error("mail_test_failed", { provider: service, to, ms: Date.now() - started, admin: String(req.kidsUser._id), ...errorFields(error) });
    throw new KidsError(502, "MAIL_TEST_FAILED", `${option.label} could not send it: ${String(error.message).slice(0, 200)}`);
  }
});
