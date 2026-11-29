import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

/* Discount codes for the kids store only (Target Trek has its own coupons). */
const schema = new mongoose.Schema(
  {
    code: { type: String, required: true, uppercase: true, trim: true },
    description: { type: String, default: "", trim: true },
    type: { type: String, enum: ["percent", "fixed"], required: true },
    value: { type: Number, required: true, min: 1 }, // percent: 1-100, fixed: paise
    maxDiscountPaise: { type: Number, default: 0 }, // 0 = no cap
    minOrderPaise: { type: Number, default: 0 },
    usageLimit: { type: Number, default: 0 }, // 0 = unlimited
    usedCount: { type: Number, default: 0 },
    perBuyerLimit: { type: Number, default: 1 }, // per email address, 0 = unlimited
    startsAt: { type: Date, default: null },
    endsAt: { type: Date, default: null },
    active: { type: Boolean, default: true },
    showInCart: { type: Boolean, default: false }, // advertised in the cart, with how much more is needed
    // When part of an order is cancelled or returned and what is kept falls below minOrderPaise:
    // store = follow the store setting, recheck = take the discount back, keep = leave it on the kept items.
    onPartialCancel: { type: String, enum: ["store", "recheck", "keep"], default: "store" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "KidsUser" },
  },
  { timestamps: true, collection: `${KIDS.slug}_coupons` }
);
schema.index({ code: 1 }, { unique: true });

export default mongoose.models.KidsCoupon || mongoose.model("KidsCoupon", schema);
