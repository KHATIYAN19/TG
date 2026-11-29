/* Sums shared by cancellations (before delivery) and returns (after it), so they always agree. */

/* Units whose money has already been given back, by either route. */
export const unitsGivenBack = (item) => (item.cancelledQuantity || 0) + (item.returnedQuantity || 0);

/* This line's coupon share for units `from`..`from+count`. Worked out cumulatively, so parts always add up. */
export const couponSlice = (item, from, count) => {
  const at = (units) => Math.floor(((item.discountPaise || 0) * units) / (item.quantity || 1));
  return at(from + count) - at(from);
};

/*
  rule = { type: none|flat|percent, value }. A percentage is of what was really paid for those units.
  An item's fee is never more than what was paid for that item. Without this, a fee bigger than a cheap item
  would come out of other items' money when cancelled together, but not when cancelled one by one.
*/
export const ruleFee = (rule, unitPricePaise, quantity, couponSharePaise) => {
  if (!rule?.type || rule.type === "none") return 0;
  const paid = Math.max(0, unitPricePaise * quantity - couponSharePaise);
  const fee = rule.type === "flat" ? (rule.value || 0) * quantity : Math.floor((paid * (rule.value || 0)) / 100);
  return Math.min(fee, paid);
};

/* Is the coupon re-checked against its minimum? The coupon may decide for itself, else the store does. */
export const rechecksCoupon = (coupon, storeSetting) =>
  coupon?.onPartialCancel === "keep" ? false : coupon?.onPartialCancel === "recheck" ? true : Boolean(storeSetting);

/*
  Taking things off an order never makes the buyer owe more: a new delivery charge is dropped first,
  then taken-back coupon money is returned. Works on { subtotal, discount, shipping } and returns them settled.
*/
export const settleKept = (before, next, couponTakenBack) => {
  let { discount, shipping } = next;
  let takenBack = couponTakenBack;
  const oldKept = before.subtotal - before.discount + before.shipping;
  let over = next.subtotal - discount + shipping - oldKept;
  if (over > 0) {
    const fromDelivery = Math.min(over, Math.max(0, shipping - before.shipping));
    shipping -= fromDelivery;
    over -= fromDelivery;
    if (over > 0) {
      const returned = Math.min(over, takenBack);
      discount += returned;
      takenBack -= returned;
    }
  }
  return { discount, shipping, takenBack, gross: Math.max(0, oldKept - (next.subtotal - discount + shipping)) };
};
