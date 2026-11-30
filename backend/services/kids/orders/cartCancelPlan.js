/*
  THE SUM BEHIND A CART CANCELLATION. Pure: an order goes in, figures come out, nothing is saved.

    refund = what the kept items cost before  −  what they cost after  −  the cancellation fee

  So whatever is cancelled, in however many steps:  paid = kept items + refunds + fees.

  Penalties (fee, delivery now due, coupon taken back) apply when the BUYER chooses to cancel, or when the
  store cancels for them and ticks "keep the fee". Never when it is our fault (sold out, paid twice).
*/
import { activeQuantity, isDownload } from "./itemRef.js";
import { couponSlice, rechecksCoupon, ruleFee, settleKept, unitsGivenBack } from "./money.js";

const HOUR = 3600_000;

/*
  selection       [{ lineId, quantity }] with quantities above 0, already checked against the order.
  customFeePaise  a fee staff typed themselves (store cancellations only).
  Returns the full breakdown plus `next` (the kept figures).
*/
export const planCancel = (order, selection, { by, chargeFee = false, customFeePaise, now = new Date() }) => {
  const { cart, delivery } = order;
  const rules = cart.rules;
  const shipped = delivery.status === "shipped";
  const wanted = new Map(selection.map((s) => [s.lineId, s.quantity]));
  const chosen = order.items.filter((i) => wanted.get(i.lineId) > 0);
  const keptAfter = order.items.map((i) => ({ item: i, units: activeQuantity(i) - (wanted.get(i.lineId) || 0) })).filter((k) => k.units > 0);
  const full = keptAfter.length === 0;
  // Nothing left to send (printable books may remain): delivery is judged as for a whole cancellation.
  const parcelEmpty = keptAfter.every((k) => isDownload(k.item)) && chosen.some((i) => !isDownload(i));

  const soldOut = Boolean(delivery.stockShort) && (full || chosen.every((i) => i.short));
  const ourFault = Boolean(order.duplicateOf) || soldOut;
  const custom = by === "store" && customFeePaise !== undefined && !ourFault;
  const penalise = !ourFault && (by === "buyer" || Boolean(chargeFee));
  // Soon after paying, a buyer may cancel without a fee. Delivery and coupon rules still apply.
  const paidAt = order.payment?.paidAt;
  const freeUntil = rules.freeCancelHours > 0 && paidAt ? new Date(new Date(paidAt).getTime() + rules.freeCancelHours * HOUR) : null;
  const inFreeWindow = by === "buyer" && Boolean(freeUntil && now <= freeUntil);

  let itemsPaise = 0;
  let share = 0;
  let lineFees = 0;
  const lines = chosen.map((item) => {
    const quantity = wanted.get(item.lineId);
    const slice = couponSlice(item, unitsGivenBack(item), quantity);
    itemsPaise += item.pricePaise * quantity;
    share += slice;
    const feePaise = penalise && !inFreeWindow && !item.short ? ruleFee(item.feeRule, item.pricePaise, quantity, slice) : 0;
    lineFees += feePaise;
    return { lineId: item.lineId, title: item.title, quantity, feePaise };
  });

  const before = { subtotal: cart.subtotalPaise, discount: cart.discountPaise, shipping: cart.shippingPaise };
  const subtotal = before.subtotal - itemsPaise;
  const couponSharePaise = full ? before.discount : Math.min(share, before.discount);

  let discount = before.discount - couponSharePaise;
  let couponTakenBack = 0;
  const minimum = rules.coupon?.minOrderPaise || 0;
  if (penalise && !full && discount > 0 && subtotal < minimum && rechecksCoupon(rules.coupon, rules.reclaimCouponBelowMinimum)) {
    couponTakenBack = discount;
    discount = 0;
  }

  let shipping = before.shipping;
  // What the kept parcel is worth: downloads don't count towards free delivery.
  const parcelPaise = subtotal - keptAfter.reduce((t, k) => t + (isDownload(k.item) ? k.item.pricePaise * k.units : 0), 0);
  if (full || parcelEmpty) {
    // A parcel already sent has used its delivery, unless the fault is ours or the store chose to cancel.
    const giveBack = !penalise || (!shipped && rules.refundDeliveryOnFullCancel);
    if (giveBack) shipping = 0;
  } else if (
    // An order that shipped free by amount owes the whole charge once it drops below it. If an earlier,
    // cheaper cancellation could only cover part of the charge, the rest is collected now.
    penalise && rules.recoverDeliveryBelowFree && rules.wasFreeByAmount && rules.freeAbovePaise > 0 &&
    shipping < rules.deliveryChargePaise && parcelPaise < rules.freeAbovePaise && !keptAfter.every((k) => k.item.freeShipping)
  ) {
    shipping = rules.deliveryChargePaise;
  }

  const settled = settleKept(before, { subtotal, discount, shipping }, couponTakenBack);

  let wantedFee = lineFees + (penalise && shipped && !inFreeWindow ? rules.shippedFeePaise || 0 : 0);
  if (rules.feeCapPaise > 0) {
    const alreadyKept = (order.cancellations || []).reduce((t, c) => t + (c.feePaise || 0), 0);
    wantedFee = Math.min(wantedFee, Math.max(0, rules.feeCapPaise - alreadyKept));
  }
  if (custom) wantedFee = customFeePaise;
  const feePaise = Math.min(settled.gross, wantedFee);

  return {
    full,
    parcelEmpty,
    lines,
    itemsPaise,
    couponSharePaise,
    couponTakenBackPaise: settled.takenBack,
    deliveryChargedPaise: Math.max(0, settled.shipping - before.shipping),
    deliveryRefundPaise: Math.max(0, before.shipping - settled.shipping),
    feePaise,
    refundPaise: settled.gross - feePaise,
    freeWindow: inFreeWindow,
    next: { subtotalPaise: subtotal, discountPaise: settled.discount, shippingPaise: settled.shipping },
  };
};
