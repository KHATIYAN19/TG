/*
  THE PUBLIC STORE (no sign-in). Two rules:
    1. Only books that are published, not in the trash and sold on their own.
    2. Every answer is built field by field below. Nothing is passed through, so new or private
       fields (paid files, stock counts, SKUs, notes, who edited what) can never leak by accident.
*/
import { z } from "zod";

import { BOOK_TYPES, FORMATS } from "../../config/kidsCatalog.js";
import KidsBook from "../../models/kids/KidsBook.js";
import KidsVideo from "../../models/kids/KidsVideo.js";
import { KidsError, handle } from "../../services/kids/errors.js";
import { publicAsset } from "../../services/kids/catalog/media.js";
import { escapeRegex } from "../../services/kids/catalog/common.js";
import { videoView } from "../../services/kids/video/playback.js";
import { bookPrice, bundleBooks, hasStock, isBundleBuyable, isBuyable, isPhysicalBuyable, liveBundle, liveBundleFilter, printablePolicy } from "../../services/kids/orders/products.js";
import { ratingView } from "../../services/kids/reviews.js";
import { bookFeeRule, bundleSale, returnPolicyOf } from "../../services/kids/orders/cart.js";
import KidsBundle from "../../models/kids/KidsBundle.js";
import { getStoreSettings } from "../../models/kids/KidsSettings.js";

const VISIBLE = Object.freeze({ status: "published", deletedAt: null, "merchandising.soldIndividually": { $ne: false } });

const listSchema = z.strictObject({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(60).optional(),
  language: z.string().trim().max(40).optional(),
  bookType: z.enum(BOOK_TYPES).optional(),
  format: z.enum(FORMATS).optional(),
  // an age band such as 3-5: books whose range overlaps it
  ages: z.string().regex(/^(\d{1,2})-(\d{1,2})$/, "Use an age band like 3-5").optional(),
  sort: z.enum(["recommended", "newest", "price_low", "price_high"]).default("recommended"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});

/* ---------- shapes ---------- */

const image = async (asset, fallbackAlt) => {
  const a = await publicAsset(asset);
  if (!a?.url) return null;
  return { url: a.url, srcset: a.srcset, width: a.width, height: a.height, placeholder: a.placeholder, alt: a.alt || fallbackAlt };
};

/* A shopper learns whether it can be had, not how many are in the warehouse. */
const availability = (p) => {
  if (!p.trackStock) return "in_stock";
  if (p.stock <= 0) return p.allowBackorder ? "backorder" : "out_of_stock";
  return p.stock <= p.lowStockAt ? "few_left" : "in_stock";
};

const prices = (f, free = false) => ({
  pricePaise: free ? 0 : f.pricePaise,
  mrpPaise: f.mrpPaise,
  discountPercent: !free && f.mrpPaise > f.pricePaise ? Math.round(((f.mrpPaise - f.pricePaise) * 100) / f.mrpPaise) : 0,
});

const FILE_KINDS = { "application/pdf": "PDF", "application/epub+zip": "EPUB", "audio/mpeg": "MP3 audio", "audio/mp4": "M4A audio", "audio/x-m4a": "M4A audio" };

const card = async (book, settings) => {
  const { physical, digital } = book.formats;
  return {
    rating: ratingView(book.rating),
    canBuy: isBuyable(book, settings), // the digital copy can be ordered now
    slug: book.slug,
    title: book.title,
    shortDescription: book.shortDescription,
    authors: book.authors,
    bookType: book.bookType,
    categories: book.categories,
    languages: book.languages,
    ageMin: book.audience.ageMin ?? null,
    ageMax: book.audience.ageMax ?? null,
    badge: book.merchandising.badge || "",
    isNewArrival: book.merchandising.isNewArrival,
    cover: await image(book.media.cover, `Cover of ${book.title}`),
    // A few inside pictures for the card. Public gallery pictures only, never the paid files.
    peeks: (await Promise.all(book.media.gallery.slice(0, 4).map((a, i) => image(a, `${book.title}, picture ${i + 1}`)))).filter(Boolean),
    physical: physical.enabled ? { ...prices(physical), availability: availability(physical), canBuy: isPhysicalBuyable(book, settings) } : null,
    digital: digital.enabled ? { ...prices(digital, digital.isFree), isFree: digital.isFree, canBuy: isBuyable(book, settings) } : null,
  };
};

const detail = async (book) => {
  const { physical, digital } = book.formats;
  const settings = await getStoreSettings();
  const canBuy = isBuyable(book, settings);
  const videoIds = book.media.videos.map((v) => v.video);
  const found = videoIds.length ? await KidsVideo.find({ _id: { $in: videoIds }, status: "ready" }) : [];
  const byId = new Map(found.map((v) => [String(v._id), v]));

  const videos = await Promise.all(
    book.media.videos.filter((ref) => byId.has(String(ref.video))).map(async (ref) => {
      const v = await videoView(byId.get(String(ref.video)));
      // hlsUrl carries a short-lived pass for this one video, handed out only for a published book.
      return { id: v.id, title: ref.title || v.title || "Video", duration: v.duration, poster: v.poster, hlsUrl: v.hlsUrl };
    })
  );

  const images = (await Promise.all([
    image(book.media.cover, `Cover of ${book.title}`),
    ...book.media.gallery.map((a, i) => image(a, `${book.title}, picture ${i + 1}`)),
    image(book.media.backCover, `Back cover of ${book.title}`),
  ])).filter(Boolean);

  // No link at all unless the admin allows it, so a switched-off sample can't be opened from the page's data.
  const preview = book.media.showSample ? await publicAsset(book.media.preview) : null;
  const c = book.compliance;

  return {
    ...(await card(book, settings)),
    showReviews: book.merchandising.showReviews, // are written reviews listed on this page
    reviewsShown: book.merchandising.reviewsShown, // and how many
    subtitle: book.subtitle,
    description: book.description,
    highlights: book.highlights,
    tableOfContents: book.tableOfContents,
    illustrators: book.illustrators,
    translators: book.translators,
    publisher: book.publisher,
    imprint: book.imprint,
    edition: book.edition,
    publicationDate: book.publicationDate || null,
    isbn13: book.isbn13 || null,
    isbn10: book.isbn10 || null,
    pageCount: book.pageCount || null,
    audience: {
      readingLevel: book.audience.readingLevel,
      gradeLevels: book.audience.gradeLevels,
      readingTimeMinutes: book.audience.readingTimeMinutes || null,
      skills: book.audience.skills,
      themes: book.audience.themes,
    },
    safety: { warnings: book.safety.warnings, hasSmallParts: book.safety.hasSmallParts, contentNotes: book.safety.contentNotes },
    countryOfOrigin: c.countryOfOrigin,
    manufacturer: c.manufacturer,
    images,
    videos,
    videoUrl: book.media.videoUrl || "",
    previewUrl: preview?.url || null,
    physical: physical.enabled
      ? {
          ...prices(physical),
          availability: availability(physical),
          canBuy: isPhysicalBuyable(book, settings), // printed copies can be ordered now
          maxPerOrder: physical.maxPerOrder,
          binding: physical.binding,
          paperType: physical.paperType,
          isColorPrint: physical.isColorPrint,
          weightGrams: physical.weightGrams || null,
          dimensions: physical.dimensions
            ? { lengthMm: physical.dimensions.lengthMm, widthMm: physical.dimensions.widthMm, heightMm: physical.dimensions.heightMm }
            : null,
          dispatchDays: physical.dispatchDays,
          freeShipping: physical.freeShipping,
          shippingChargePaise: physical.shippingChargePaise,
          codAllowed: physical.codAllowed,
          returnDays: physical.returnDays,
          cancellationFeePaise: physical.cancellationFeePaise || 0,
          cancellable: physical.cancellable !== false,
          // What the cart would apply, and what can be asked for after delivery.
          feeRule: bookFeeRule(book, settings.cancellation),
          returnPolicy: returnPolicyOf("book", book, settings),
        }
      : null,
    digital: digital.enabled
      ? {
          ...prices(digital, digital.isFree),
          isFree: digital.isFree,
          canBuy,
          // What kind of files, never which files.
          includes: [...new Set(digital.files.map((f) => FILE_KINDS[f.contentType] || "File"))],
          accessDays: digital.accessDays,
          maxDownloads: digital.maxDownloads,
          allowOnlineReading: digital.allowOnlineReading,
          fileCount: digital.files.length,
          returnPolicy: printablePolicy(book, settings),
        }
      : null,
    seo: { metaTitle: book.seo.metaTitle, metaDescription: book.seo.metaDescription },
  };
};

/* ---------- endpoints ---------- */

const cards = async (books) => {
  const settings = await getStoreSettings();
  return Promise.all(books.map((b) => card(b, settings)));
};

const ORDER = {
  recommended: { featuredRank: 1, "merchandising.position": 1, publishedAt: -1, _id: 1 },
  newest: { publishedAt: -1, _id: 1 },
  price_low: { fromPrice: 1, _id: 1 },
  price_high: { fromPrice: -1, _id: 1 },
};

export const storeBooks = handle(async (req, res) => {
  const query = listSchema.parse(req.query);
  const match = { ...VISIBLE };

  if (query.category) match.categories = query.category;
  if (query.language) match.languages = query.language;
  if (query.bookType) match.bookType = query.bookType;
  if (query.format) match[`formats.${query.format}.enabled`] = true;
  if (query.ages) {
    const [low, high] = query.ages.split("-").map(Number);
    match["audience.ageMin"] = { $lte: high };
    match["audience.ageMax"] = { $gte: low };
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    match.$or = ["title", "subtitle", "authors", "categories", "tags", "audience.themes"].map((f) => ({ [f]: pattern }));
  }

  // "From" price: the cheapest way to get the book (or the price in the chosen format).
  const priceIn = (name) => ({ $cond: [`$formats.${name}.enabled`, `$formats.${name}.pricePaise`, null] });
  const fromPrice = query.format ? priceIn(query.format) : { $min: [priceIn("physical"), priceIn("digital")] };

  const [rows, total] = await Promise.all([
    KidsBook.aggregate([
      { $match: match },
      { $addFields: { fromPrice, featuredRank: { $cond: ["$merchandising.isFeatured", 0, 1] } } },
      { $sort: ORDER[query.sort] },
      { $skip: (query.page - 1) * query.limit },
      { $limit: query.limit },
      { $project: { _id: 1 } },
    ]),
    KidsBook.countDocuments(match),
  ]);

  const docs = await KidsBook.find({ _id: { $in: rows.map((r) => r._id) } });
  const byId = new Map(docs.map((d) => [String(d._id), d]));
  const books = await cards(rows.map((r) => byId.get(String(r._id))).filter(Boolean));

  res.json({ success: true, books, total, page: query.page, pages: Math.ceil(total / query.limit) });
});

/* Only choices that would actually find something. */
export const storeFilters = handle(async (req, res) => {
  const [categories, languages, bookTypes] = await Promise.all(
    ["categories", "languages", "bookType"].map((field) => KidsBook.distinct(field, VISIBLE))
  );
  res.json({ success: true, categories: categories.sort(), languages: languages.sort(), bookTypes: bookTypes.sort() });
});

export const storeBook = handle(async (req, res) => {
  const slug = String(req.params.slug).toLowerCase();
  const book = await KidsBook.findOne({ ...VISIBLE, slug });
  // Drafts, trashed and unknown books all look the same from outside.
  if (!book) throw new KidsError(404, "NOT_FOUND", "We couldn't find that book.");

  const relatedIds = book.merchandising.relatedBooks;
  let related = relatedIds.length ? await KidsBook.find({ ...VISIBLE, _id: { $in: relatedIds } }).limit(4) : [];
  if (!related.length) {
    related = await KidsBook.find({ ...VISIBLE, _id: { $ne: book._id }, categories: { $in: book.categories } })
      .sort({ "merchandising.position": 1, publishedAt: -1 }).limit(4);
  }

  res.json({ success: true, book: await detail(book), related: await cards(related) });
});

/* A few books to look at next: ones like `like` first, then the shop's picks. */
const recommendSchema = z.strictObject({
  like: z.string().trim().max(600).default(""), // slugs the visitor is already looking at, comma separated
  format: z.enum(FORMATS).default("digital"),
  limit: z.coerce.number().int().min(1).max(8).default(4),
});

export const recommendations = handle(async (req, res) => {
  const { like, limit, format } = recommendSchema.parse(req.query);
  const seen = like.toLowerCase().split(",").filter(Boolean).slice(0, 20);
  const settings = await getStoreSettings();
  const liked = seen.length ? await KidsBook.find({ slug: { $in: seen } }).select("categories audience") : [];
  const categories = [...new Set(liked.flatMap((b) => b.categories))];
  const pool = await KidsBook.find({ ...VISIBLE, slug: { $nin: seen }, [`formats.${format}.enabled`]: true })
    .sort({ "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1 }).limit(60);

  // Same category counts most, an overlapping age next; otherwise the shop's own order stays.
  const score = (book) =>
    (book.categories.some((c) => categories.includes(c)) ? 2 : 0) +
    (liked.some((l) => l.audience.ageMin <= book.audience.ageMax && l.audience.ageMax >= book.audience.ageMin) ? 1 : 0);
  const picked = pool.filter((b) => (format === "physical" ? isPhysicalBuyable(b, settings) : isBuyable(b, settings))).sort((a, b) => score(b) - score(a)).slice(0, limit);
  res.json({ success: true, books: await Promise.all(picked.map((b) => card(b, settings))) });
});

/* ---------- bundles (digital: one payment, every book's files) ---------- */

const bundleCard = async (bundle, books, settings) => {
  const price = bundle.formats.digital.pricePaise;
  const separate = books.reduce((t, b) => t + bookPrice(b), 0);
  return {
    slug: bundle.slug,
    title: bundle.title,
    subtitle: bundle.subtitle,
    summary: bundle.description.length > 220 ? `${bundle.description.slice(0, 217).trimEnd()}…` : bundle.description,
    covers: (await Promise.all(books.slice(0, 4).map((b) => image(b.media.cover, `Cover of ${b.title}`)))).filter(Boolean),
    badge: bundle.merchandising.badge || "",
    cover: await image(bundle.media.cover, `Cover of ${bundle.title}`),
    bookCount: books.length,
    bookTitles: books.map((b) => b.title),
    pricePaise: price,
    separatePaise: separate,
    savingsPaise: Math.max(0, separate - price),
    discountPercent: separate > price ? Math.round(((separate - price) * 100) / separate) : 0,
    canBuy: isBundleBuyable(bundle, true, settings),
  };
};

/* A printed bundle, with what the shopper should know before putting the set in the cart. */
const printedBundle = async (bundle, books, settings) => {
  const { stock, books: _, feeRule, returnPolicy, ...sale } = bundleSale(bundle, books, true, settings);
  return {
    ...(await bundleCard(bundle, books, settings)),
    pricePaise: sale.pricePaise,
    separatePaise: sale.separatePaise,
    mrpPaise: sale.mrpPaise,
    savingsPaise: Math.max(0, sale.separatePaise - sale.pricePaise),
    discountPercent: sale.separatePaise > sale.pricePaise ? Math.round(((sale.separatePaise - sale.pricePaise) * 100) / sale.separatePaise) : 0,
    canBuy: Boolean(sale.listed && settings.shop.cartEnabled && hasStock(stock)),
    soldOut: !hasStock(stock),
    maxPerOrder: sale.maxPerOrder,
    freeShipping: sale.freeShipping,
    cancellable: sale.cancellable && settings.cancellation.buyerCanCancel,
    dispatchDays: sale.dispatchDays,
    feeRule,
    returnPolicy,
  };
};

const bundleQuery = z.strictObject({ format: z.enum(FORMATS).default("digital") });
const bundleView = (format) => (format === "physical" ? printedBundle : bundleCard);

export const storeBundles = handle(async (req, res) => {
  const { format } = bundleQuery.parse(req.query);
  const settings = await getStoreSettings();
  const found = await KidsBundle.find(liveBundleFilter(new Date(), format))
    .sort({ "merchandising.isFeatured": -1, "merchandising.position": 1, publishedAt: -1 }).limit(48);
  const live = [];
  for (const bundle of found) {
    const { books, complete } = await bundleBooks(bundle, format);
    if (complete) live.push(await bundleView(format)(bundle, books, settings));
  }
  res.json({ success: true, bundles: live });
});

export const storeBundle = handle(async (req, res) => {
  const { format } = bundleQuery.parse(req.query);
  const found = await liveBundle(String(req.params.slug).toLowerCase(), format);
  if (!found?.complete) throw new KidsError(404, "NOT_FOUND", "We couldn't find that bundle.");
  const settings = await getStoreSettings();
  const { bundle, books } = found;
  // A book sold only inside bundles is listed, but has no page or Buy button of its own.
  const lines = await Promise.all(books.map(async (b) => {
    const alone = b.merchandising.soldIndividually !== false;
    return { ...(await card(b, settings)), soldAlone: alone, canBuy: alone && isBuyable(b, settings) };
  }));
  res.json({
    success: true,
    bundle: {
      ...(await bundleView(format)(bundle, books, settings)),
      description: bundle.description,
      highlights: bundle.highlights,
      books: lines,
    },
  });
});
