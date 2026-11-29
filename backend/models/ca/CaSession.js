import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";

const { Schema } = mongoose;

/* One row per signed-in device. Deleting the row signs that device out immediately. */
const caSessionSchema = new Schema(
  {
    user: { type: Schema.Types.ObjectId, ref: "CaUser", required: true, index: true },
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
  { timestamps: true, collection: `${CA_PRODUCT.slug}_sessions` }
);

caSessionSchema.index({ refreshHash: 1 });
caSessionSchema.index({ "oldRefresh.hash": 1 }, { sparse: true });
caSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.models.CaSession || mongoose.model("CaSession", caSessionSchema);
