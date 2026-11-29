import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

const { Schema } = mongoose;

/* One row per signed-in device. Deleting the row signs that device out immediately. */
const kidsSessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "KidsUser", required: true, index: true },
    authVersion: { type: Number, required: true },

    // Hashes only; the raw refresh token lives in the browser cookie.
    refreshHash: { type: String, required: true, select: false },
    // Replaced tokens. Valid until `validUntil` (lost responses, parallel tabs);
    // presented after that, it is treated as a stolen copy and the session is ended.
    oldRefresh: {
      type: [{ _id: false, hash: String, validUntil: Date }],
      select: false,
      default: [],
    },
    rotatedAt: { type: Date, default: Date.now },

    device: { name: String, browser: String, os: String, type: { type: String }, userAgent: String },
    ipAddress: String,
    lastActiveAt: { type: Date, default: Date.now },

    // MongoDB removes the row after this time.
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: `${KIDS.slug}_sessions` }
);

kidsSessionSchema.index({ refreshHash: 1 });
kidsSessionSchema.index({ "oldRefresh.hash": 1 }, { sparse: true });
kidsSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.KidsSession || mongoose.model("KidsSession", kidsSessionSchema);
