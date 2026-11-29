import mongoose from "mongoose";

import { CA_PRODUCT } from "../../config/ca/product.js";

const { Schema } = mongoose;

/* One document. A field that was never saved falls back to DEFAULT_GUIDANCE_SETTINGS. */
const caGuidanceSettingsSchema = new Schema(
  {
    _id: { type: String, default: "guidance" },
    creationEnabled: Boolean,
    requireReview: Boolean,
    allowPaid: Boolean,
    maxPriceInr: Number,
    maxOpenSessions: Number,
    minLeadMinutes: Number,
    maxAdvanceDays: Number,
    allowedProviders: { type: [String], default: undefined },
    extraMeetingDomains: { type: [String], default: undefined },
    updatedBy: { type: Schema.Types.ObjectId, ref: "CaUser" },
  },
  { timestamps: true, collection: `${CA_PRODUCT.slug}_settings` }
);

export default mongoose.models.CaGuidanceSettings || mongoose.model("CaGuidanceSettings", caGuidanceSettingsSchema);
