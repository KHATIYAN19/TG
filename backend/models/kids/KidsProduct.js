import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { CANCEL_FEE_TYPES, PRODUCT_TYPES } from "../../config/kidsCatalog.js";
import { assetSchema, videoRefSchema, one, paise, text, list, lifecycleFields, seoFields } from "./catalogParts.js";

const { Schema } = mongoose;

const dimensionsSchema = new Schema({ lengthMm: Number, widthMm: Number, heightMm: Number }, { _id: false });
const specSchema = new Schema({ name: { type: String, trim: true }, value: { type: String, trim: true } }, { _id: false });

/* A physical thing that is not a book: flash cards, games, puzzles, toys, kits, stationery. */
const schema = new Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    productType: { type: String, enum: PRODUCT_TYPES, default: "other" },
    brand: text(),
    shortDescription: text(),
    description: text(),
    highlights: list(),
    boxContents: list(), // what is in the box
    howToUse: text(), // how to play or use it
    specifications: { type: [specSchema], default: [] },
    categories: list(),
    tags: list(),

    audience: {
      ageMin: { type: Number, default: undefined },
      ageMax: { type: Number, default: undefined },
      skills: list(),
      playersMin: { type: Number, default: undefined },
      playersMax: { type: Number, default: undefined },
      playTimeMinutes: { type: Number, default: undefined },
    },

    safety: {
      warnings: text(),
      hasSmallParts: { type: Boolean, default: false },
      batteryRequired: { type: Boolean, default: false },
      certifications: list(),
    },
    material: text(),
    compliance: {
      countryOfOrigin: text(),
      hsnCode: text(),
      gstPercent: { type: Number, default: 0 }, // prices are tax-inclusive
      manufacturer: text(), // maker / packer / importer name and address
    },

    media: {
      cover: one(),
      gallery: { type: [assetSchema], default: [] },
      videos: { type: [videoRefSchema], default: [] },
      videoUrl: text(),
    },

    /* ---- price and stock (money in paise) ---- */
    sku: { type: String, default: undefined },
    mrpPaise: paise(),
    pricePaise: paise(),
    trackStock: { type: Boolean, default: true },
    stock: { type: Number, default: 0, min: 0 },
    lowStockAt: { type: Number, default: 5, min: 0 },
    allowBackorder: { type: Boolean, default: false },
    maxPerOrder: { type: Number, default: 10, min: 1 },
    dispatchDays: { type: Number, default: 2, min: 0 },
    weightGrams: { type: Number, default: undefined },
    dimensions: { type: dimensionsSchema, default: undefined },
    freeShipping: { type: Boolean, default: false }, // an order of only such items ships free

    /* ---- cancelling. "default" follows the store setting. feeValue: paise per unit (flat) or percent. ---- */
    cancellation: {
      allowed: { type: Boolean, default: true },
      feeType: { type: String, enum: CANCEL_FEE_TYPES, default: "default" },
      feeValue: { type: Number, default: 0, min: 0 },
    },

    /* ---- after delivery. 0 days = not offered. ---- */
    returns: {
      returnDays: { type: Number, default: 0, min: 0 }, // money back
      replacementDays: { type: Number, default: 0, min: 0 },
      returnFeeType: { type: String, enum: ["none", "flat", "percent"], default: "none" },
      returnFeeValue: { type: Number, default: 0, min: 0 }, // paise per unit, or percent
      replacementFeePaise: paise(), // per unit, paid online
    },

    merchandising: {
      badge: text(),
      isFeatured: { type: Boolean, default: false },
      isNewArrival: { type: Boolean, default: false },
      showReviews: { type: Boolean, default: true },
      reviewsShown: { type: Number, default: 10, min: 1, max: 50 },
      position: { type: Number, default: 9999 },
    },

    // Same running totals as books (services/kids/reviews.js).
    rating: {
      count: { type: Number, default: 0 }, sum: { type: Number, default: 0 },
      verified: { type: Number, default: 0 }, hidden: { type: Number, default: 0 },
    },

    seo: seoFields(),
    internalNotes: text(), // admin only
    internalLink: text(), // admin only: e.g. supplier page, design file or sheet
    ...lifecycleFields(),
  },
  { timestamps: true, optimisticConcurrency: true, collection: `${KIDS.slug}_products` }
);

schema.index({ slug: 1 }, { unique: true });
schema.index({ sku: 1 }, { unique: true, partialFilterExpression: { sku: { $type: "string" } } });
schema.index({ deletedAt: 1, status: 1, "merchandising.position": 1 });
schema.index({ "media.videos.video": 1 });

export default mongoose.models.KidsProduct || mongoose.model("KidsProduct", schema);
