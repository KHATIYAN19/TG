import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";
import { CA_LEVELS, GUIDANCE_CATEGORIES, GUIDANCE_STATUS } from "../../config/ca/guidance.js";

const { Schema } = mongoose;
const userRef = { type: Schema.Types.ObjectId, ref: "CaUser", default: null };

/* One time slot for ONE student. (CaSession is something else: a signed-in device.) */
const caGuidanceSessionSchema = new Schema(
  {
    host: { type: Schema.Types.ObjectId, ref: "CaUser", required: true },
    createdBy: userRef,
    slug: { type: String, required: true },

    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, required: true, trim: true, maxlength: 3000 }, // plain text
    category: { type: String, enum: Object.keys(GUIDANCE_CATEGORIES), required: true },
    caLevels: [{ type: String, enum: Object.keys(CA_LEVELS) }],
    priceInr: { type: Number, default: 0, min: 0 }, // whole rupees; 0 = free

    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    durationMinutes: { type: Number, required: true },

    // PRIVATE: only the host and session admins ever receive this.
    meeting: {
      url: { type: String, default: "" },
      provider: { type: String, default: "" },
      passcode: { type: String, default: "", maxlength: 60 },
      instructions: { type: String, default: "", maxlength: 1000 },
      verifiedAt: { type: Date, default: null },
      verifiedBy: userRef,
    },

    status: { type: String, enum: Object.values(GUIDANCE_STATUS), default: GUIDANCE_STATUS.DRAFT },
    // The latest feedback the HOST sees: why it was rejected, removed or cancelled.
    statusNote: { type: String, default: "", maxlength: 500 },
    submittedAt: { type: Date, default: null },
    publishedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: userRef,
    cancelledAt: { type: Date, default: null },

    deletedAt: { type: Date, default: null },
    deletedBy: userRef,

    history: {
      type: [{ _id: false, action: String, from: String, to: String, by: userRef, byAdmin: Boolean, note: String, at: Date }],
      select: false,
      default: [],
    },
  },
  {
    timestamps: true,
    collection: `${CA_PRODUCT.slug}_guidance_sessions`,
    // Every save checks the revision, so two people editing at once cannot overwrite each other.
    versionKey: "revision",
    optimisticConcurrency: true,
  }
);

caGuidanceSessionSchema.index({ slug: 1 }, { unique: true });
caGuidanceSessionSchema.index({ host: 1, deletedAt: 1, startsAt: -1 });
caGuidanceSessionSchema.index({ status: 1, deletedAt: 1, startsAt: 1 });
caGuidanceSessionSchema.index({ "meeting.url": 1, startsAt: 1 });

export default mongoose.models.CaGuidanceSession || mongoose.model("CaGuidanceSession", caGuidanceSessionSchema);
