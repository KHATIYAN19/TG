import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";

const { Schema } = mongoose;

/* Who did what to the catalogue, and when. */
const schema = new Schema(
  {
    entity: { type: String, enum: ["book", "bundle", "product"], required: true },
    entityId: { type: Schema.Types.ObjectId, required: true },
    action: { type: String, required: true },
    actor: { type: Schema.Types.ObjectId, ref: "KidsUser", required: true },
    details: { type: Schema.Types.Mixed, default: undefined },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: `${KIDS.slug}_catalog_logs` }
);

schema.index({ entity: 1, entityId: 1, createdAt: -1 });

export default mongoose.models.KidsCatalogLog || mongoose.model("KidsCatalogLog", schema);
