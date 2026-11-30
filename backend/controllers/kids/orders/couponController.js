/* Admin: the kids store's discount codes. */
import { z } from "zod";

import KidsCoupon from "../../../models/kids/KidsCoupon.js";
import { KidsError, handle } from "../../../services/kids/errors.js";

const money = z.number().int().min(0).max(10_00_000_00);
const date = z.union([z.null(), z.literal("").transform(() => null), z.coerce.date()]);
const fields = {
  description: z.string().trim().max(200),
  type: z.enum(["percent", "fixed"]),
  value: z.number().int().min(1).max(10_00_000_00),
  maxDiscountPaise: money,
  minOrderPaise: money,
  usageLimit: z.number().int().min(0).max(1_000_000),
  perBuyerLimit: z.number().int().min(0).max(1000),
  startsAt: date,
  endsAt: date,
  active: z.boolean(),
  showInCart: z.boolean(),
  onPartialCancel: z.enum(["store", "recheck", "keep"]),
};
const code = z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{3,30}$/, "Use 3 to 30 letters, numbers, - or _");
const createSchema = z.strictObject({ ...fields, code }).partial().required({ code: true, type: true, value: true });
const updateSchema = z.strictObject(fields).partial();

const check = (c) => {
  const bad = (path, message) => { throw new KidsError(400, "VALIDATION_ERROR", message, { issues: [{ path, message }] }); };
  if (c.type === "percent" && c.value > 100) bad("value", "A percentage can't be more than 100");
  if (c.startsAt && c.endsAt && c.startsAt >= c.endsAt) bad("endsAt", "The end must be after the start");
};

const view = (c) => ({
  id: String(c._id), code: c.code, description: c.description, type: c.type, value: c.value,
  maxDiscountPaise: c.maxDiscountPaise, minOrderPaise: c.minOrderPaise, usageLimit: c.usageLimit,
  usedCount: c.usedCount, perBuyerLimit: c.perBuyerLimit, startsAt: c.startsAt, endsAt: c.endsAt, active: c.active, showInCart: Boolean(c.showInCart), onPartialCancel: c.onPartialCancel || "store",
});

export const listCoupons = handle(async (req, res) => {
  res.json({ success: true, coupons: (await KidsCoupon.find().sort({ createdAt: -1 }).limit(200)).map(view) });
});

export const createCoupon = handle(async (req, res) => {
  const coupon = new KidsCoupon({ ...createSchema.parse(req.body), createdBy: req.kidsUser._id });
  check(coupon);
  await coupon.save();
  res.status(201).json({ success: true, message: "Coupon created.", coupon: view(coupon) });
});

export const updateCoupon = handle(async (req, res) => {
  const coupon = await KidsCoupon.findById(req.params.id);
  if (!coupon) throw new KidsError(404, "NOT_FOUND", "Coupon not found.");
  coupon.set(updateSchema.parse(req.body));
  check(coupon);
  await coupon.save();
  res.json({ success: true, message: "Coupon saved.", coupon: view(coupon) });
});

/* Safe even after use: every order keeps its own copy of the discount and the rules it was given. */
export const deleteCoupon = handle(async (req, res) => {
  const coupon = await KidsCoupon.findByIdAndDelete(req.params.id);
  if (!coupon) throw new KidsError(404, "NOT_FOUND", "Coupon not found.");
  res.json({ success: true, message: `Coupon ${coupon.code} deleted for good.` });
});
