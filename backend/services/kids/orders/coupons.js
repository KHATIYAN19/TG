/* Coupon rules. The discount is always worked out here, never taken from the browser. */
import KidsCoupon from "../../../models/kids/KidsCoupon.js";
import KidsOrder from "../../../models/kids/KidsOrder.js";
import { KidsError } from "../errors.js";

const GATEWAY_MIN_PAISE = 100;
const rupeeText = (paise) => `Rs ${(paise / 100).toLocaleString("en-IN")}`;
const refuse = (message = "This coupon code isn't valid.") => new KidsError(400, "INVALID_COUPON", message, { issues: [{ path: "couponCode", message }] });

export const discountFor = (coupon, subtotalPaise) => {
  let off = coupon.type === "percent" ? Math.floor((subtotalPaise * coupon.value) / 100) : coupon.value;
  if (coupon.maxDiscountPaise) off = Math.min(off, coupon.maxDiscountPaise);
  off = Math.min(off, subtotalPaise);
  // Gateways refuse less than Rs 1: leave Rs 1 to pay unless the order is fully free.
  const left = subtotalPaise - off;
  return left > 0 && left < GATEWAY_MIN_PAISE ? Math.max(0, subtotalPaise - GATEWAY_MIN_PAISE) : off;
};

/* What the database knows about a code and this buyer. It needs no total, so it can be asked while the items are still being read. */
export const findCoupon = async ({ code, email }) => {
  const wanted = String(code).trim().toUpperCase();
  const [coupon, used] = await Promise.all([
    KidsCoupon.findOne({ code: wanted }),
    email ? KidsOrder.countDocuments({ "coupon.code": wanted, "coupon.released": { $ne: true }, "customer.email": email, status: "paid" }) : 0,
  ]);
  return { coupon, used };
};

/* email may be unknown while the buyer is still typing; the per-buyer limit is checked again when ordering. */
export const applyCoupon = async ({ code, subtotalPaise, email, found }) => {
  const { coupon, used } = await (found || findCoupon({ code, email }));
  const now = new Date();
  if (!coupon || !coupon.active || (coupon.startsAt && coupon.startsAt > now)) throw refuse();
  if (coupon.endsAt && coupon.endsAt <= now) throw refuse("This coupon has expired.");
  if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) throw refuse("This coupon has been fully used.");
  if (subtotalPaise <= 0) throw refuse("This is already free.");
  if (subtotalPaise < coupon.minOrderPaise) throw refuse(`This coupon needs an order of at least ${rupeeText(coupon.minOrderPaise)}.`);
  if (email && coupon.perBuyerLimit && used >= coupon.perBuyerLimit) throw refuse("You have already used this coupon.");
  const discountPaise = discountFor(coupon, subtotalPaise);
  if (!discountPaise) throw refuse("This coupon gives no discount on this order.");
  return { coupon, discountPaise };
};

/*
  A fully free order is finished the moment it is made, so its use is taken first, in one step,
  and the limit can't be passed by many requests at once.
*/
export const reserveUse = async (coupon) => {
  const taken = await KidsCoupon.updateOne(
    { _id: coupon._id, ...(coupon.usageLimit ? { usedCount: { $lt: coupon.usageLimit } } : {}) },
    { $inc: { usedCount: 1 } }
  );
  if (!taken.modifiedCount) throw refuse("This coupon has been fully used.");
};

export const countUse = (code) => KidsCoupon.updateOne({ code }, { $inc: { usedCount: 1 } });
