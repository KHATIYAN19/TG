import { z } from "zod";

import { ITEM_FEE_TYPES, BINDINGS, BOOK_TYPES, FORMATS, GST_RATES, LIMITS, READING_LEVELS, STATUSES, UPLOAD_RULES } from "../../../config/kidsCatalog.js";
import { VIDEO_STATUSES } from "../../../models/kids/KidsVideo.js";

/*
  No defaults here (the models own them), so an update only touches what was sent.
  Objects are strict: an unknown or misspelled field is an error, and status / stats / owners
  can never be set through these.
*/
export const obj = (shape) => z.strictObject(shape);
export const str = (max) => z.string().trim().max(max);
export const strList = (items, max = 60) =>
  z.array(str(max).min(1)).max(items).transform((values) => [...new Set(values)]);
export const int = (min, max) => z.number().int().min(min).max(max);
export const money = int(0, LIMITS.maxPaise);
export const bool = z.boolean();
const id = z.string().regex(/^[a-f\d]{24}$/i, "Invalid id");
/* "" or null clears an optional value. */
export const clearable = (schema) => z.preprocess((v) => (v === "" ? null : v), schema.nullable());

export const slug = str(90).toLowerCase().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lower case letters, numbers and single hyphens");
export const sku = str(40).toUpperCase().regex(/^[A-Z0-9][A-Z0-9_-]*$/, "SKU can use letters, numbers, - and _");

const digits = (v) => (typeof v === "string" ? v.replace(/[\s-]/g, "").toUpperCase() : v);
const isbn13Ok = (v) => /^97[89]\d{10}$/.test(v) && [...v].reduce((sum, d, i) => sum + Number(d) * (i % 2 ? 3 : 1), 0) % 10 === 0;
const isbn10Ok = (v) => /^\d{9}[\dX]$/.test(v) && [...v].reduce((sum, d, i) => sum + (d === "X" ? 10 : Number(d)) * (10 - i), 0) % 11 === 0;
const isbn = (check, message) => z.preprocess((v) => (v === "" ? null : digits(v)), z.string().refine(check, message).nullable());

export const httpsUrl = z.union([z.literal(""), str(500).url().startsWith("https://", "Use an https:// link")]);
/* Admin only. Longer than httpsUrl: shop and drive links carry long query strings. https also keeps out javascript: links. */
export const internalLink = z.union([z.literal(""), str(2000).url("Enter a full link").startsWith("https://", "Use an https:// link")]);

export const asset = obj({
  key: str(600).min(1),
  fileName: str(200).optional(),
  alt: str(200).optional(),
  title: str(120).optional(),
  role: z.enum(["cover", "inside", "lifestyle", "back", "contents"]).optional(),
  photo: z.boolean().optional(),
  branded: z.boolean().optional(),
});
export const assets = (max) =>
  z.array(asset).max(max).refine((a) => new Set(a.map((x) => x.key)).size === a.length, "The same file is listed twice");

/* Videos are uploaded first (POST /videos), then listed here in display order. */
export const videoList = z
  .array(obj({ videoId: id, title: str(120).optional() }).transform(({ videoId, title }) => ({ video: videoId, title })))
  .max(LIMITS.maxVideos)
  .refine((v) => new Set(v.map((x) => x.video)).size === v.length, "The same video is listed twice");

export const seo = obj({ metaTitle: str(70), metaDescription: str(170) }).partial();

const physicalShape = {
  enabled: bool,
  mrpPaise: money,
  pricePaise: money,
  sku: clearable(sku),
  binding: z.enum(BINDINGS),
  paperType: str(80),
  isColorPrint: bool,
  weightGrams: clearable(int(1, 30000)),
  dimensions: obj({ lengthMm: int(1, 2000), widthMm: int(1, 2000), heightMm: int(1, 500) }).nullable(),
  trackStock: bool,
  lowStockAt: int(0, LIMITS.maxStock),
  allowBackorder: bool,
  maxPerOrder: int(1, 100),
  dispatchDays: int(0, 60),
  freeShipping: bool,
  shippingChargePaise: money,
  cancellable: bool,
  cancellationFeeType: z.enum(["default", ...ITEM_FEE_TYPES]),
  cancellationFeePaise: money,
  cancellationFeePercent: int(0, 100),
  codAllowed: bool,
  returnDays: int(0, 90),
  replacementDays: int(0, 90),
  returnFeeType: z.enum(ITEM_FEE_TYPES),
  returnFeeValue: money,
  replacementFeePaise: money,
};

const digital = obj({
  enabled: bool,
  mrpPaise: money,
  pricePaise: money,
  isFree: bool,
  files: assets(LIMITS.maxDigitalFiles),
  accessDays: int(0, 3650),
  maxDownloads: int(0, 100),
  allowOnlineReading: bool,
  returnDays: int(0, 90),
  returnFeeType: z.enum(ITEM_FEE_TYPES),
  returnFeeValue: money,
}).partial();

const bookShape = (physical) => ({
  title: str(160).min(2, "Enter a title"),
  slug,
  subtitle: str(200),
  shortDescription: str(300),
  description: str(10000),
  bookType: z.enum(BOOK_TYPES),
  authors: strList(10, 100),
  illustrators: strList(10, 100),
  translators: strList(10, 100),
  publisher: str(120),
  imprint: str(120),
  edition: str(60),
  publicationDate: clearable(z.coerce.date()),
  isbn13: isbn(isbn13Ok, "This is not a valid ISBN-13"),
  isbn10: isbn(isbn10Ok, "This is not a valid ISBN-10"),
  languages: strList(10, 40),
  pageCount: clearable(int(1, 5000)),
  audience: obj({
    ageMin: clearable(int(0, 18)),
    ageMax: clearable(int(0, 18)),
    readingLevel: z.enum(READING_LEVELS),
    gradeLevels: strList(15, 30),
    readingTimeMinutes: clearable(int(1, 2000)),
    skills: strList(20),
    themes: strList(20),
  }).partial(),
  categories: strList(10),
  tags: strList(30, 40),
  highlights: strList(12, 160),
  tableOfContents: strList(60, 160),
  safety: obj({ warnings: str(500), hasSmallParts: bool, contentNotes: str(500) }).partial(),
  compliance: obj({
    countryOfOrigin: str(60),
    hsnCode: z.union([z.literal(""), z.string().trim().regex(/^\d{4,8}$/, "HSN code is 4 to 8 digits")]),
    gstPercent: z.number().refine((v) => GST_RATES.includes(v), `GST must be one of ${GST_RATES.join(", ")}`),
    manufacturer: str(300),
  }).partial(),
  media: obj({
    cover: asset.nullable(),
    backCover: asset.nullable(),
    gallery: assets(LIMITS.maxGallery),
    videos: videoList,
    preview: asset.nullable(),
    showSample: bool,
    hideUntilPhotos: bool,
    videoUrl: httpsUrl,
  }).partial(),
  formats: obj({ physical, digital }).partial(),
  merchandising: obj({
    badge: str(30),
    isFeatured: bool,
    isNewArrival: bool,
    soldIndividually: bool,
    showReviews: bool,
    reviewsShown: int(1, 50),
    position: int(1, 9999),
    relatedBooks: z.array(id).max(12).transform((v) => [...new Set(v)]),
  }).partial(),
  seo,
  internalNotes: str(2000),
  internalLink,
});

export const version = int(0, Number.MAX_SAFE_INTEGER);

// Opening stock is set on create. After that it changes only through PATCH /books/:id/stock.
export const createBookSchema = obj(bookShape(obj({ ...physicalShape, stock: int(0, LIMITS.maxStock) }).partial()))
  .partial()
  .required({ title: true });
export const updateBookSchema = obj(bookShape(obj(physicalShape).partial())).partial().extend({ version });

const bundleShape = {
  title: str(160).min(2, "Enter a title"),
  slug,
  subtitle: str(200),
  description: str(10000),
  highlights: strList(12, 160),
  books: z
    .array(id)
    .max(LIMITS.maxBundleBooks)
    .refine((v) => new Set(v).size === v.length, "A book is listed twice"),
  media: obj({ cover: asset.nullable(), gallery: assets(LIMITS.maxGallery), videos: videoList }).partial(),
  formats: obj({
    physical: obj({
      enabled: bool,
      pricePaise: money,
      sku: clearable(sku),
      maxPerOrder: int(1, 100),
      freeShipping: bool,
      shippingChargePaise: money,
      codAllowed: bool,
    }).partial(),
    digital: obj({ enabled: bool, pricePaise: money }).partial(),
  }).partial(),
  offer: obj({ startsAt: clearable(z.coerce.date()), endsAt: clearable(z.coerce.date()) }).partial(),
  merchandising: obj({ badge: str(30), isFeatured: bool, position: int(1, 9999) }).partial(),
  seo,
  internalNotes: str(2000),
};

export const createBundleSchema = obj(bundleShape).partial().required({ title: true, books: true });
export const updateBundleSchema = obj(bundleShape).partial().extend({ version });

export const formatParam = z.enum(FORMATS);
export const toggleFormatSchema = obj({ enabled: bool });

export const stockSchema = obj({
  mode: z.enum(["add", "set"]),
  quantity: int(-LIMITS.maxStock, LIMITS.maxStock),
  reason: str(200).min(3, "Say why the stock is changing"),
}).refine((v) => v.mode === "add" || v.quantity >= 0, { path: ["quantity"], message: "Stock cannot be negative" });

export const flag = z.enum(["true", "false"]).transform((v) => v === "true");
const baseList = {
  search: str(120).optional(),
  status: z.enum(STATUSES).optional(),
  trash: flag.optional(),
  featured: flag.optional(),
  format: z.enum([...FORMATS, "both"]).optional(),
  sort: z.enum(["newest", "oldest", "updated", "title", "position"]).default("position"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};
export const listBooksSchema = obj({
  ...baseList,
  bookType: z.enum(BOOK_TYPES).optional(),
  category: str(60).optional(),
  language: str(40).optional(),
  age: z.coerce.number().int().min(0).max(18).optional(),
  lowStock: flag.optional(),
});
export const listBundlesSchema = obj({ ...baseList, bookId: id.optional() });

export const bulkSchema = obj({
  action: z.enum(["publish", "unpublish", "archive", "trash", "restore", "feature", "unfeature"]),
  ids: z.array(id).min(1).max(LIMITS.maxBulk).transform((v) => [...new Set(v)]),
});
export const reorderSchema = obj({
  items: z.array(obj({ id, position: int(1, 9999) })).min(1).max(LIMITS.maxBulk),
});
export const permanentDeleteSchema = obj({ confirmSlug: str(90) });

export const presignSchema = obj({
  purpose: z.enum(Object.keys(UPLOAD_RULES)),
  contentType: str(100).toLowerCase(),
  size: int(1, 1024 * 1024 * 1024),
  fileName: str(200).min(1),
});
export const presignBatchSchema = obj({ files: z.array(presignSchema).min(1).max(LIMITS.maxBatchUploads) });

export const createVideoSchema = obj({
  fileName: str(200).min(1),
  contentType: str(100).toLowerCase(),
  size: int(1, 5 * 1024 * 1024 * 1024),
  title: str(120).optional(),
});
export const updateVideoSchema = obj({ title: str(120) });
export const listVideosSchema = obj({
  status: z.enum(VIDEO_STATUSES).optional(),
  search: str(120).optional(),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});
