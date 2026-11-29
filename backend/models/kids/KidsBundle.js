import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { assetSchema, videoRefSchema, one, paise, text, list, lifecycleFields, seoFields } from "./catalogParts.js";

const { Schema } = mongoose;

/* Several books sold together at one price. MRP, savings and stock are worked out from the books. */
const kidsBundleSchema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    subtitle: text(),
    description: text(),
    highlights: list(),
    books: { type: [{ type: Schema.Types.ObjectId, ref: "KidsBook" }], default: [] }, // in display order

    media: { cover: one(), gallery: { type: [assetSchema], default: [] }, videos: { type: [videoRefSchema], default: [] } },

    formats: {
      physical: {
        enabled: { type: Boolean, default: false },
        pricePaise: paise(),
        sku: { type: String, default: undefined },
        maxPerOrder: { type: Number, default: 3, min: 1 },
        freeShipping: { type: Boolean, default: false },
        shippingChargePaise: paise(),
        codAllowed: { type: Boolean, default: false },
      },
      digital: { enabled: { type: Boolean, default: false }, pricePaise: paise() },
    },

    offer: { startsAt: { type: Date, default: undefined }, endsAt: { type: Date, default: undefined } },

    merchandising: {
      badge: text(),
      isFeatured: { type: Boolean, default: false },
      position: { type: Number, default: 9999 },
    },

    seo: seoFields(),
    internalNotes: text(),
    ...lifecycleFields(),
  },
  { timestamps: true, optimisticConcurrency: true, collection: `${KIDS.slug}_bundles` }
);

kidsBundleSchema.index({ slug: 1 }, { unique: true });
kidsBundleSchema.index(
  { "formats.physical.sku": 1 },
  { unique: true, partialFilterExpression: { "formats.physical.sku": { $type: "string" } } }
);
kidsBundleSchema.index({ books: 1 });
kidsBundleSchema.index({ deletedAt: 1, status: 1, "merchandising.position": 1 });

kidsBundleSchema.index({ "media.videos.video": 1 });

export default mongoose.models.KidsBundle || mongoose.model("KidsBundle", kidsBundleSchema);
