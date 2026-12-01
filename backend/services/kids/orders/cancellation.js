/*
  CANCELLING A PRINTED ORDER, AND PAYING THE MONEY BACK
  A buyer can cancel any time before delivery. Digital books can't be cancelled.
  Cancelling never moves money: it records what is owed, and an admin presses "Initiate refund".

  A refund must never be paid twice:
    1. only one request at a time can work on an order (it claims the refund first);
    2. our refund id is saved before the gateway is called;
    3. before calling again with a saved id, the gateway is asked whether it already has that refund.
  A new id is made only after the gateway says the earlier refund failed.
*/
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { getStoreSettings } from "../../../models/kids/KidsSettings.js";
import { fetchRefund, refundPayment, PaymentError } from "../../payments/index.js";
import { KidsError } from "../errors.js";
import { afterUnitsCancelled } from "../fulfilment/reconcile.js";
import { liveParcels } from "../fulfilment/rules.js";
import { confirmOrder } from "./checkout.js";
import { requestOrderEmail } from "./orderMail.js";
import { cancellationFeeFor } from "./products.js";
import { restock } from "./stock.js";
import { buyerBlock, cancelCartItems, quotePartial } from "./cartCancel.js";

const PRODUCT = "KIDS";
const LOCK_MS = 2 * 60_000;
export const BUYER_CAN_CANCEL = ["awaiting_address", "placed", "packed", "shipped"];
export const REFUND_CAN_START = ["requested", "failed", "unconfirmed"];

const mail = async (order, about) => {
  try {
    await requestOrderEmail(order, { attachFiles: false, ...(about ? { about } : {}) });
  } catch (error) {
    console.error("[kids refunds] could not start the email:", order.orderId, error.message);
  }
};

/* Was cancelling switched off when this order was placed? (Orders from before this was kept say no.) */
const orderedWithoutCancel = (order) => order.buyerCanCancel === false || order.cart?.rules?.buyerCanCancel === false;

/*
  Can the buyer cancel this order? It must have been allowed when they ordered AND be allowed now
  (storeAllows = the "Buyers can cancel" switch as it is today):
    switched off  -> no order can be cancelled, old ones too, at any stage, including one we oversold or
                     that was paid twice;
    ordered off   -> that order never can, even once the switch is on again.
  Staff can always cancel. A book marked "buyers can't cancel" stays so as well.
*/
export const isCancellable = (order, { storeAllows = true } = {}) => {
  if (order.kind !== "physical" || order.cancellation?.at || order.access?.revokedAt) return false;
  if (!storeAllows || orderedWithoutCancel(order)) return false;
  if (order.cart && order.status === "paid") return !buyerBlock(order);
  // One of its parcels has arrived: from here it is a return, not a cancellation.
  if (liveParcels(order).some((p) => p.status === "delivered")) return false;
  // A single printed book its seller marked "can't be cancelled".
  if (order.status === "paid" && order.items.some((i) => i.cancellable === false)) return false;
  return order.status === "paid" ? BUYER_CAN_CANCEL.includes(order.delivery?.status) : true;
};

/* No fee when the fault is ours: no stock left, or the same order paid twice. */
export const feeFor = (order) => {
  if (order.status !== "paid" || order.delivery?.stockShort || order.duplicateOf) return 0;
  if (order.cart) {
    // What cancelling everything still on the order would keep back.
    const open = BUYER_CAN_CANCEL.includes(order.delivery?.status);
    return open ? quotePartial(order, { by: "store", chargeFee: true }).feePaise : 0;
  }
  const perOrder = order.items.reduce((sum, i) => sum + (i.cancellationFeePaise || 0) * (i.quantity || 1), 0);
  return cancellationFeeFor(perOrder, 1, order.amountPaise);
};

const refuse = (order, storeAllows) => {
  if (order.kind !== "physical") throw new KidsError(409, "NOT_CANCELLABLE", "Printable books can't be cancelled, returned or refunded.");
  if (order.cancellation?.at || order.delivery?.status === "cancelled") throw new KidsError(409, "ORDER_CANCELLED", "This order is already cancelled.");
  if (order.delivery?.status === "delivered") throw new KidsError(409, "NOT_CANCELLABLE", "This order has been delivered, so it can't be cancelled. Please contact support.");
  if (!isCancellable(order, { storeAllows })) throw new KidsError(409, "NOT_CANCELLABLE", "This order can't be cancelled. Please contact support.");
};

/* An unpaid order is checked with the gateway first, so money already taken is counted. */
const latest = async (order) => {
  if (order.kind === "physical" && order.status !== "paid" && !order.cancellation?.at && order.payment.gatewayOrderId) {
    await confirmOrder(order, { confirmedBy: "browser" }).catch((error) => console.error("[kids cancel]", order.orderId, error.message));
  }
  return KidsOrder.findById(order._id);
};

const amounts = (order) => {
  const paidPaise = order.status === "paid" ? order.amountPaise : 0;
  const feePaise = feeFor(order);
  return { paid: order.status === "paid", paidPaise, feePaise, refundPaise: paidPaise - feePaise };
};

/* What the buyer is told before confirming. `lines` (cart orders only) = cancel just these. */
export const cancelQuote = async (given, { lines } = {}) => {
  const order = await latest(given);
  const { cancellation } = await getStoreSettings();
  refuse(order, cancellation.buyerCanCancel);
  if (lines?.length && !(order.cart && order.status === "paid")) {
    throw new KidsError(400, "VALIDATION_ERROR", "This order can only be cancelled as a whole.");
  }
  if (order.cart && order.status === "paid") {
    const plan = quotePartial(order, { lines, by: "buyer" });
    const { next, ...breakdown } = plan;
    return { order, paid: true, paidPaise: order.amountPaise, ...breakdown, requireReason: Boolean(order.cart.rules.requireReason) };
  }
  return { order, ...amounts(order), full: true };
};

/* Records the cancellation of a paid order in one step, from the delivery step we just looked at. */
export const cancelPaid = async (order, { by, reason, feePaise }) => {
  const stage = order.delivery.status;
  const now = new Date();
  const refundPaise = order.amountPaise - feePaise;
  const updated = await KidsOrder.findOneAndUpdate(
    { _id: order._id, status: "paid", "delivery.status": stage, "delivery.stockShort": order.delivery.stockShort, "cancellation.at": null, shipmentVersion: order.shipmentVersion || { $in: [0, null] } },
    {
      $set: {
        "delivery.status": "cancelled",
        "delivery.cancelledAt": now,
        "delivery.note": reason || "",
        cancellation: { at: now, by, stage, reason: reason || "", feePaise, refundPaise },
        refund: { status: refundPaise > 0 ? "requested" : "not_required", amountPaise: refundPaise, requestedAt: now },
      },
    },
    { new: true }
  );
  if (!updated) throw new KidsError(409, "VERSION_CONFLICT", "This order just changed. Please check it and try again.");
  if (stage !== "shipped") await restock(updated._id); // a sent parcel is added back by hand when it returns
  await afterUnitsCancelled(updated);
  await mail(updated);
  return KidsOrder.findById(updated._id);
};

/* expectedRefundPaise = the amount the buyer was shown. If it is no longer right, nothing happens. */
export const cancelByBuyer = async (given, { expectedRefundPaise, reason, lines }) => {
  const quote = await cancelQuote(given, { lines });
  const { order } = quote;
  if (quote.refundPaise !== expectedRefundPaise) {
    throw new KidsError(409, "REFUND_CHANGED", "The refund amount has changed. Please check it and confirm again.", { paidPaise: quote.paidPaise, feePaise: quote.feePaise, refundPaise: quote.refundPaise });
  }
  if (quote.requireReason && !reason) {
    throw new KidsError(400, "VALIDATION_ERROR", "Tell us why you are cancelling.", { issues: [{ path: "reason", message: "Tell us why you are cancelling" }] });
  }
  if (quote.paid) {
    return order.cart
      ? cancelCartItems(order, { lines, by: "buyer", reason, expectedRefundPaise })
      : cancelPaid(order, { by: "buyer", reason, feePaise: quote.feePaise });
  }

  const stopped = await KidsOrder.findOneAndUpdate(
    { _id: order._id, status: { $ne: "paid" }, "cancellation.at": null },
    { $set: { cancellation: { at: new Date(), by: "buyer", stage: "unpaid", reason: reason || "", feePaise: 0, refundPaise: 0 } } },
    { new: true }
  );
  if (!stopped) throw new KidsError(409, "VERSION_CONFLICT", "This order just changed. Please check it and try again.");
  return stopped;
};

/* ---------------- refunds ---------------- */

const gatewayRef = (order, refundId) => ({
  product: PRODUCT, gateway: order.payment.gateway, mode: order.payment.mode,
  gatewayOrderId: order.payment.gatewayOrderId, paymentId: order.payment.paymentId,
  refundId, gatewayRefundId: order.refund.gatewayRefundId,
});

/* Writes only if the refund is still the one we were working on. */
const writeRefund = (order, from, fields) =>
  KidsOrder.findOneAndUpdate(
    { _id: order._id, "refund.status": { $in: from }, "refund.refundId": order.refund.refundId ?? null },
    { $set: Object.fromEntries(Object.entries(fields).map(([k, v]) => [`refund.${k}`, v])) },
    { new: true }
  );

const outcome = (state) =>
  state === "processed" ? { status: "refunded", refundedAt: new Date() }
    : state === "failed" ? { status: "failed", error: "The gateway could not complete this refund. It can be started again." }
      : { status: "processing" };

/*
  A cart order cancelled in parts can owe more while a refund is on its way. Once that one is finished,
  the waiting amount becomes the next refund. Claimed in one step, so it can't be started twice.
  `attempt` carries on, so every refund keeps an id of its own at the gateway.
*/
export const startQueuedRefund = async (orderId) => {
  const order = await KidsOrder.findById(orderId);
  const done = order?.refund?.status === "refunded" ? order.refund.toObject() : null;
  if (!done || !(order.refundQueuedPaise > 0)) return order;
  const next = await KidsOrder.findOneAndUpdate(
    { _id: order._id, "refund.status": "refunded", "refund.refundId": done.refundId, refundQueuedPaise: order.refundQueuedPaise },
    {
      $set: { refund: { status: "requested", amountPaise: order.refundQueuedPaise, requestedAt: new Date(), attempt: done.attempt }, refundQueuedPaise: 0 },
      $inc: { refundedBeforePaise: done.amountPaise },
      $push: { refundHistory: done },
    },
    { new: true }
  );
  return next || KidsOrder.findById(orderId);
};

/* Money already sent back, and money still owed. For orders cancelled in one go these are just `refund`. */
export const refundedPaise = (o) => (o.refundedBeforePaise || 0) + (o.refund?.status === "refunded" ? o.refund.amountPaise : 0);
export const owedPaise = (o) => (o.refundQueuedPaise || 0) + (o.refund && !["refunded", "not_required"].includes(o.refund.status) ? o.refund.amountPaise : 0);

/* The same two sums inside database reports. */
export const REFUNDED_SUM = { $add: [{ $ifNull: ["$refundedBeforePaise", 0] }, { $cond: [{ $eq: ["$refund.status", "refunded"] }, "$refund.amountPaise", 0] }] };
export const OWED_SUM = { $add: [{ $ifNull: ["$refundQueuedPaise", 0] }, { $cond: [{ $in: ["$refund.status", ["requested", "failed", "unconfirmed", "initiating", "processing"]] }, "$refund.amountPaise", 0] }] };

/* Saves what the gateway said, and tells the buyer when the money is on its way or sent. */
const record = async (order, from, state, gatewayRefundId) => {
  const before = order.refund.status; // an unchanged status sends no second email
  const fields = { ...outcome(state), checkedAt: new Date(), lockedUntil: null, ...(gatewayRefundId ? { gatewayRefundId } : {}) };
  if (fields.status !== "failed") fields.error = "";
  const saved = await writeRefund(order, from, fields);
  if (saved && fields.status !== "failed" && fields.status !== before) await mail(saved, "refund");
  if (saved?.refund.status === "refunded" && saved.refundQueuedPaise > 0) return startQueuedRefund(saved._id);
  return saved || KidsOrder.findById(order._id);
};

const unsure = (order, message) =>
  writeRefund(order, ["initiating"], { status: "unconfirmed", error: String(message).slice(0, 300), lockedUntil: new Date(Date.now() + LOCK_MS), checkedAt: new Date() });

/* The admin's "Initiate refund". */
export const initiateRefund = async (given, adminId) => {
  if (!given.refund || given.refund.amountPaise <= 0) throw new KidsError(409, "INVALID_STATE", "There is nothing to refund on this order.");
  if (!given.payment.paymentId) throw new KidsError(409, "INVALID_STATE", "This order has no gateway payment to refund.");

  const now = new Date();
  let order = await KidsOrder.findOneAndUpdate(
    {
      _id: given._id,
      $or: [
        { "refund.status": { $in: ["requested", "failed"] } },
        // We don't know what happened: wait a little, so a slow first request can reach the gateway.
        { "refund.status": { $in: ["unconfirmed", "initiating"] }, "refund.lockedUntil": { $lt: now } },
      ],
    },
    { $set: { "refund.status": "initiating", "refund.lockedUntil": new Date(now.getTime() + LOCK_MS), "refund.initiatedAt": now, "refund.initiatedBy": adminId } },
    { new: true }
  );
  if (!order) {
    const status = (await KidsOrder.findById(given._id)).refund.status;
    const why = { refunded: "This order is already refunded.", processing: "This refund has already been started.", unconfirmed: "We're not sure the last try reached the gateway. Wait 2 minutes, then check its status.", initiating: "This refund is being started right now." }[status];
    throw new KidsError(409, "INVALID_STATE", why || "This refund can't be started.");
  }

  if (order.refund.refundId) {
    let found;
    try {
      found = await fetchRefund(gatewayRef(order, order.refund.refundId));
    } catch (error) {
      await unsure(order, error.detail || error.message);
      throw new KidsError(502, "GATEWAY_ERROR", "Couldn't check the earlier try with the gateway, so nothing was sent. Please try again shortly.");
    }
    if (found.status === "processed" || found.status === "pending") return record(order, ["initiating"], found.status, found.gatewayRefundId);
    if (found.status === "unknown") {
      await unsure(order, "The gateway can't say whether the earlier refund exists.");
      throw new KidsError(409, "INVALID_STATE", "Check this refund in the gateway dashboard.");
    }
  }

  // Keep the saved id unless the gateway said that refund failed (or there is none yet).
  const reuse = order.refund.refundId && !order.refund.gatewayRefundId;
  if (!reuse) {
    const attempt = order.refund.attempt + 1;
    order = await KidsOrder.findOneAndUpdate(
      { _id: order._id, "refund.status": "initiating" },
      { $set: { "refund.attempt": attempt, "refund.refundId": `RF${attempt}_${order.orderId}`.slice(0, 40) }, $unset: { "refund.gatewayRefundId": 1 } },
      { new: true }
    );
  }

  try {
    const result = await refundPayment({ ...gatewayRef(order, order.refund.refundId), amountPaise: order.refund.amountPaise, note: `Cancelled order ${order.orderId}` });
    return await record(order, ["initiating"], result.status, result.refundId);
  } catch (error) {
    // A clear "no" from the gateway means no refund was made. Anything else (time-out, outage) means we don't know.
    const refused = error instanceof PaymentError && (error.status === 400 || error.code === "GATEWAY_NOT_CONFIGURED");
    const reason = String(error.detail && typeof error.detail === "string" ? error.detail : error.message).slice(0, 300);
    if (refused) await writeRefund(order, ["initiating"], { status: "failed", error: reason, lockedUntil: null });
    else await unsure(order, reason);
    throw new KidsError(502, "REFUND_FAILED", refused ? `The gateway refused the refund: ${reason}` : "We couldn't confirm the refund. Wait 2 minutes, then press Check status. Don't refund it by hand yet.");
  }
};

/* Asks the gateway about a refund already sent. Never sends money. */
export const checkRefund = async (order) => {
  const refund = order.refund;
  if (!refund?.refundId || ["refunded", "not_required", "requested"].includes(refund.status)) return order;
  let found;
  try {
    found = await fetchRefund(gatewayRef(order, refund.refundId));
  } catch (error) {
    await KidsOrder.updateOne({ _id: order._id }, { $set: { "refund.checkedAt": new Date() } });
    throw new KidsError(502, "GATEWAY_ERROR", "Couldn't reach the gateway. Please try again shortly.");
  }
  const from = refund.status;
  const idle = !refund.lockedUntil || refund.lockedUntil < new Date();
  if (found.status === "processed") return record(order, [from], found.status, found.gatewayRefundId);
  if (found.status === "pending") return record(order, [from], found.status, found.gatewayRefundId);
  if (found.status === "failed") {
    // The gateway id is kept: it marks that this attempt is over, so the next one gets a new id.
    return (await writeRefund(order, [from], { status: "failed", gatewayRefundId: found.gatewayRefundId || refund.refundId, error: "The gateway could not complete this refund. It can be started again.", checkedAt: new Date(), lockedUntil: null })) || KidsOrder.findById(order._id);
  }
  if (found.status === "not_found" && ["unconfirmed", "initiating"].includes(from) && idle) {
    return (await writeRefund(order, [from], { status: "failed", error: "The gateway has no such refund. It is safe to start it again.", checkedAt: new Date(), lockedUntil: null })) || KidsOrder.findById(order._id);
  }
  await KidsOrder.updateOne({ _id: order._id }, { $set: { "refund.checkedAt": new Date() } });
  return KidsOrder.findById(order._id);
};

/* Background: follow refunds until the gateway says they are done. */
export const checkOpenRefunds = async ({ olderThanMs = 10 * 60_000, limit = 10 } = {}) => {
  // In case a server stopped between finishing one refund and starting the next.
  for (const { _id } of await KidsOrder.find({ "refund.status": "refunded", refundQueuedPaise: { $gt: 0 } }).select("_id").limit(limit)) {
    await startQueuedRefund(_id).catch((error) => console.error("[kids refunds] queued:", error.message));
  }
  const open = await KidsOrder.find({
    "refund.status": { $in: ["processing", "unconfirmed", "initiating"] },
    "refund.refundId": { $ne: null },
    $or: [{ "refund.checkedAt": null }, { "refund.checkedAt": { $lt: new Date(Date.now() - olderThanMs) } }],
  }).sort({ "refund.checkedAt": 1 }).limit(limit);
  for (const order of open) await checkRefund(order).catch((error) => console.error("[kids refunds]", order.orderId, error.message));
  return open.length;
};
