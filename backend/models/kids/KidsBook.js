import mongoose from "mongoose";

import { KIDS } from "../../config/kids.js";
import { BINDINGS, BOOK_TYPES, READING_LEVELS } from "../../config/kidsCatalog.js";
import { assetSchema, videoRefSchema, one, paise, text, list, lifecycleFields, seoFields } from "./catalogParts.js";

const { Schema } = mongoose;

const dimensionsSchema = new Schema({ lengthMm: Number, widthMm: Number, heightMm: Number }, { _id: false });

const kidsBookSchema = new Schema(
  {
    /* ---- the book ---- */
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    subtitle: text(),
    shortDescription: text(),
    description: text(),
    bookType: { type: String, enum: BOOK_TYPES, default: "story" },
    authors: list(),
    illustrators: list(),
    translators: list(),
    publisher: text(),
    imprint: text(),
    edition: text(),
    publicationDate: { type: Date, default: undefined },
    isbn13: { type: String, default: undefined },
    isbn10: { type: String, default: undefined },
    languages: list(),
    pageCount: { type: Number, default: undefined },

    /* ---- who it is for ---- */
    audience: {
      ageMin: { type: Number, default: undefined },
      ageMax: { type: Number, default: undefined },
      readingLevel: { type: String, enum: READING_LEVELS, default: "not_applicable" },
      gradeLevels: list(),
      readingTimeMinutes: { type: Number, default: undefined },
      skills: list(),
      themes: list(),
    },

    categories: list(),
    tags: list(),
    highlights: list(),
    tableOfContents: list(),

    safety: { warnings: text(), hasSmallParts: { type: Boolean, default: false }, contentNotes: text() },

    /* ---- tax and legal listing details ---- */
    compliance: {
      countryOfOrigin: text(),
      hsnCode: text(),
      gstPercent: { type: Number, default: 0 }, // prices are tax-inclusive
      manufacturer: text(), // printer / packer name and address
    },

    media: {
      cover: one(),
      backCover: one(),
      gallery: { type: [assetSchema], default: [] },
      videos: { type: [videoRefSchema], default: [] }, // uploaded videos
      preview: one(),
      // The admin's switch for "Read a free sample". On by default so books that already have a sample keep it;
      // nothing shows unless a sample file is uploaded too.
      showSample: { type: Boolean, default: true },
      // Admin switch: keep this book out of the shop until a real photo is uploaded (printed books whose pictures are illustrations).
      hideUntilPhotos: { type: Boolean, default: false },
      videoUrl: text(),
    },

    /* ---- how it is sold. Each format has its own switch and price (in paise) ---- */
    formats: {
      physical: {
        enabled: { type: Boolean, default: false },
        mrpPaise: paise(),
        pricePaise: paise(),
        sku: { type: String, default: undefined },
        binding: { type: String, enum: BINDINGS, default: "paperback" },
        paperType: text(),
        isColorPrint: { type: Boolean, default: true },
        weightGrams: { type: Number, default: undefined },
        dimensions: { type: dimensionsSchema, default: undefined },
        trackStock: { type: Boolean, default: true },
        stock: { type: Number, default: 0, min: 0 },
        lowStockAt: { type: Number, default: 5, min: 0 },
        allowBackorder: { type: Boolean, default: false },
        maxPerOrder: { type: Number, default: 5, min: 1 },
        dispatchDays: { type: Number, default: 2, min: 0 },
        freeShipping: { type: Boolean, default: false },
        shippingChargePaise: paise(),
        cancellable: { type: Boolean, default: true },
        // "default": the flat fee below if set, otherwise the store's rule.
        cancellationFeeType: { type: String, enum: ["default", "none", "flat", "percent"], default: "default" },
        cancellationFeePaise: paise(), // kept back per copy when a buyer cancels a paid printed order
        cancellationFeePercent: { type: Number, default: 0, min: 0, max: 100 },
        /* After delivery (returnDays below: 0 = no refund). */
        replacementDays: { type: Number, default: 0, min: 0 }, // 0 = no replacement
        returnFeeType: { type: String, enum: ["none", "flat", "percent"], default: "none" },
        returnFeeValue: { type: Number, default: 0, min: 0 }, // paise per copy, or percent
        replacementFeePaise: paise(), // per copy, paid online
        codAllowed: { type: Boolean, default: false },
        returnDays: { type: Number, default: 7, min: 0 },
      },
      digital: {
        enabled: { type: Boolean, default: false },
        mrpPaise: paise(),
        pricePaise: paise(),
        isFree: { type: Boolean, default: false },
        files: { type: [assetSchema], default: [] },
        accessDays: { type: Number, default: 0, min: 0 }, // 0 = lifetime
        maxDownloads: { type: Number, default: 5, min: 0 }, // 0 = unlimited
        allowOnlineReading: { type: Boolean, default: true },
        /* Money back on a download, counted from payment. 0 = not offered. A download can't be "replaced". */
        returnDays: { type: Number, default: 0, min: 0 }, // not used: printable books are never refunded
        returnFeeType: { type: String, enum: ["none", "flat", "percent"], default: "none" },
        returnFeeValue: { type: Number, default: 0, min: 0 }, // paise, or percent
      },
    },

    merchandising: {
      badge: text(),
      isFeatured: { type: Boolean, default: false },
      isNewArrival: { type: Boolean, default: false },
      soldIndividually: { type: Boolean, default: true }, // false = only inside bundles
      showReviews: { type: Boolean, default: false }, // list the written reviews on the book page
      reviewsShown: { type: Number, default: 5, min: 1, max: 50 }, // how many of them
      position: { type: Number, default: 9999 }, // lower shows first
      relatedBooks: { type: [{ type: Schema.Types.ObjectId, ref: "KidsBook" }], default: [] },
    },

    // Running totals of the reviews, adjusted whenever a review changes (services/kids/reviews.js), so pages never
    // have to add reviews up. count, sum (of stars) and verified cover visible reviews. Average = sum / count.
    rating: {
      count: { type: Number, default: 0 }, sum: { type: Number, default: 0 },
      verified: { type: Number, default: 0 }, hidden: { type: Number, default: 0 },
    },

    seo: seoFields(),
    internalNotes: text(), // admin only
    internalLink: text(), // admin only: e.g. supplier page, print file or sheet
    ...lifecycleFields(),
  },
  { timestamps: true, optimisticConcurrency: true, collection: `${KIDS.slug}_books` }
);

const whenString = (path) => ({ unique: true, partialFilterExpression: { [path]: { $type: "string" } } });

kidsBookSchema.index({ slug: 1 }, { unique: true });
kidsBookSchema.index({ isbn13: 1 }, whenString("isbn13"));
kidsBookSchema.index({ "formats.physical.sku": 1 }, whenString("formats.physical.sku"));
kidsBookSchema.index({ deletedAt: 1, status: 1, "merchandising.position": 1 });

kidsBookSchema.index({ "media.videos.video": 1 });

export default mongoose.models.KidsBook || mongoose.model("KidsBook", kidsBookSchema);
