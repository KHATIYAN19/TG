/*
  THE SUM BEHIND A RETURN (money back after delivery). Pure, and balanced the same way as a cancellation:
    refund = what the kept items cost before − what they cost after − the return fee.
  chargeFee is staff's decision; with it off there is no fee and the coupon is left alone.
*/
import { couponSlice, rechecksCoupon, ruleFee, settleKept, unitsGivenBack } from "./money.js";

const unitsKept = (item) => item.quantity - unitsGivenBack(item);

/* What the order's kept items cost now. Cart orders store it; a single printed-book order is worked out. */
export const keptFigures = (order) => {
  // A download order's lines already hold what was paid for each, coupon included.
  if (order.kind !== "physical") return { subtotal: order.items.reduce((t, i) => t + i.pricePaise * unitsKept(i), 0), discount: 0, shipping: 0 };
  if (order.cart) return { subtotal: order.cart.subtotalPaise, discount: order.cart.discountPaise, shipping: order.cart.shippingPaise };
  const subtotal = order.items.reduce((t, i) => t + i.pricePaise * unitsKept(i), 0);
  const given = order.items.reduce((t, i) => t + couponSlice(i, 0, unitsGivenBack(i)), 0);
  const discount = subtotal ? Math.max(0, (order.coupon?.discountPaise || 0) - given) : 0;
  return { subtotal, discount, shipping: order.shippingPaise || 0 };
};

export const planReturn = (order, request, { chargeFee }) => {
  const rules = order.returnRules || {};
  const wanted = new Map(request.lines.map((l) => [l.lineId, l.quantity]));
  const idOf = (item) => item.lineId || "L1";
  const chosen = order.items.filter((i) => wanted.get(idOf(i)) > 0);
  const full = order.items.every((i) => unitsKept(i) - (wanted.get(idOf(i)) || 0) <= 0);

  let itemsPaise = 0;
  let share = 0;
  let fees = 0;
  const lines = chosen.map((item) => {
    const quantity = wanted.get(idOf(item));
    const slice = couponSlice(item, unitsGivenBack(item), quantity);
    itemsPaise += item.pricePaise * quantity;
    share += slice;
    const policy = item.returnPolicy || {};
    const feePaise = chargeFee ? ruleFee({ type: policy.returnFeeType, value: policy.returnFeeValue }, item.pricePaise, quantity, slice) : 0;
    fees += feePaise;
    return { lineId: idOf(item), title: item.title, quantity, feePaise };
  });

  const before = keptFigures(order);
  const subtotal = before.subtotal - itemsPaise;
  const couponSharePaise = full ? before.discount : Math.min(share, before.discount);

  let discount = before.discount - couponSharePaise;
  let couponTakenBack = 0;
  const minimum = rules.coupon?.minOrderPaise || 0;
  if (chargeFee && !full && discount > 0 && subtotal < minimum && rechecksCoupon(rules.coupon, rules.reclaimCouponBelowMinimum)) {
    couponTakenBack = discount;
    discount = 0;
  }
  // Delivery was used, so it is returned only when everything came back through our fault.
  const shipping = full && !chargeFee && request.fault && rules.refundDeliveryOnFaultReturn ? 0 : before.shipping;

  const settled = settleKept(before, { subtotal, discount, shipping }, couponTakenBack);
  const feePaise = Math.min(settled.gross, fees);
  return {
    full,
    lines,
    itemsPaise,
    couponSharePaise,
    couponTakenBackPaise: settled.takenBack,
    deliveryChargedPaise: 0,
    deliveryRefundPaise: Math.max(0, before.shipping - settled.shipping),
    feePaise,
    refundPaise: settled.gross - feePaise,
    next: { subtotalPaise: subtotal, discountPaise: settled.discount, shippingPaise: settled.shipping },
  };
};
