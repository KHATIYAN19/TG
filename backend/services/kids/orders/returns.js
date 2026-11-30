/*
  REFUNDS AND REPLACEMENTS AFTER DELIVERY
    requested ─▶ approved ─▶ (received) ─▶ refund:       completed (money owed; staff press "Initiate refund")
                    │                  └─▶ replacement:  replacement_shipped ─▶ completed
                    └─▶ rejected            (a buyer may withdraw before the items are received)

  What a buyer may ask for comes from each line's policy, copied onto the order when it was placed.
  Every change is one conditional update on `returnVersion`, so two requests or two staff clicks can't overlap.
  No money moves here except the replacement fee, which is a payment of its own.
*/
import { KIDS, kidsFrontendUrl } from "../../../config/kids.js";
import { FAULT_REASONS } from "../../../config/kidsCatalog.js";
import { BACKEND_URL } from "../../../config/urls.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { gatewayPhone } from "../../../utils/phone.js";
import { createPayment, fetchRefund, newOrderRef, refundPayment, verifyPayment, PaymentError } from "../../payments/index.js";
import { KidsError } from "../errors.js";
import { holdingsOf, isDownload, itemId, itemModel } from "./itemRef.js";
import { requestOrderEmail } from "./orderMail.js";
import { refundChange, sameRefund } from "./refundSlot.js";
import { planReturn } from "./returnPlan.js";

const PRODUCT = "KIDS";
const DAY = 86400_000;
const REUSE_MS = 23 * 3600_000;
const MAX_REQUESTS = 20;
const DEAD = ["rejected", "withdrawn"];

export const lineIdOf = (item) => item.lineId || "L1";
const refuse = (message, code = "INVALID_STATE", extra) => new KidsError(409, code, message, extra);
const changedMeanwhile = () => refuse("This order just changed. Please check it and try again.", "VERSION_CONFLICT");

/* ---------------- what may be asked for ---------------- */

/* Units already spoken for by a request that is open or done. */
const unitsAsked = (order, lineId) =>
  (order.returns || []).filter((r) => !DEAD.includes(r.status)).reduce((t, r) => t + r.lines.filter((l) => l.lineId === lineId).reduce((n, l) => n + l.quantity, 0), 0);

/* For one line: how many units are free to ask about, and until when. null = nothing can be asked. */
export const lineOptions = (order, item, now = new Date()) => {
  const rules = order.returnRules;
  // A printable book arrives the moment it is paid for, so its days start then, whatever the parcel is doing.
  if (isDownload(item)) {
    if (!rules?.enabled || order.status !== "paid" || !order.payment?.paidAt || order.access?.revokedAt) return null;
    const left = (item.quantity || 1) - (item.cancelledQuantity || 0) - unitsAsked(order, lineIdOf(item));
    const days = item.returnPolicy?.returnDays || 0;
    const end = days > 0 ? new Date(new Date(order.payment.paidAt).getTime() + days * DAY) : null;
    return left > 0 && end && now <= end ? { units: left, refundUntil: end, replacementUntil: null, faultUntil: null } : null;
  }
  const deliveredAt = order.delivery?.deliveredAt;
  if (!rules?.enabled || order.status !== "paid" || order.delivery?.status !== "delivered" || !deliveredAt || order.access?.revokedAt) return null;
  const units = item.quantity - (item.cancelledQuantity || 0) - unitsAsked(order, lineIdOf(item));
  const until = (days) => (days > 0 ? new Date(new Date(deliveredAt).getTime() + days * DAY) : null);
  const open = (date) => (date && now <= date ? date : null);
  const policy = item.returnPolicy || {};
  const refundUntil = open(until(policy.returnDays));
  const replacementUntil = open(until(policy.replacementDays));
  const faultUntil = open(until(rules.faultReportDays));
  if (units <= 0 || !(refundUntil || replacementUntil || faultUntil)) return null;
  return { units, refundUntil, replacementUntil, faultUntil };
};

const allows = (options, type, fault) => Boolean(options && ((type === "refund" ? options.refundUntil : options.replacementUntil) || (fault && options.faultUntil)));

const replacementFeeFor = (order, lines) =>
  lines.reduce((t, l) => t + (order.items.find((i) => lineIdOf(i) === l.lineId)?.returnPolicy?.replacementFeePaise || 0) * l.quantity, 0);

/* The usual decision on the fee: charge it, unless it was our fault and the store waives fees then. */
const usuallyCharged = (order, fault) => !(fault && order.returnRules?.waiveFeeForFault);

/* Checks a request and works out what it would come to. Saves nothing. */
export const quoteReturn = (order, { type, lines, reason }) => {
  const fault = FAULT_REASONS.includes(reason);
  const merged = new Map();
  for (const l of lines) merged.set(l.lineId, (merged.get(l.lineId) || 0) + l.quantity);
  const chosen = [...merged].map(([lineId, quantity]) => {
    const item = order.items.find((i) => lineIdOf(i) === lineId);
    if (!item) throw new KidsError(400, "VALIDATION_ERROR", "That item isn't part of this order.");
    const options = lineOptions(order, item);
    const word = type === "refund" ? "a refund" : "a replacement";
    if (!allows(options, type, fault)) throw refuse(`"${item.title}" can't be sent back for ${word}. It isn't offered for this item, or the time for it has passed.`, "NOT_RETURNABLE");
    if (quantity > options.units) throw refuse(`You can ask about ${options.units} of "${item.title}".`, "NOT_RETURNABLE");
    return { lineId, title: item.title, quantity };
  });
  const chargeFee = usuallyCharged(order, fault);
  const base = { type, reason, fault, lines: chosen };
  if (type === "replacement") return { ...base, replacementFeePaise: chargeFee ? replacementFeeFor(order, chosen) : 0 };
  const { next, ...figures } = planReturn(order, base, { chargeFee });
  return { ...base, ...figures };
};

/* ---------------- saving ---------------- */

const find = (order, returnId) => {
  const index = (order.returns || []).findIndex((r) => r.id === returnId);
  if (index < 0) throw new KidsError(404, "NOT_FOUND", "Request not found.");
  return { index, request: order.returns[index] };
};

const mail = async (order, returnId) => {
  try {
    await requestOrderEmail(order, { attachFiles: false, about: `return:${returnId}` });
  } catch (error) {
    console.error("[kids returns] could not start the email:", order.orderId, error.message);
  }
};

/* Changes one request, only if no request on the order changed since we read it. */
const change = async (order, index, fields, { set = {}, inc = {}, push, filter = {} } = {}) => {
  const updated = await KidsOrder.findOneAndUpdate(
    { _id: order._id, returnVersion: order.returnVersion || 0, ...filter },
    {
      $set: { ...Object.fromEntries(Object.entries(fields).map(([k, v]) => [`returns.${index}.${k}`, v])), ...set },
      $inc: { returnVersion: 1, ...inc },
      ...(push ? { $push: push } : {}),
    },
    { new: true }
  );
  if (!updated) throw changedMeanwhile();
  return updated;
};

const need = (request, statuses, message) => {
  if (!statuses.includes(request.status)) throw refuse(message || `A request that is "${request.status.replace(/_/g, " ")}" can't be changed this way.`);
};

export const requestReturn = async (order, body) => {
  const quote = quoteReturn(order, body);
  if ((order.returns?.length || 0) >= MAX_REQUESTS) throw refuse("This order has had many requests. Please contact support.");
  const entry = {
    id: `R${(order.returns?.length || 0) + 1}`, type: body.type, status: "requested", lines: quote.lines,
    reason: body.reason, fault: quote.fault, comment: body.comment || "", at: new Date(),
  };
  const downloadsOnly = quote.lines.every((l) => isDownload(order.items.find((i) => lineIdOf(i) === l.lineId)));
  const updated = await KidsOrder.findOneAndUpdate(
    // (Orders made before this field existed have no returnVersion stored.)
    { _id: order._id, status: "paid", ...(downloadsOnly ? {} : { "delivery.status": "delivered" }), returnVersion: order.returnVersion || { $in: [0, null] } },
    { $push: { returns: entry }, $inc: { returnVersion: 1 } },
    { new: true }
  );
  if (!updated) throw changedMeanwhile();
  await mail(updated, entry.id);
  return updated;
};

export const withdrawReturn = async (given, returnId) => {
  const order = await checkReturnFee(given, returnId);
  const { index, request } = find(order, returnId);
  need(request, ["requested", "approved"], "This request can't be withdrawn any more. Please contact support.");
  if (request.fee?.status === "paid") throw refuse("You have paid the replacement fee. Please contact support to withdraw.");
  return change(order, index, { status: "withdrawn" });
};

/* ---------------- staff ---------------- */

export const approveReturn = async (order, returnId, { message = "", chargeFee }, staff) => {
  const { index, request } = find(order, returnId);
  need(request, ["requested"]);
  const charge = chargeFee ?? usuallyCharged(order, request.fault);
  const feePaise = request.type === "replacement" && charge ? replacementFeeFor(order, request.lines) : 0;
  const updated = await change(order, index, {
    status: "approved", decidedAt: new Date(), decidedByName: staff.name, messageToBuyer: message, chargeFee: charge,
    ...(request.type === "replacement" ? { fee: { amountPaise: feePaise, status: feePaise ? "due" : "none" } } : {}),
  });
  await mail(updated, returnId);
  return updated;
};

/* A fee already paid is owed back. One still "due" stays so, to catch a payment that is on its way. */
const feeOwedBack = (request) => (request.fee?.status === "paid" ? { "fee.status": "refund_due" } : {});

export const rejectReturn = async (given, returnId, { message }, staff) => {
  if (!message || message.length < 3) throw new KidsError(400, "VALIDATION_ERROR", "Tell the buyer why.", { issues: [{ path: "message", message: "Tell the buyer why" }] });
  const order = await checkReturnFee(given, returnId);
  const { index, request } = find(order, returnId);
  need(request, ["requested", "approved", "received"]);
  const updated = await change(order, index, { status: "rejected", decidedAt: new Date(), decidedByName: staff.name, messageToBuyer: message, ...feeOwedBack(request) });
  await mail(updated, returnId);
  return updated;
};

/* Each wanted unit, for every place it comes from (a bundle set comes from several books). */
const places = (order, lines) =>
  lines.flatMap((line) => holdingsOf(order.items.find((i) => lineIdOf(i) === line.lineId)).map((holding) => ({ ...holding, quantity: line.quantity })));

const addStock = async (list) => {
  for (const { Model, id, prefix, quantity } of list) {
    await Model.updateOne({ _id: id, [`${prefix}trackStock`]: { $ne: false } }, { $inc: { [`${prefix}stock`]: quantity } }, { timestamps: false });
  }
};
const putBack = (order, lines) => addStock(places(order, lines));

/* The items have arrived. "restock" = they are fit to sell again. */
export const receiveReturn = async (order, returnId, { restock = false }) => {
  const { index, request } = find(order, returnId);
  need(request, ["approved"]);
  const updated = await change(order, index, { status: "received", receivedAt: new Date(), restocked: restock });
  if (restock) await putBack(updated, request.lines);
  return updated;
};

/* The figures staff see before recording a refund. */
export const refundPreview = (order, returnId) => {
  const { request } = find(order, returnId);
  if (request.type !== "refund") throw refuse("This is a replacement request.");
  const { next, ...figures } = planReturn(order, request, { chargeFee: request.chargeFee ?? usuallyCharged(order, request.fault) });
  return figures;
};

/* Records the money owed for an approved return. It is sent with "Initiate refund", like every refund. */
export const completeRefund = async (order, returnId, { restock = false, chargeFee, expectedRefundPaise }) => {
  const { index, request } = find(order, returnId);
  if (request.type !== "refund") throw refuse("This is a replacement request.");
  need(request, ["approved", "received"], "Approve the request first.");
  const charge = chargeFee ?? request.chargeFee ?? usuallyCharged(order, request.fault);
  const plan = planReturn(order, request, { chargeFee: charge });
  if (expectedRefundPaise !== undefined && expectedRefundPaise !== plan.refundPaise) {
    throw refuse("The refund amount has changed. Please check it and confirm again.", "REFUND_CHANGED", { refundPaise: plan.refundPaise });
  }
  const now = new Date();
  const refund = refundChange(order, plan.refundPaise, false, now);
  const items = {};
  for (const line of plan.lines) {
    const at = order.items.findIndex((i) => lineIdOf(i) === line.lineId);
    items[`items.${at}.returnedQuantity`] = (order.items[at].returnedQuantity || 0) + line.quantity;
  }
  const { next, lines, full, ...result } = plan;
  const shouldRestock = restock && !request.restocked;
  const updated = await change(order, index,
    { status: "completed", completedAt: now, chargeFee: charge, result, ...(shouldRestock ? { restocked: true } : {}) },
    {
      set: {
        ...refund.set, ...items,
        ...(order.cart ? { "cart.subtotalPaise": next.subtotalPaise, "cart.discountPaise": next.discountPaise, "cart.shippingPaise": next.shippingPaise } : {}),
      },
      inc: { ...refund.inc, ...(order.cart ? { "cart.version": 1 } : {}) },
      push: refund.push,
      filter: sameRefund(order),
    });
  if (shouldRestock) await putBack(updated, request.lines);
  for (const line of request.lines) {
    const item = updated.items.find((i) => lineIdOf(i) === line.lineId);
    await itemModel(item).updateOne({ _id: itemId(item), "stats.unitsSold": { $gte: line.quantity } }, { $inc: { "stats.unitsSold": -line.quantity } }, { timestamps: false });
  }
  await mail(updated, returnId);
  return updated;
};

/* Takes the new pieces from stock, all or none. Returns what was taken, so it can be undone. */
const takeForReplacement = async (order, lines) => {
  const taken = [];
  for (const place of places(order, lines)) {
    const { Model, id, prefix, quantity, title } = place;
    const doc = await Model.findById(id);
    const figures = doc && (prefix ? doc.formats.physical : doc);
    if (!figures || figures.trackStock === false) continue;
    const ok = await Model.updateOne(
      { _id: doc._id, ...(figures.allowBackorder ? {} : { [`${prefix}stock`]: { $gte: quantity } }) },
      [{ $set: { [`${prefix}stock`]: { $max: [0, { $subtract: [`$${prefix}stock`, quantity] }] } } }],
      { timestamps: false }
    );
    if (!ok.matchedCount) {
      await addStock(taken);
      throw refuse(`Not enough stock of "${title}" to send a replacement. Add stock, or turn this into a refund.`, "NOT_ENOUGH_STOCK");
    }
    taken.push(place);
  }
  return taken;
};

export const shipReplacement = async (given, returnId, { courier = "", trackingNumber = "", trackingUrl = "" }) => {
  if (courier.length < 2 || trackingNumber.length < 3) {
    throw new KidsError(400, "VALIDATION_ERROR", "Enter the courier and tracking number.", { issues: [{ path: courier.length < 2 ? "courier" : "trackingNumber", message: "Required" }] });
  }
  const order = await checkReturnFee(given, returnId);
  const { index, request } = find(order, returnId);
  if (request.type !== "replacement") throw refuse("This is a refund request.");
  need(request, ["approved", "received"], "Approve the request first.");
  if (request.fee?.status === "due") throw refuse("The buyer hasn't paid the replacement fee yet.", "FEE_UNPAID");
  const taken = await takeForReplacement(order, request.lines);
  try {
    const updated = await change(order, index, { status: "replacement_shipped", shipment: { courier, trackingNumber, trackingUrl, shippedAt: new Date() } });
    await mail(updated, returnId);
    return updated;
  } catch (error) {
    await addStock(taken);
    throw error;
  }
};

export const completeReplacement = async (order, returnId) => {
  const { index, request } = find(order, returnId);
  need(request, ["replacement_shipped"], "Send the replacement first.");
  const updated = await change(order, index, { status: "completed", completedAt: new Date() });
  await mail(updated, returnId);
  return updated;
};

/* When a replacement can't be sent. It was our choice, so no return fee, and a paid replacement fee is owed back. */
export const switchToRefund = async (given, returnId, { message = "" }) => {
  const order = await checkReturnFee(given, returnId);
  const { index, request } = find(order, returnId);
  if (request.type !== "replacement") throw refuse("This is already a refund request.");
  need(request, ["approved", "received"], "Only an approved replacement that hasn't been sent can become a refund.");
  const updated = await change(order, index, { type: "refund", requestedType: "replacement", chargeFee: false, ...(message ? { messageToBuyer: message } : {}), ...feeOwedBack(request) });
  await mail(updated, returnId);
  return updated;
};

/* ---------------- the replacement fee ---------------- */

const payable = (request) => request.type === "replacement" && ["approved", "received"].includes(request.status) && request.fee?.status === "due";
export const canPayFee = payable;

/* Asks the gateway about a fee payment. A payment that arrives after the request closed is marked to be paid back. */
export const checkReturnFee = async (order, returnId, { proof } = {}) => {
  const { index, request } = find(order, returnId);
  const fee = request.fee;
  if (fee?.status !== "due" || !fee.gatewayOrderId) return order;
  let result;
  try {
    result = await verifyPayment({ product: PRODUCT, gateway: fee.gateway, mode: fee.mode, gatewayOrderId: fee.gatewayOrderId, expectedAmountPaise: fee.amountPaise, proof });
  } catch (error) {
    if (error instanceof PaymentError) throw new KidsError(error.status, error.code, error.message);
    throw error;
  }
  if (result.status !== "paid") return order;
  const status = payable(request) ? "paid" : "refund_due";
  await KidsOrder.updateOne(
    { _id: order._id, [`returns.${index}.fee.status`]: "due", [`returns.${index}.fee.gatewayOrderId`]: fee.gatewayOrderId },
    { $set: { [`returns.${index}.fee.status`]: status, [`returns.${index}.fee.paymentId`]: result.paymentId, [`returns.${index}.fee.paidAt`]: new Date() }, $inc: { returnVersion: 1 } }
  );
  return KidsOrder.findById(order._id);
};

/* Opens (or reopens) the payment for a replacement fee. The amount is the one staff approved. */
export const payReturnFee = async (given, returnId, { gateway }) => {
  let order = await checkReturnFee(given, returnId);
  let { index, request } = find(order, returnId);
  if (request.fee?.status === "paid") return { order, checkout: null, state: "paid" };
  if (!payable(request)) throw refuse("There is no replacement fee to pay.");
  const fee = request.fee;
  if (fee.checkout && Date.now() - new Date(fee.startedAt).getTime() < REUSE_MS) return { order, checkout: fee.checkout, state: "pending", amountPaise: fee.amountPaise };

  const front = kidsFrontendUrl();
  if (!front) throw new KidsError(503, "PAYMENTS_UNAVAILABLE", "Payments are not set up yet.");
  const reference = newOrderRef("KRF");
  let started;
  try {
    const { name, email, phone } = order.customer;
    started = await createPayment({
      product: PRODUCT, gateway, orderRef: reference, amountPaise: fee.amountPaise, currency: "INR",
      customer: { id: order.orderId, name, email, phone: gatewayPhone({ mobile: phone }), rawPhone: phone },
      returnUrl: `${front}/payment/result?order=${encodeURIComponent(order.orderId)}`,
      webhookUrl: `${BACKEND_URL}/api/${KIDS.slug}/payments/webhook/${gateway}`,
      description: `Replacement fee for ${order.orderId}`.slice(0, 100), merchantName: KIDS.name, notes: { app: KIDS.slug, return_for: order.orderId },
    });
  } catch (error) {
    if (error instanceof PaymentError) throw new KidsError(error.status, error.code, error.message);
    throw error;
  }
  order = await change(order, index, {
    "fee.gateway": gateway, "fee.mode": started.mode, "fee.gatewayOrderId": started.gatewayOrderId,
    "fee.checkout": started.checkout, "fee.startedAt": new Date(),
  });
  return { order, checkout: started.checkout, state: "pending", amountPaise: fee.amountPaise };
};

/*
  Pays a replacement fee back. Never twice: our refund id is saved first (only one click can save it), and a
  later try asks the gateway about that id before sending anything.
*/
export const refundReturnFee = async (order, returnId) => {
  const { index, request } = find(order, returnId);
  const fee = request.fee;
  if (fee?.status !== "refund_due") throw refuse("There is no replacement fee to pay back.");
  const ref = (refundId) => ({ product: PRODUCT, gateway: fee.gateway, mode: fee.mode, gatewayOrderId: fee.gatewayOrderId, paymentId: fee.paymentId, refundId });
  const done = () => KidsOrder.findOneAndUpdate(
    { _id: order._id, [`returns.${index}.fee.status`]: "refund_due" },
    { $set: { [`returns.${index}.fee.status`]: "refunded", [`returns.${index}.fee.refundedAt`]: new Date() }, $inc: { returnVersion: 1 } },
    { new: true }
  );
  let refundId = fee.refundId;
  try {
    if (refundId) {
      // A first request may still be on its way to the gateway.
      if (Date.now() - new Date(request.fee.lockedUntil || 0).getTime() < 0) throw refuse("This refund was just tried. Wait 2 minutes and try again.");
      const found = await fetchRefund(ref(refundId));
      if (["processed", "pending"].includes(found.status)) return await done();
      if (found.status === "unknown") throw refuse("Check this refund in the gateway dashboard.");
      if (found.status === "failed") refundId = `${refundId}x`.slice(0, 40);
    } else refundId = `RFF_${returnId}_${order.orderId}`.slice(0, 40);
    order = await change(order, index, { "fee.refundId": refundId, "fee.lockedUntil": new Date(Date.now() + 120_000) });
    const sent = await refundPayment({ ...ref(refundId), amountPaise: fee.amountPaise, note: `Replacement fee ${order.orderId}` });
    if (sent.status === "failed") throw refuse("The gateway could not complete this refund. Try again.", "REFUND_FAILED");
    return await done();
  } catch (error) {
    if (error instanceof PaymentError) throw new KidsError(502, "REFUND_FAILED", "The refund could not be confirmed. Wait 2 minutes, then try again. Don't refund it by hand yet.");
    throw error;
  }
};

/* Background: fee payments whose result we haven't heard. */
export const checkOpenReturnFees = async ({ limit = 10 } = {}) => {
  const open = await KidsOrder.find({ returns: { $elemMatch: { "fee.status": "due", "fee.gatewayOrderId": { $ne: null }, "fee.startedAt": { $gt: new Date(Date.now() - 24 * 3600_000) } } } }).limit(limit);
  for (const order of open) {
    for (const request of order.returns.filter((r) => r.fee?.status === "due" && r.fee.gatewayOrderId)) {
      const fresh = await KidsOrder.findById(order._id);
      await checkReturnFee(fresh, request.id).catch((error) => console.error("[kids returns] fee check:", order.orderId, error.message));
    }
  }
  return open.length;
};

/* Money from gateway webhooks that belongs to a replacement fee. */
export const settleFeeWebhook = async (gateway, gatewayOrderId) => {
  const order = await KidsOrder.findOne({ returns: { $elemMatch: { "fee.gateway": gateway, "fee.gatewayOrderId": gatewayOrderId } } });
  if (!order) return;
  const request = order.returns.find((r) => r.fee?.gatewayOrderId === gatewayOrderId);
  await checkReturnFee(order, request.id);
};

