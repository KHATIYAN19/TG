/*
  Cancelling some or all of a cart order. Like every cancellation here, it never moves money: it records
  what is owed, and an admin presses "Initiate refund" (cancellation.js). See refundSlot.js for how a
  later cancellation joins or follows an earlier refund.
*/
import KidsCoupon from "../../../models/kids/KidsCoupon.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { KidsError } from "../errors.js";
import { afterUnitsCancelled } from "../fulfilment/reconcile.js";
import { deliveredUnits, lineKey } from "../fulfilment/rules.js";
import { planCancel } from "./cartCancelPlan.js";
import { activeQuantity, isDownload, itemId, itemModel } from "./itemRef.js";
import { requestOrderEmail } from "./orderMail.js";
import { refundChange, sameRefund } from "./refundSlot.js";
import { returnExcess } from "./stock.js";

const STAGES = ["awaiting_address", "placed", "packed", "shipped"];

const refuse = (message, code = "NOT_CANCELLABLE") => new KidsError(409, code, message);
const storeFault = (order) => Boolean(order.duplicateOf || order.delivery?.stockShort);

/* How many of this line the buyer may cancel right now (store faults always may). */
export const buyerCancellable = (order, item) => {
  // Units in a parcel that has arrived are returned, not cancelled.
  const open = Math.max(0, activeQuantity(item) - (isDownload(item) ? 0 : deliveredUnits(order, lineKey(item))));
  // A download can't be handed back by cancelling; only a second payment for the same order undoes it.
  return (isDownload(item) ? Boolean(order.duplicateOf) : storeFault(order) || item.cancellable !== false) ? open : 0;
};
const buyerMayCancel = (order, item) => buyerCancellable(order, item) > 0;

/* Why the buyer can't cancel anything on a paid cart order, or null. */
export const buyerBlock = (order) => {
  const rules = order.cart.rules;
  if (order.cancellation?.at || order.delivery?.status === "cancelled") return "This order is already cancelled.";
  if (order.delivery?.status === "delivered") return "This order has been delivered, so it can't be cancelled. Please contact support.";
  if (order.access?.revokedAt) return "This order was closed. Please contact support.";
  if (storeFault(order)) return null;
  if (!rules.buyerCanCancel) return "Orders can't be cancelled online. Please contact support.";
  if (order.delivery?.status === "shipped" && !rules.allowAfterShipping) return "This parcel has been sent, so it can't be cancelled. Please contact support.";
  if (["packed", "shipped"].includes(order.delivery?.status) && rules.allowAfterPacking === false) return "This order has been packed, so it can't be cancelled. Please contact support.";
  if (rules.maxCancellations > 0 && (order.cancellations || []).filter((c) => c.by === "buyer").length >= rules.maxCancellations) {
    return "You've reached the number of cancellations allowed on this order. Please contact support.";
  }
  const active = order.items.filter((i) => activeQuantity(i) > 0);
  const parcel = active.filter((i) => !isDownload(i) || order.duplicateOf);
  if (!active.some((i) => buyerMayCancel(order, i))) return "The items in this order can't be cancelled.";
  if (!rules.allowPartial && !parcel.every((i) => buyerMayCancel(order, i))) return "This order has an item that can't be cancelled. Please contact support.";
  return null;
};

/* What is asked for, checked against the order. No lines = everything that may be cancelled. */
const selectionFor = (order, lines, by) => {
  const most = (i) => (by === "buyer" ? buyerCancellable(order, i) : activeQuantity(i));
  const allowed = order.items.filter((i) => most(i) > 0);
  if (!lines?.length) return allowed.map((i) => ({ lineId: i.lineId, quantity: most(i) }));

  const wanted = new Map();
  for (const { lineId, quantity } of lines) wanted.set(lineId, (wanted.get(lineId) || 0) + quantity);
  return [...wanted].map(([lineId, quantity]) => {
    const item = order.items.find((i) => i.lineId === lineId);
    if (!item) throw new KidsError(400, "VALIDATION_ERROR", "That item isn't part of this order.");
    if (quantity > activeQuantity(item)) throw refuse(`Only ${activeQuantity(item)} of "${item.title}" can still be cancelled.`, "VERSION_CONFLICT");
    if (!allowed.includes(item) || quantity > most(item)) throw refuse(`"${item.title}" can't be cancelled.`);
    return { lineId, quantity };
  });
};

/* The figures for a paid cart order, checked against the rules. Saves nothing. */
export const quotePartial = (order, { lines, by, chargeFee, customFeePaise }) => {
  if (!order.cart) throw new KidsError(400, "VALIDATION_ERROR", "Items can't be cancelled one by one on this order.");
  if (order.status !== "paid" || !STAGES.includes(order.delivery?.status)) {
    throw refuse(order.delivery?.status === "cancelled" ? "This order is already cancelled." : "This order can't be cancelled at this stage.",
      order.delivery?.status === "cancelled" ? "ORDER_CANCELLED" : "NOT_CANCELLABLE");
  }
  if (by === "buyer") {
    const why = buyerBlock(order);
    if (why) throw refuse(why);
  }
  const selection = selectionFor(order, lines, by);
  if (!selection.length) throw refuse("There is nothing left to cancel.");
  const plan = planCancel(order, selection, { by, chargeFee, customFeePaise });
  if (by === "buyer" && !order.cart.rules.allowPartial && !storeFault(order) && !plan.full && !plan.parcelEmpty) {
    throw refuse("This order can only be cancelled as a whole.", "PARTIAL_NOT_ALLOWED");
  }
  return plan;
};

/*
  Saves the cancellation in one step, only if the order is still exactly as we worked it out from:
  same delivery step, same earlier cancellations, same refund.
*/
export const cancelCartItems = async (order, { lines, by, reason, chargeFee, customFeePaise, expectedRefundPaise }) => {
  const plan = quotePartial(order, { lines, by, chargeFee, customFeePaise });
  if (expectedRefundPaise !== undefined && plan.refundPaise !== expectedRefundPaise) {
    throw new KidsError(409, "REFUND_CHANGED", "The refund amount has changed. Please check it and confirm again.", { feePaise: plan.feePaise, refundPaise: plan.refundPaise });
  }
  const stage = order.delivery.status;
  const now = new Date();
  const refund = refundChange(order, plan.refundPaise, plan.full, now);

  const set = {
    ...refund.set,
    "cart.subtotalPaise": plan.next.subtotalPaise,
    "cart.discountPaise": plan.next.discountPaise,
    "cart.shippingPaise": plan.next.shippingPaise,
  };
  const wanted = new Map(plan.lines.map((l) => [l.lineId, l.quantity]));
  let stillShort = false;
  order.items.forEach((item, index) => {
    const cancelled = (item.cancelledQuantity || 0) + (wanted.get(item.lineId) || 0);
    if (wanted.has(item.lineId)) set[`items.${index}.cancelledQuantity`] = cancelled;
    if (item.short && cancelled < item.quantity) stillShort = true;
  });
  set["delivery.stockShort"] = stillShort;

  const { full, parcelEmpty, next, freeWindow, lines: cancelledLines, ...figures } = plan;
  const entry = { id: `C${(order.cancellations?.length || 0) + 1}`, at: now, by, stage, reason: reason || "", lines: cancelledLines, ...figures };
  // Everything that had to be sent is gone, but printable books stay with the buyer: only the parcel is closed.
  if (parcelEmpty && !full) Object.assign(set, { "delivery.status": "cancelled", "delivery.cancelledAt": now, "delivery.note": reason || "" });
  if (full) {
    const earlier = order.cancellations || [];
    const total = (field) => earlier.reduce((t, c) => t + (c[field] || 0), 0) + plan[field];
    Object.assign(set, {
      "delivery.status": "cancelled",
      "delivery.cancelledAt": now,
      "delivery.note": reason || "",
      cancellation: { at: now, by, stage, reason: reason || "", feePaise: total("feePaise"), refundPaise: total("refundPaise") },
    });
  }

  const updated = await KidsOrder.findOneAndUpdate(
    {
      _id: order._id, status: "paid", "delivery.status": stage, "delivery.stockShort": order.delivery.stockShort,
      "cart.version": order.cart.version, shipmentVersion: order.shipmentVersion || { $in: [0, null] }, ...sameRefund(order),
    },
    {
      $set: set,
      $inc: { "cart.version": 1, ...refund.inc },
      $push: { cancellations: entry, ...refund.push },
    },
    { new: true }
  );
  if (!updated) throw refuse("This order just changed. Please check it and try again.", "VERSION_CONFLICT");

  // Nothing of the order is left: the buyer may use the coupon again, if the store says so.
  if (full && updated.coupon?.code && updated.cart.rules.restoreCouponOnFullCancel) {
    const claimed = await KidsOrder.updateOne({ _id: updated._id, "coupon.released": { $ne: true } }, { $set: { "coupon.released": true } });
    if (claimed.modifiedCount) await KidsCoupon.updateOne({ code: updated.coupon.code, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } });
  }
  for (const line of cancelledLines) {
    const item = updated.items.find((i) => i.lineId === line.lineId);
    await itemModel(item).updateOne({ _id: itemId(item), "stats.unitsSold": { $gte: line.quantity } }, { $inc: { "stats.unitsSold": -line.quantity } }, { timestamps: false });
  }
  if (stage !== "shipped") await returnExcess(updated._id); // a sent parcel is added back by hand when it returns
  await afterUnitsCancelled(updated);

  try {
    await requestOrderEmail(updated, { attachFiles: false, about: full ? undefined : "items_cancelled" });
  } catch (error) {
    console.error("[kids cancel] could not start the email:", updated.orderId, error.message);
  }
  return KidsOrder.findById(updated._id);
};
