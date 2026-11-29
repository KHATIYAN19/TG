import * as options from "../../../config/kidsCatalog.js";
import KidsBook from "../../../models/kids/KidsBook.js";
import KidsBundle from "../../../models/kids/KidsBundle.js";
import KidsProduct from "../../../models/kids/KidsProduct.js";
import { handle } from "../../../services/kids/errors.js";
import { createCatalogUpload } from "../../../services/kids/catalog/media.js";
import { presignSchema, presignBatchSchema } from "./schemas.js";

/* Dropdown choices and upload limits, so the admin screen never hard-codes them. */
export const catalogMeta = handle(async (req, res) => {
  const [categories, languages, productCategories] = await Promise.all([
    KidsBook.distinct("categories", { deletedAt: null }),
    KidsBook.distinct("languages", { deletedAt: null }),
    KidsProduct.distinct("categories", { deletedAt: null }),
  ]);
  res.json({
    success: true,
    bookTypes: options.BOOK_TYPES,
    productTypes: options.PRODUCT_TYPES,
    readingLevels: options.READING_LEVELS,
    bindings: options.BINDINGS,
    statuses: options.STATUSES,
    gstRates: options.GST_RATES,
    limits: options.LIMITS,
    video: {
      contentTypes: Object.keys(options.VIDEO.types), maxBytes: options.VIDEO.maxBytes,
      maxSeconds: options.VIDEO.maxSeconds, partSize: options.VIDEO.partSize,
    },
    uploads: Object.fromEntries(
      Object.entries(options.UPLOAD_RULES).map(([name, r]) => [name, { contentTypes: Object.keys(r.types), maxBytes: r.maxBytes }])
    ),
    inUse: { categories: categories.sort(), languages: languages.sort(), productCategories: productCategories.sort() },
  });
});

/* Numbers for the admin dashboard. */
export const catalogSummary = handle(async (req, res) => {
  const counts = async (Model) => {
    const [groups, trashed] = await Promise.all([
      Model.aggregate([{ $match: { deletedAt: null } }, { $group: { _id: "$status", count: { $sum: 1 } } }]),
      Model.countDocuments({ deletedAt: { $ne: null } }),
    ]);
    return { draft: 0, published: 0, archived: 0, ...Object.fromEntries(groups.map((g) => [g._id, g.count])), trash: trashed };
  };

  const tracked = { deletedAt: null, "formats.physical.enabled": true, "formats.physical.trackStock": true };
  const [books, bundles, outOfStock, lowStock] = await Promise.all([
    counts(KidsBook),
    counts(KidsBundle),
    KidsBook.countDocuments({ ...tracked, "formats.physical.stock": 0 }),
    KidsBook.countDocuments({
      ...tracked,
      "formats.physical.stock": { $gt: 0 },
      $expr: { $lte: ["$formats.physical.stock", "$formats.physical.lowStockAt"] },
    }),
  ]);
  res.json({ success: true, books, bundles, stock: { outOfStock, lowStock } });
});

/* Step 1 of every file: get a one-time upload form, then send the file straight to S3. */
export const presignCatalogUpload = handle(async (req, res) => {
  const body = presignSchema.parse(req.body);
  res.status(201).json({ success: true, upload: await createCatalogUpload(body) });
});

/* Many images at once, in one request. */
export const presignCatalogUploads = handle(async (req, res) => {
  const { files } = presignBatchSchema.parse(req.body);
  const uploads = [];
  for (const file of files) uploads.push(await createCatalogUpload(file));
  res.status(201).json({ success: true, uploads });
});
