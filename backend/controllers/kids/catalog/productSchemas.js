import { z } from "zod";

import { CANCEL_FEE_TYPES, GST_RATES, ITEM_FEE_TYPES, LIMITS, PRODUCT_TYPES, STATUSES } from "../../../config/kidsCatalog.js";
import { asset, assets, bool, clearable, int, money, obj, seo, sku, slug, str, strList, version, videoList, flag, httpsUrl, internalLink } from "./schemas.js";

const spec = obj({ name: str(60).min(1, "Name the detail"), value: str(200).min(1, "Fill in the detail") });

const shape = {
  title: str(160).min(2, "Enter a title"),
  slug,
  productType: z.enum(PRODUCT_TYPES),
  brand: str(120),
  shortDescription: str(300),
  description: str(10000),
  highlights: strList(12, 160),
  boxContents: strList(40, 160),
  howToUse: str(5000),
  specifications: z.array(spec).max(LIMITS.maxSpecs),
  categories: strList(10),
  tags: strList(30, 40),
  audience: obj({
    ageMin: clearable(int(0, 18)),
    ageMax: clearable(int(0, 18)),
    skills: strList(20),
    playersMin: clearable(int(1, 100)),
    playersMax: clearable(int(1, 100)),
    playTimeMinutes: clearable(int(1, 2000)),
  }).partial(),
  safety: obj({ warnings: str(500), hasSmallParts: bool, batteryRequired: bool, certifications: strList(10, 80) }).partial(),
  material: str(200),
  compliance: obj({
    countryOfOrigin: str(60),
    hsnCode: z.union([z.literal(""), z.string().trim().regex(/^\d{4,8}$/, "HSN code is 4 to 8 digits")]),
    gstPercent: z.number().refine((v) => GST_RATES.includes(v), `GST must be one of ${GST_RATES.join(", ")}`),
    manufacturer: str(300),
  }).partial(),
  media: obj({ cover: asset.nullable(), gallery: assets(LIMITS.maxGallery), videos: videoList, videoUrl: httpsUrl }).partial(),
  sku: clearable(sku),
  mrpPaise: money,
  pricePaise: money,
  trackStock: bool,
  lowStockAt: int(0, LIMITS.maxStock),
  allowBackorder: bool,
  maxPerOrder: int(1, 100),
  dispatchDays: int(0, 60),
  weightGrams: clearable(int(1, 50000)),
  dimensions: obj({ lengthMm: int(1, 3000), widthMm: int(1, 3000), heightMm: int(1, 3000) }).nullable(),
  freeShipping: bool,
  cancellation: obj({ allowed: bool, feeType: z.enum(CANCEL_FEE_TYPES), feeValue: money }).partial(),
  returns: obj({ returnDays: int(0, 90), replacementDays: int(0, 90), returnFeeType: z.enum(ITEM_FEE_TYPES), returnFeeValue: money, replacementFeePaise: money }).partial(),
  merchandising: obj({ badge: str(30), isFeatured: bool, isNewArrival: bool, showReviews: bool, reviewsShown: int(1, 50), position: int(1, 9999) }).partial(),
  seo,
  internalNotes: str(2000),
  internalLink,
};

// Opening stock is set on create. After that it changes only through PATCH /products/:id/stock.
export const createProductSchema = obj({ ...shape, stock: int(0, LIMITS.maxStock) }).partial().required({ title: true });
export const updateProductSchema = obj(shape).partial().extend({ version });

export const listProductsSchema = obj({
  search: str(120).optional(),
  status: z.enum(STATUSES).optional(),
  trash: flag.optional(),
  featured: flag.optional(),
  lowStock: flag.optional(),
  productType: z.enum(PRODUCT_TYPES).optional(),
  category: str(60).optional(),
  sort: z.enum(["newest", "oldest", "updated", "title", "position"]).default("position"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
